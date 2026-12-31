use std::{
    net::IpAddr,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::{App, AppHandle, Listener, Manager};
use tauri_plugin_mihomo::{
    Mihomo,
    models::{Connection, ConnectionType, Proxies, ProxyType},
};
use tokio::time::{sleep, timeout};
use windows_sys::Win32::UI::Shell::{QUNS_ACCEPTS_NOTIFICATIONS, SHQueryUserNotificationState};

static GUIDE_ACTIVE: AtomicBool = AtomicBool::new(true);

pub fn setup(app: &App) {
    app.listen("ririko-first-interactive", |_| {
        if let Ok(dir) = super::dirs::app_home_dir() {
            let marker = dir.join(".ririko-first-connection");
            if std::fs::read_to_string(&marker).is_ok_and(|v| v == "pending") {
                let _ = std::fs::write(marker, "shown");
            }
        }
    });
    app.listen("ririko-guide-active", |event| {
        GUIDE_ACTIVE.store(event.payload() == "true", Ordering::Relaxed);
    });
}

pub(super) fn external(host: &str) -> bool {
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => {
            !(ip.is_loopback()
                || ip.is_private()
                || ip.is_link_local()
                || ip.is_unspecified()
                || ip.is_multicast()
                || ip.is_broadcast())
        }
        Ok(IpAddr::V6(ip)) => {
            !(ip.is_loopback()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
                || ip.is_unspecified()
                || ip.is_multicast())
        }
        Err(_) => {
            host.contains('.') && !host.ends_with(".local") && !host.ends_with(".lan") && !host.ends_with(".localhost")
        }
    }
}

pub(super) fn candidate(c: &Connection) -> bool {
    let m = &c.metadata;
    let host = if m.host.is_empty() { &m.destination_ip } else { &m.host };
    let process = m
        .process
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    c.upload > 0
        && c.download > 0
        && !c.chains.is_empty()
        && !c.chains.iter().any(|n| {
            matches!(
                n.as_str(),
                "DIRECT" | "REJECT" | "REJECT-DROP" | "PASS" | "COMPATIBLE" | "DNS"
            )
        })
        && !matches!(m.connection_type, ConnectionType::INNER)
        && !matches!(m.destination_port.as_str(), "53" | "853")
        && external(host)
        && !matches!(
            host.as_str(),
            "hnd-jp-ping.vultr.com" | "sgp-ping.vultr.com" | "mirrors.cloud.tencent.com" | "repo.huaweicloud.com"
        )
        && !matches!(
            process.as_str(),
            "clash-verge.exe"
                | "clash verge.exe"
                | "clash verge重制版.exe"
                | "千恋万花.exe"
                | "msedgewebview2.exe"
                | "mihomo.exe"
                | "verge-mihomo.exe"
                | "verge-mihomo-alpha.exe"
        )
}

fn via_node(c: &Connection, proxies: &Proxies) -> bool {
    c.chains
        .first()
        .and_then(|name| proxies.proxies.get(name))
        .is_some_and(|node| {
            node.all.is_none()
                && !matches!(
                    node.proxy_type,
                    ProxyType::Direct
                        | ProxyType::Reject
                        | ProxyType::RejectDrop
                        | ProxyType::Compatible
                        | ProxyType::Pass
                        | ProxyType::PassRule
                        | ProxyType::Dns
                        | ProxyType::Selector
                        | ProxyType::Fallback
                        | ProxyType::URLTest
                        | ProxyType::LoadBalance
                )
        })
}

pub async fn detected(core: &Mihomo) -> bool {
    let Ok(snapshot) = core.get_connections().await else {
        return false;
    };
    let Some(rows) = snapshot.connections else { return false };
    let candidates: Vec<_> = rows.into_iter().filter(candidate).collect();
    if candidates.is_empty() {
        return false;
    }
    let Ok(proxies) = core.get_proxies().await else {
        return false;
    };
    candidates.iter().any(|c| via_node(c, &proxies))
}

pub(super) fn can_present(app: &AppHandle) -> bool {
    if GUIDE_ACTIVE.load(Ordering::Relaxed)
        && let Some(main) = app.get_webview_window("main")
        && main.is_visible().unwrap_or(true)
        && !main.is_minimized().unwrap_or(false)
    {
        return false;
    }
    let mut state = 0;
    // SAFETY: the Shell API writes a single notification state into this local value.
    unsafe { SHQueryUserNotificationState(&mut state) >= 0 && state == QUNS_ACCEPTS_NOTIFICATIONS }
}

pub async fn watch(app: &AppHandle, marker: PathBuf, mut observe: impl AsyncFnMut() -> bool) {
    let pending = match std::fs::read_to_string(&marker) {
        Ok(value) if value == "accepted" || value == "shown" => return,
        Ok(value) => value == "pending",
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(_) => return,
    };
    if !pending {
        loop {
            sleep(Duration::from_secs(2)).await;
            if timeout(Duration::from_secs(3), observe()).await.unwrap_or(false) {
                break;
            }
        }
        let _ = std::fs::write(&marker, "pending");
    }
    // Only the interactive event consumes the invitation.
    let mut attempts = 0;
    loop {
        sleep(Duration::from_secs(3)).await;
        if std::fs::read_to_string(&marker).is_ok_and(|v| v == "accepted" || v == "shown") {
            return;
        }
        if !can_present(app) {
            continue;
        }
        attempts += 1;
        if super::peek::show(app, "window.__RIRIKO_FIRST_CONNECTION__ = true;", 1).await {
            for _ in 0..60 {
                sleep(Duration::from_millis(200)).await;
                let Some(window) = app.get_webview_window("ririko-peek") else {
                    break;
                };
                if !window.url().is_ok_and(|url| url.query() == Some("first=1")) {
                    break;
                }
                if std::fs::read_to_string(&marker).is_ok_and(|v| v == "shown" || v == "accepted") {
                    return;
                }
            }
            if let Some(window) = app.get_webview_window("ririko-peek")
                && window.url().is_ok_and(|url| url.query() == Some("first=1"))
                && window.is_visible().is_ok_and(|v| !v)
            {
                let _ = window.destroy();
            }
        }
        if attempts >= 3 {
            return;
        }
        sleep(Duration::from_secs(30)).await;
    }
}
