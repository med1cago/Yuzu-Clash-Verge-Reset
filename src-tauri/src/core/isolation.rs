use crate::{
    config::{Config, IVerge},
    core::handle::Handle,
};
use anyhow::{Result, bail};
use std::{mem::size_of, time::Duration};
use windows_sys::Win32::{
    Foundation::{CloseHandle, ERROR_NO_MORE_FILES, GetLastError, INVALID_HANDLE_VALUE},
    System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    },
};

fn is_peer(name: &str) -> bool {
    ["clash-verge.exe", "com.sakuracat.app.exe", "sakuracat.exe"]
        .iter()
        .any(|peer| name.eq_ignore_ascii_case(peer))
}

pub(crate) fn ensure_available() -> Result<()> {
    if peer_running()? {
        bail!("原版 Verge 或 SakuraCat 正在运行。重制版仅使用独立端口，已暂停系统代理、TUN 和服务操作。");
    }
    Ok(())
}

fn peer_running() -> Result<bool> {
    // Only enumerate executable names. Never signal or modify another client.
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snapshot == INVALID_HANDLE_VALUE {
        bail!("无法确认网络环境，已暂停接管系统网络。");
    }
    scopeguard::defer! { unsafe { CloseHandle(snapshot); } }
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut ok = unsafe { Process32FirstW(snapshot, &mut entry) };
    while ok != 0 {
        let end = entry
            .szExeFile
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(entry.szExeFile.len());
        if entry.th32ProcessID != std::process::id() && is_peer(&String::from_utf16_lossy(&entry.szExeFile[..end])) {
            return Ok(true);
        }
        ok = unsafe { Process32NextW(snapshot, &mut entry) };
    }
    if unsafe { GetLastError() } != ERROR_NO_MORE_FILES {
        bail!("无法确认网络环境，已暂停接管系统网络。");
    }
    Ok(false)
}

pub(crate) async fn watch() {
    loop {
        tokio::time::sleep(Duration::from_secs(2)).await;
        if Handle::global().is_exiting() {
            return;
        }
        let settings = Config::verge().await.latest_arc();
        let tun = settings.enable_tun_mode == Some(true);
        let proxy = settings.enable_system_proxy == Some(true);
        if !tun && !proxy {
            continue;
        }
        let peer = peer_running();
        if !matches!(peer, Ok(false)) {
            let patch = IVerge {
                enable_tun_mode: tun.then_some(false),
                enable_system_proxy: proxy.then_some(false),
                ..IVerge::default()
            };
            if crate::feat::patch_verge(&patch, false).await.is_ok() {
                Handle::refresh_verge();
                if matches!(peer, Ok(true)) {
                    crate::utils::fault::proxy_conflict();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn recognizes_clients_without_confusing_our_own_sidecar() {
        for name in ["Clash-Verge.exe", "com.sakuracat.app.exe", "SakuraCat.exe"] {
            assert!(super::is_peer(name));
        }
        for name in [
            "千恋万花.exe",
            "verge-mihomo.exe",
            "clash-verge-service.exe",
            "core.exe",
        ] {
            assert!(!super::is_peer(name));
        }
    }
}
