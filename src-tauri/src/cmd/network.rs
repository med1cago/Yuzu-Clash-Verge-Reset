use super::CmdResult;
use crate::cmd::StringifyErr as _;
use crate::core::{proxy_control, sysopt::Sysopt};

use gethostname::gethostname;
use sysproxy::{Autoproxy, Sysproxy};
use tauri_plugin_clash_verge_sysinfo;

#[tauri::command]
#[specta::specta]
pub async fn get_sys_proxy() -> CmdResult<SystemProxy> {
    Sysopt::global().wait_idle().await;
    // With no network service there is no proxy configured anywhere, which reads as disabled.
    let sys_proxy = match Sysproxy::get_system_proxy() {
        Err(error) if proxy_control::is_missing_network_service(&error) => Sysproxy::default(),
        other => other.stringify_err()?,
    };
    let Sysproxy {
        host,
        bypass,
        port,
        enable,
    } = sys_proxy;

    Ok(SystemProxy {
        enable,
        server: format!("{host}:{port}"),
        bypass,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn get_auto_proxy() -> CmdResult<AutoProxy> {
    Sysopt::global().wait_idle().await;
    let auto_proxy = match Autoproxy::get_auto_proxy() {
        Err(error) if proxy_control::is_missing_network_service(&error) => Autoproxy::default(),
        other => other.stringify_err()?,
    };
    let Autoproxy { enable, url } = auto_proxy;

    Ok(AutoProxy { enable, url })
}

#[tauri::command]
#[specta::specta]
pub fn get_embedded_server_port() -> CmdResult<u16> {
    crate::utils::server::embedded_server_port().stringify_err()
}

#[tauri::command]
#[specta::specta]
pub fn get_system_hostname() -> String {
    match gethostname().into_string() {
        Ok(name) => name,
        Err(os_string) => {
            let fallback = format!("{os_string:?}");
            fallback.trim_matches('"').to_string()
        }
    }
}

#[tauri::command]
#[specta::specta]
pub fn get_network_interfaces() -> Vec<String> {
    tauri_plugin_clash_verge_sysinfo::list_network_interfaces()
}

#[tauri::command]
#[specta::specta]
pub fn get_network_interfaces_info() -> CmdResult<Vec<crate::ipc::NetworkInterfaceView>> {
    use network_interface::{NetworkInterface, NetworkInterfaceConfig as _};

    let names = get_network_interfaces();
    let interfaces = NetworkInterface::show().stringify_err()?;

    let mut result = Vec::new();

    for interface in interfaces {
        if names.contains(&interface.name) {
            result.push(interface.into());
        }
    }

    Ok(result)
}

#[derive(serde::Serialize, specta::Type)]
pub struct SystemProxy {
    pub enable: bool,
    pub server: String,
    pub bypass: String,
}

#[derive(serde::Serialize, specta::Type)]
pub struct AutoProxy {
    pub enable: bool,
    pub url: String,
}

#[derive(serde::Serialize, specta::Type)]
pub struct NetworkDiagnosis {
    route: bool,
    dns: bool,
    port: Option<u16>,
    tun: Option<bool>,
    proxy: String,
    remote: String,
}

async fn remote_check(port: u16) -> &'static str {
    let Ok(proxy) = reqwest::Proxy::https(format!("http://127.0.0.1:{port}")) else {
        return "failed";
    };
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .proxy(proxy)
        .http1_only()
        .redirect(reqwest::redirect::Policy::none())
        .build()
    else {
        return "failed";
    };
    let Ok(response) = client.get("https://cp.cloudflare.com/generate_204").send().await else {
        return "failed";
    };
    if response.status().as_u16() != 204 {
        return "unexpected";
    }
    match super::speed::proxy_route(&response, "Cloudflare").await {
        Ok(_) => "verified",
        Err(reason) if reason == "direct" => "direct",
        Err(_) => "unknown",
    }
}

#[tauri::command]
#[specta::specta]
pub async fn run_network_diagnosis() -> NetworkDiagnosis {
    use std::time::Duration;
    use tokio::time::timeout;
    let short = Duration::from_secs(3);
    let (route, dns, base, system, pac) = tokio::join!(
        has_ipv4_route(),
        timeout(short, tokio::net::lookup_host(("cp.cloudflare.com", 443))),
        timeout(short, crate::core::handle::Handle::mihomo().get_base_config()),
        timeout(short, get_sys_proxy()),
        timeout(short, get_auto_proxy())
    );
    let base = base.ok().and_then(Result::ok);
    let port = base.as_ref().map(|cfg| cfg.mixed_port);
    let prefs = crate::config::Config::verge().await.data_arc();
    let host = prefs.proxy_host.as_deref().unwrap_or("127.0.0.1");
    let pac_host = if host == "::1" { "[::1]" } else { host };
    let proxy = match (system, pac) {
        (Ok(Ok(sys)), Ok(Ok(auto))) if auto.enable => {
            if get_embedded_server_port().is_ok_and(|p| {
                tauri::Url::parse(&auto.url).is_ok_and(|actual| {
                    tauri::Url::parse(&format!("http://{pac_host}:{p}/commands/pac"))
                        .is_ok_and(|expected| actual == expected)
                })
            }) && !sys.enable
            {
                "pac"
            } else {
                "other"
            }
        }
        (Ok(Ok(sys)), Ok(Ok(_))) if !sys.enable => "off",
        (Ok(Ok(sys)), Ok(Ok(_)))
            if port.is_some_and(|p| {
                sys.server == format!("{pac_host}:{p}")
                    || sys.server == format!("{host}:{p}")
                    || (matches!(host, "localhost" | "127.0.0.1")
                        && (sys.server == format!("127.0.0.1:{p}") || sys.server == format!("localhost:{p}")))
            }) =>
        {
            "ours"
        }
        (Ok(Ok(_)), Ok(Ok(_))) if port.is_some() => "other",
        _ => "unknown",
    };
    let remote = match port {
        Some(p) if p != 0 => timeout(Duration::from_secs(6), remote_check(p))
            .await
            .unwrap_or("timeout"),
        _ => "skipped",
    };
    NetworkDiagnosis {
        route,
        dns: dns.ok().and_then(Result::ok).and_then(|mut ips| ips.next()).is_some(),
        port,
        tun: base.map(|cfg| cfg.tun.enable),
        proxy: proxy.into(),
        remote: remote.into(),
    }
}

// UDP connect selects a route without transmitting application data.
pub(crate) async fn has_ipv4_route() -> bool {
    if let Ok(socket) = tokio::net::UdpSocket::bind("0.0.0.0:0").await {
        return socket.connect("1.1.1.1:443").await.is_ok();
    }
    false
}
