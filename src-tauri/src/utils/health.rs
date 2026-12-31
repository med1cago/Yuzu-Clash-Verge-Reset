//! Read-only checks. Never change isolation policy or publish file names or endpoints.
use super::{dirs, fault};
use crate::{
    cmd::network,
    config::{Config, IVerge, MixedPort},
    core::{handle::Handle, runstate::RUN_STATE},
};
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};
use tokio::time::{sleep, timeout};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Core,
    Settings,
    Profile,
}
impl Kind {
    fn event(self) -> &'static str {
        match self {
            Self::Core => "coreFile",
            Self::Settings => "settingsFile",
            Self::Profile => "profileFile",
        }
    }
}

fn valid_core(mut file: File, size: u64) -> bool {
    let mut header = [0u8; 64];
    if file.read_exact(&mut header).is_err() || !header.starts_with(b"MZ") {
        return false;
    }
    let offset = u32::from_le_bytes(header[60..64].try_into().unwrap()) as u64;
    if offset < 64
        || file.seek(SeekFrom::Start(offset)).is_err()
        || file.read_exact(&mut header).is_err()
        || !header.starts_with(b"PE\0\0")
    {
        return false;
    }
    let sections = u16::from_le_bytes([header[6], header[7]]);
    let optional = u16::from_le_bytes([header[20], header[21]]);
    if !(1..=96).contains(&sections)
        || !matches!(u16::from_le_bytes([header[24], header[25]]), 0x10b | 0x20b)
        || optional < 2
        || file.seek(SeekFrom::Start(offset + 24 + u64::from(optional))).is_err()
    {
        return false;
    }
    (0..sections).all(|_| {
        let mut section = [0; 40];
        if file.read_exact(&mut section).is_err() {
            return false;
        }
        let len = u32::from_le_bytes(section[16..20].try_into().unwrap());
        let start = u32::from_le_bytes(section[20..24].try_into().unwrap());
        u64::from(start) + u64::from(len) <= size
    })
}

type Cache = HashMap<PathBuf, (SystemTime, u64)>;
fn issue(path: &Path, kind: Kind, cache: &mut Cache) -> Option<&'static str> {
    let reason = |e: std::io::Error| match e.kind() {
        std::io::ErrorKind::NotFound => "missing",
        std::io::ErrorKind::PermissionDenied => "permission",
        _ => "read",
    };
    let meta = match path.symlink_metadata() {
        Ok(m) => m,
        Err(e) => {
            cache.remove(path);
            return Some(reason(e));
        }
    };
    if meta.is_symlink() {
        cache.remove(path);
        // Never open UNC targets. Bound link traversal, including cycles.
        let mut target = path.to_owned();
        for _ in 0..8 {
            let dest = match target.read_link() {
                Ok(d) => d,
                Err(e) => return Some(reason(e)),
            };
            target = target.parent()?.join(dest);
            if target.to_string_lossy().starts_with(r"\\") {
                return Some("link");
            }
            match target.symlink_metadata() {
                Ok(m) if m.is_symlink() => continue,
                Ok(_) => return issue_regular(&target, kind, &mut Cache::new()).err(),
                Err(e) => return Some(reason(e)),
            }
        }
        return Some("link");
    }
    issue_regular(path, kind, cache).err()
}

fn issue_regular(path: &Path, kind: Kind, cache: &mut Cache) -> Result<(), &'static str> {
    let meta = path.symlink_metadata().map_err(|_| "read")?;
    if !meta.is_file() || meta.len() == 0 {
        return Err("format");
    }
    let stamp = meta.modified().ok().map(|t| (t, meta.len()));
    let file = File::open(path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            "permission"
        } else {
            "read"
        }
    })?;
    if stamp.is_some() && cache.get(path).copied() == stamp {
        return Ok(());
    }
    cache.remove(path);
    if kind == Kind::Core {
        if !valid_core(file, meta.len()) {
            return Err("format");
        }
    } else {
        const LIMIT: u64 = 8 * 1024 * 1024;
        if meta.len() > LIMIT {
            return Err("unchecked");
        }
        let mut bytes = Vec::new();
        file.take(LIMIT + 1).read_to_end(&mut bytes).map_err(|_| "read")?;
        if bytes.len() as u64 > LIMIT {
            return Err("unchecked");
        }
        if serde_yaml_ng::from_slice::<serde_yaml_ng::Mapping>(&bytes).is_err() {
            return Err("format");
        }
    }
    if let Some(t) = stamp {
        cache.insert(path.to_owned(), t);
    }
    Ok(())
}

