use crate::{config::Config, core::handle::Handle};
use parking_lot::Mutex;
use serde_yaml_ng::Mapping;
use tauri::Emitter;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_mihomo::models::{ClashMode, Proxies};
use tokio::sync::oneshot;

static ACTIVE: Mutex<Option<(u32, oneshot::Sender<()>)>> = Mutex::new(None);

pub(crate) fn stop(id: Option<u32>) {
    let mut active = ACTIVE.lock();
    if active.as_ref().is_some_and(|(key, _)| id.is_none_or(|id| *key == id))
        && let Some((_, tx)) = active.take()
    {
        let _ = tx.send(());
    }
}

#[tauri::command]
#[specta::specta]
pub fn cancel_trace(id: u32) {
    stop(Some(id));
}

async fn trace_profile() -> Result<(std::path::PathBuf, std::net::Ipv4Addr, std::net::IpAddr), String> {
    let dir = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("profile")?).join("VergeTrace");
    let profile = tokio::fs::read_to_string(dir.join("tokyo.txt"))
        .await
        .map_err(|_| "profile")?;
    let mut fields = profile.split_whitespace();
    let endpoint = fields
        .next()
        .and_then(|v| v.parse::<std::net::Ipv4Addr>().ok())
        .ok_or("profile")?;
    let transport = fields
        .next()
        .and_then(|v| v.parse::<std::net::IpAddr>().ok())
        .ok_or("profile")?;

    if !dir.join("tokyo").is_file() || !dir.join("known_hosts").is_file() {
        return Err("profile".into());
    }

    Ok((dir, endpoint, transport))
}

const TOKYO_IPV4: &str = "35.77.139.123";

// Follow the core's live selection, not node labels, subscription URLs or saved history.
pub(crate) fn selected_path<'a>(config: &'a Mapping, mode: ClashMode, proxies: &'a Proxies) -> Option<Vec<&'a str>> {
    let root = match mode {
        ClashMode::Direct => return None,
        ClashMode::Global => Some("GLOBAL"),
        ClashMode::Rule => config.get("rules").and_then(|v| v.as_sequence()).and_then(|rules| {
            rules.iter().filter_map(|r| r.as_str()).find_map(|rule| {
                let (kind, policy) = rule.split_once(',')?;
                kind.trim().eq_ignore_ascii_case("MATCH").then(|| policy.trim())
            })
        }),
    };
    let mut name = root?;
    let mut path = Vec::new();
    // Invalid/cyclic groups and load balancers have no single verifiable exit.
    for _ in 0..=proxies.proxies.len().min(32) {
        path.push(name);
        let proxy = proxies.proxies.get(name)?;
        if let Some(members) = &proxy.all {
            if !matches!(proxy.proxy_type.as_str(), "Selector" | "Fallback" | "URLTest") {
                return None;
            }
            let Some(now) = proxy.now.as_ref().filter(|selected| members.contains(selected)) else {
                return None;
            };
            name = now.as_str();
            continue;
        }
        return Some(path);
    }
    None
}

fn uses_tokyo(config: &Mapping, mode: ClashMode, proxies: &Proxies) -> bool {
    let Some(path) = selected_path(config, mode, proxies) else {
        return false;
    };
    let Some(&name) = path.last() else { return false };
    let Some(proxy) = proxies.proxies.get(name) else {
        return false;
    };
    matches_tokyo_node(config, name, proxy.proxy_type.as_str())
}

pub(crate) fn matches_tokyo_node(config: &Mapping, name: &str, kind: &str) -> bool {
    let (protocol, port) = match kind {
        "Vless" => ("vless", 18443),
        "Trojan" => ("trojan", 19443),
        "Hysteria2" => ("hysteria2", 20443),
        _ => return false,
    };
    let Some(nodes) = config.get("proxies").and_then(|v| v.as_sequence()) else {
        return false;
    };
    let mut matches = nodes
        .iter()
        .filter(|p| p.get("name").and_then(|v| v.as_str()) == Some(name));
    let Some(node) = matches.next() else { return false };
    matches.next().is_none()
        && node.get("server").and_then(|v| v.as_str()) == Some(TOKYO_IPV4)
        && node.get("type").and_then(|v| v.as_str()) == Some(protocol)
        && node.get("port").and_then(|v| v.as_u64()) == Some(port)
}

async fn uses_tokyo_service() -> bool {
    let check = async {
        let core = Handle::mihomo();
        let (base, proxies) = tokio::join!(core.get_base_config(), core.get_proxies());
        let (Ok(base), Ok(proxies)) = (base, proxies) else {
            return false;
        };
        let runtime = Config::runtime().await.data_arc();
        runtime
            .config
            .as_ref()
            .is_some_and(|config| uses_tokyo(config, base.mode, &proxies))
    };
    tokio::time::timeout(std::time::Duration::from_secs(2), check)
        .await
        .unwrap_or(false)
}

#[tauri::command]
#[specta::specta]
pub async fn get_trace_endpoint() -> Result<String, String> {
    Ok(if uses_tokyo_service().await {
        TOKYO_IPV4.to_owned()
    } else {
        String::new()
    })
}

fn valid_target(target: &str) -> bool {
    if target.parse::<std::net::IpAddr>().is_ok() {
        return true;
    }
    let host = target.strip_suffix('.').unwrap_or(target);
    host.len() <= 253
        && host.bytes().any(|c| c.is_ascii_alphabetic())
        && host.split('.').all(|part| {
            (1..=63).contains(&part.len())
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
}

#[cfg(windows)]
async fn check_domestic(ip: std::net::IpAddr) -> Result<(), &'static str> {
    let path = crate::utils::dirs::app_home_dir()
        .map_err(|_| "geo")?
        .join("Country.mmdb");
    let data = tokio::fs::read(path).await.map_err(|_| "geo")?;
    let db = maxminddb::Reader::from_source(data).map_err(|_| "geo")?;
    let entry = db.lookup(ip).map_err(|_| "geo")?;
    let code: Option<&str> = entry
        .decode_path(&maxminddb::path!["country", "iso_code"])
        .map_err(|_| "geo")?;
    if code.is_some_and(|c| c.eq_ignore_ascii_case("CN")) {
        Ok(())
    } else {
        Err("domestic")
    }
}

#[cfg(windows)]
async fn stream_leg(
    mut cmd: tokio::process::Command,
    second: bool,
    physical: bool,
    domestic_only: bool,
    mut publish: impl FnMut(String),
) -> Result<(), &'static str> {
    use std::process::Stdio;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    let mut child = cmd
        .creation_flags(0x08000000)
        .kill_on_drop(true)
        .stdin(if domestic_only { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| if second { "ssh" } else { "system" })?;
    let mut reader = BufReader::new(child.stdout.take().ok_or("system")?);

    let mut buf = Vec::new();
    loop {
        buf.clear();
        if reader.read_until(b'\n', &mut buf).await.map_err(|_| "read")? == 0 {
            break;
        }
        if domestic_only && child.stdin.is_some() {
            // Authorize the exact address selected by the physical resolver before any ICMP.
            let ip = std::str::from_utf8(&buf)
                .ok()
                .and_then(|s| s.trim().parse().ok())
                .ok_or("geo")?;
            check_domestic(ip).await?;
            child
                .stdin
                .take()
                .ok_or("read")?
                .write_all(b"ok\n")
                .await
                .map_err(|_| "read")?;
            continue;
        }
        publish(
            crate::utils::schtasks::decode_console_output(&buf)
                .trim_end()
                .to_owned(),
        );
    }
    let status = child.wait().await.map_err(|_| "read")?;
    if status.success() {
        return Ok(());
    }
    if second {
        return Err(match status.code() {
            Some(31) => "restricted",
            Some(32) => "remoteDns",
            Some(33) => "rate",
            Some(34) => "remoteProbe",
            Some(124) => "remoteTimeout",
            _ => "ssh",
        });
    }
    Err(match (physical, status.code()) {
        (true, Some(20)) => "adapter",
        (true, Some(21)) => "dns",
        (true, Some(22)) => "virtual",
        (true, Some(23)) => "invalid",
        (true, _) => "probe",
        _ => "failed",
    })
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
pub async fn run_trace(
    app: tauri::AppHandle,
    id: u32,
    target: String,
    hops: u8,
    timeout: u16,
    family: u8,
    resolve: bool,
    mode: u8,
) -> Result<Vec<String>, String> {
    if mode > 2
        || !valid_target(&target)
        || !(1..=64).contains(&hops)
        || !(100..=5000).contains(&timeout)
        || !matches!(family, 0 | 4 | 6)
    {
        return Err("invalid".into());
    }
    #[cfg(not(windows))]
    return Err("unsupported".into());
    #[cfg(windows)]
    {
        let (tx, mut rx) = oneshot::channel();
        {
            let mut active = ACTIVE.lock();
            if active.is_some() {
                return Err("busy".into());
            }
            *active = Some((id, tx));
        }
        scopeguard::defer! {
            let mut active = ACTIVE.lock();
            if active.as_ref().is_some_and(|(key,_)| *key == id) {active.take();}
        }
        let international = tokio::select! {
            _ = &mut rx => return Err("cancel".into()),
            allowed = uses_tokyo_service() => allowed,
        };
        if !international && mode != 0 {
            return Err("inactive".into());
        }
        let root = std::env::var_os("SystemRoot").ok_or("system")?;
        let system = std::path::PathBuf::from(root).join("System32");
        let full = mode == 2;
        let physical = mode != 1;
        let mut lines = Vec::new();
        let mut tokyo = Vec::new();
        let emit = |line: &str, second: bool, error: Option<&str>| {
            let _ = app.emit("trace-line", (id, line, second, error));
        };
        let mut publish = |line: String| {
            emit(&line, false, None);
            lines.push(line);
        };
        let mut publish_tokyo = |line: String| {
            emit(&line, true, None);
            tokyo.push(line);
        };
        let mut node = String::new();
        let mut remote = None;
        if full {
            let (dir, endpoint, transport) = trace_profile().await?;
            node = endpoint.to_string();
            if node != TOKYO_IPV4 {
                return Err("profile".into());
            }
            let mut ssh = tokio::process::Command::new(system.join("OpenSSH/ssh.exe"));
            ssh.current_dir(dir)
                .args([
                    "-F",
                    "none",
                    "-T",
                    "-i",
                    "tokyo",
                    "-o",
                    "BatchMode=yes",
                    "-o",
                    "IdentitiesOnly=yes",
                    "-o",
                    "IdentityAgent=none",
                    "-o",
                    "StrictHostKeyChecking=yes",
                    "-o",
                    "UserKnownHostsFile=known_hosts",
                    "-o",
                    "GlobalKnownHostsFile=none",
                    "-o",
                    "ConnectTimeout=12",
                    "-o",
                    "ServerAliveInterval=5",
                    "-o",
                    "ServerAliveCountMax=2",
                ])
                .arg(format!("verge-trace@{transport}"))
                .arg(format!("trace {family} {hops} {target}"));
            remote = Some(ssh);
            publish(format!("第一段 · 本机 → 东京 VPS [{endpoint}] · ICMP"));
            publish_tokyo(format!("第二段 · 东京 VPS → {target} · ICMP"));
        }
        let local = if physical {
            let mut command = tokio::process::Command::new(system.join("WindowsPowerShell/v1.0/powershell.exe"));
            // Keep user input out of PowerShell source and command-line parsing.
            command
                .args([
                    "-NoLogo",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    include_str!("physical_trace.ps1"),
                ])
                .env("TRACE_DOMESTIC_ONLY", if international { "0" } else { "1" })
                .env("TRACE_TARGET", if full { &node } else { &target })
                .env("TRACE_HOPS", hops.to_string())
                .env("TRACE_TIMEOUT", timeout.to_string())
                .env("TRACE_FAMILY", if full { 4 } else { family }.to_string())
                .env("TRACE_RESOLVE", if resolve { "1" } else { "0" });
            command
        } else {
            let mut command = tokio::process::Command::new(system.join("tracert.exe"));
            if !resolve {
                command.arg("-d");
            }
            if family != 0 {
                command.arg(format!("-{family}"));
            }
            command
                .arg("-h")
                .arg(hops.to_string())
                .arg("-w")
                .arg(timeout.to_string())
                .arg(&target);
            command
        };
        // Both futures own kill_on_drop children. Dropping the join cancels both;
        // a failed probe on one leg never discards the other leg's output.
        let local_job = async {
            let result = stream_leg(local, false, physical, !international, &mut publish).await;
            if full && result.is_err() {
                publish("第一段探测失败".into());
                return Ok(());
            }
            result
        };
        let remote_job = async {
            if let Some(ssh) = remote {
                let result = stream_leg(ssh, true, false, false, &mut publish_tokyo).await;
                if let Err(code) = result {
                    emit("", true, Some(code));
                }
                return result;
            }
            Ok(())
        };
        tokio::select! {
            biased;
            _ = rx => return Err("cancel".into()),
            _ = async {
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(4)).await;
                    if !uses_tokyo_service().await {break;}
                }
            }, if international => return Err("inactive".into()),
            (first, second) = async { tokio::join!(local_job, remote_job) } => {
                first?;
                second?;
            }
        }
        lines.extend(tokyo);
        Ok(lines)
    }
}

#[tauri::command]
#[specta::specta]
pub async fn save_trace(app: tauri::AppHandle, text: String) -> Result<bool, String> {
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("TXT", &["txt"])
        .set_file_name("tracert.txt")
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|_| "path")?;
    if !path.extension().is_some_and(|v| v.eq_ignore_ascii_case("txt")) {
        return Err("path".into());
    }
    tokio::fs::write(path, format!("\u{feff}{text}"))
        .await
        .map_err(|_| "write")?;
    Ok(true)
}