async fn files(prefs: &IVerge) -> Vec<(PathBuf, Kind)> {
    let mut paths = Vec::new();
    let core = prefs.get_valid_clash_core();
    if IVerge::VALID_CLASH_CORES.contains(&core.as_str())
        && let Ok(exe) = std::env::current_exe()
    {
        paths.push((exe.with_file_name(format!("{core}.exe")), Kind::Core));
    }
    for path in [dirs::verge_path(), dirs::clash_path(), dirs::profiles_path()]
        .into_iter()
        .flatten()
    {
        paths.push((path, Kind::Settings));
    }
    let profiles = Config::profiles().await.data_arc();
    if let Some(id) = profiles.current.as_ref()
        && let Ok(item) = profiles.get_item(id)
        && let Some(name) = item.file.as_deref()
        && Path::new(name).file_name() == Some(std::ffi::OsStr::new(name))
        && let Ok(dir) = dirs::app_profiles_dir()
    {
        paths.push((dir.join(name), Kind::Profile));
    }
    paths
}

fn same_host(actual: &str, expected: &str) -> bool {
    let local = |h: &str| h.eq_ignore_ascii_case("localhost") || matches!(h, "127.0.0.1" | "[::1]" | "::1");
    actual.eq_ignore_ascii_case(expected) || (local(actual) && local(expected))
}

async fn takeover(prefs: &IVerge) -> Option<bool> {
    if prefs.enable_system_proxy != Some(true) {
        return None;
    }
    let (sys, pac) = tokio::join!(network::get_sys_proxy(), network::get_auto_proxy());
    let mixed = MixedPort::desired().await;
    let embedded = network::get_embedded_server_port().ok();
    mismatch(prefs, &sys.ok()?, &pac.ok()?, mixed, embedded)
}

fn mismatch(
    prefs: &IVerge,
    sys: &network::SystemProxy,
    pac: &network::AutoProxy,
    mixed: u16,
    embedded: Option<u16>,
) -> Option<bool> {
    let host = prefs.proxy_host.as_deref().unwrap_or("127.0.0.1");
    let use_pac = prefs.proxy_auto_config.unwrap_or_default();
    if pac.enable {
        if !use_pac || sys.enable {
            return Some(true);
        }
        let url = tauri::Url::parse(&pac.url).ok()?;
        return Some(
            url.scheme() != "http"
                || !same_host(url.host_str()?, host)
                || url.port_or_known_default()? != embedded?
                || url.path() != "/commands/pac",
        );
    }
    if !sys.enable {
        return None;
    }
    let (actual, port) = sys.server.rsplit_once(':')?;
    let port = port.parse::<u16>().ok().filter(|p| *p > 0)?;
    Some(use_pac || !same_host(actual, host) || port != mixed)
}

pub(super) async fn watch() {
    let mut cache = Cache::new();
    let mut previous = Vec::new();
    let mut mismatch = false;
    loop {
        sleep(Duration::from_secs(15)).await;
        if Handle::global().is_exiting() {
            return;
        }
        let state = RUN_STATE.state();
        if !fault::enabled() || state.op_in_flight || state.pending.is_some() {
            previous.clear();
            mismatch = false;
            continue;
        }
        let prefs = Config::verge().await.data_arc();
        let other = matches!(timeout(Duration::from_secs(2), takeover(&prefs)).await, Ok(Some(true)));
        if other && mismatch {
            fault::health_alert("takeover");
        }
        mismatch = other;
        let paths = files(&prefs).await;
        let mut memo = std::mem::take(&mut cache);
        let Ok((next, bad)) = tokio::task::spawn_blocking(move || {
            memo.retain(|p, _| paths.iter().any(|(file, _)| file == p));
            let bad: Vec<_> = paths
                .into_iter()
                .filter_map(|(p, k)| issue(&p, k, &mut memo).map(|why| (p, k, why)))
                .collect();
            (memo, bad)
        })
        .await
        else {
            previous.clear();
            continue;
        };
        cache = next;
        let event = |kind: Kind, why: &str| {
            if why == "unchecked" {
                "yamlUnchecked"
            } else {
                kind.event()
            }
        };
        for item in &bad {
            if previous.contains(item) {
                fault::health_alert(&format!("{}:{}", event(item.1, item.2), item.2));
            }
        }
        for old in &previous {
            if !bad.iter().any(|item| event(item.1, item.2) == event(old.1, old.2)) {
                fault::health_alert(&format!("{}:ok", event(old.1, old.2)));
            }
        }
        previous = bad;
    }
}
