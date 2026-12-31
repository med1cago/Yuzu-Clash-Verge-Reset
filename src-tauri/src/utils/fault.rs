use super::{
    fault_gate::{Detector, Reason, dial_reason},
    first_connection, peek,
};
use crate::{
    cmd::trace::selected_path,
    config::Config,
    core::{handle::Handle, manager::RunningMode, runstate::RUN_STATE},
};
use std::{
    hash::{BuildHasher, RandomState},
    sync::atomic::{AtomicBool, AtomicU8, AtomicU64, Ordering},
    time::Duration,
};
use tauri::{App, Emitter, Listener};
use tauri_plugin_mihomo::models::{LogLevel, WsConnectionId};
use tokio::{
    sync::mpsc,
    time::{sleep, timeout},
};

// Wait for the main window to publish the saved preferences.
static PREFERENCES: AtomicU8 = AtomicU8::new(0);
static DISMISSED: AtomicBool = AtomicBool::new(false);
static CRASHED: AtomicBool = AtomicBool::new(false);

static EPOCH: AtomicU64 = AtomicU64::new(0);
pub fn setup(app: &App) {
    app.listen("ririko-selection-change", |_| {
        EPOCH.fetch_add(1, Ordering::SeqCst);
    });
    app.listen("ririko-network-preferences", |e| {
        let mask = e.payload().parse::<u8>().unwrap_or_default() & 3;
        if (PREFERENCES.swap(mask, Ordering::Relaxed) & 1) != (mask & 1) {
            EPOCH.fetch_add(1, Ordering::SeqCst);
        }
    });
    app.listen("ririko-fault-dismissed", |_| DISMISSED.store(true, Ordering::Relaxed));
}

pub(super) fn enabled() -> bool {
    PREFERENCES.load(Ordering::Relaxed) & 1 != 0
}
pub(super) fn health_alert(id: &str) {
    if enabled() {
        let _ = Handle::app_handle().emit("ririko-health-alert", id);
    }
}

pub fn proxy_conflict() {
    if PREFERENCES.load(Ordering::Relaxed) & 1 != 0 {
        let _ = Handle::app_handle().emit("ririko-proxy-conflict", ());
    }
}

pub fn profile_failed() {
    if PREFERENCES.load(Ordering::Relaxed) & 1 != 0 {
        let _ = Handle::app_handle().emit("ririko-profile-failed", ());
    }
}

pub fn unexpected_exit() {
    CRASHED.store(true, Ordering::Relaxed);
}

// A warn frame is discarded here. Only short-lived, process-randomized fingerprints
// of the outbound and destination are allowed into the bounded queue.
fn failure(bytes: &[u8], salt: &RandomState) -> Option<(u64, u64, Reason)> {
    let frame: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let msg = frame.get("payload")?.as_str()?.strip_prefix("[TCP] dial ")?;
    let (policy, rest) = msg.split_once(" (")?;
    let (_, rest) = rest.split_once(" --> ")?;
    let (address, error) = rest.split_once(" error:")?;
    let kind = dial_reason(error)?;
    let (host, port) = address.rsplit_once(':')?;
    if !matches!(port, "80" | "443") || !first_connection::external(host.trim_matches(['[', ']'])) {
        return None;
    }
    Some((salt.hash_one(policy), salt.hash_one(host), kind))
}

#[derive(Default)]
struct Slow {
    last: Option<std::time::Instant>,
    count: u8,
}

struct Warnings {
    route: Option<u64>,
    since: i64,
    slow: Slow,
    slow_until: u64,
    limited: bool,
    outage: super::fault_gate::Outage,
    socket: Option<WsConnectionId>,
    send: mpsc::Sender<(u64, u64, Reason)>,
    receive: mpsc::Receiver<(u64, u64, Reason)>,
    salt: RandomState,
}

impl Warnings {
    fn clear_route(&mut self) {
        if self.route.take().is_some() {
            let _ = Handle::app_handle().emit("ririko-route-reset", ());
        }
        self.limited = false;
        self.slow = Slow::default();
        self.outage = Default::default();
        while self.receive.try_recv().is_ok() {}
    }

    async fn current(&self, epoch: u64) -> Option<u64> {
        let core = Handle::mihomo();
        let base = timeout(Duration::from_secs(2), core.get_base_config())
            .await
            .ok()?
            .ok()?;
        let proxies = timeout(Duration::from_secs(2), core.get_proxies()).await.ok()?.ok()?;
        let runtime = Config::runtime().await.data_arc();
        let path = selected_path(runtime.config.as_ref()?, base.mode, &proxies)?;
        let node = proxies.proxies.get(*path.last()?)?;
        let profile = Config::profiles().await.data_arc();
        Some(
            self.salt
                .hash_one((epoch, &profile.current, &path, &node.id, node.proxy_type.as_str())),
        )
    }

    async fn listen(&mut self) {
        let core = Handle::mihomo();
        if self
            .socket
            .is_some_and(|id| core.connection_manager.0.contains_key(&id))
        {
            return;
        }
        let send = self.send.clone();
        let salt = self.salt.clone();
        self.socket = timeout(
            Duration::from_secs(2),
            core.ws_logs(LogLevel::WARNING, move |bytes| {
                if let Some(item) = failure(&bytes, &salt) {
                    let _ = send.try_send(item);
                }
            }),
        )
        .await
        .ok()
        .and_then(Result::ok);
    }

    async fn pause(&mut self) {
        self.clear_route();
        if let Some(id) = self.socket.take() {
            // Close just our local notification stream, never user traffic.
            let _ = Handle::mihomo().disconnect(id, Some(500)).await;
        }
        while self.receive.try_recv().is_ok() {}
    }

    async fn sample(&mut self, detector: &mut Detector, now: u64, epoch: u64) -> Option<Reason> {
        let state = RUN_STATE.state();
        let prefs = Config::verge().await.latest_arc();
        if PREFERENCES.load(Ordering::Relaxed) == 0
            || state.op_in_flight
            || state.pending.is_some()
            || !(prefs.enable_system_proxy.unwrap_or(false) || prefs.enable_tun_mode.unwrap_or(false))
        {
            self.pause().await;
            detector.reset();
            return None;
        }
        if matches!(state.mode, RunningMode::NotRunning) {
            self.pause().await;
            if CRASHED.load(Ordering::Relaxed) {
                return detector.crashed(now);
            }
            detector.reset();
            return None;
        }
        CRASHED.store(false, Ordering::Relaxed);
        let core = Handle::mihomo();
        let Ok(Ok(base)) = timeout(Duration::from_secs(3), core.get_base_config()).await else {
            self.clear_route();
            return detector.missing(now);
        };
        if matches!(base.mode, tauri_plugin_mihomo::models::ClashMode::Direct) {
            self.pause().await;
            detector.reset();
            return None;
        }
        let Ok(Ok(proxies)) = timeout(Duration::from_secs(3), core.get_proxies()).await else {
            self.clear_route();
            detector.reset();
            return None;
        };
        let runtime = Config::runtime().await.data_arc();
        let Some(path) = runtime
            .config
            .as_ref()
            .and_then(|cfg| selected_path(cfg, base.mode, &proxies))
        else {
            self.pause().await;
            detector.reset();
            return None;
        };
        let node = proxies.proxies.get(*path.last()?)?;
        if matches!(
            node.proxy_type.as_str(),
            "Direct" | "Reject" | "RejectDrop" | "Compatible" | "Pass" | "Dns" | "DNS"
        ) {
            self.pause().await;
            detector.reset();
            return None;
        }
        let profile = Config::profiles().await.data_arc();
        let key = self
            .salt
            .hash_one((epoch, &profile.current, &path, &node.id, node.proxy_type.as_str()));
        if self.route != Some(key) {
            self.clear_route();
            self.route = Some(key);
            self.since = chrono::Utc::now().timestamp_millis();
        }
        let mut history: Vec<_> = node
            .history
            .iter()
            .filter_map(|item| {
                let at = chrono::DateTime::parse_from_rfc3339(&item.time)
                    .ok()?
                    .timestamp_millis();
                (at > self.since).then_some((at, item.delay > 0))
            })
            .collect();
        history.sort_unstable_by_key(|entry| entry.0);
        self.listen().await;
        let mut failed = Vec::new();
        while let Ok((policy, host, kind)) = self.receive.try_recv() {
            if path.iter().any(|name| self.salt.hash_one(name) == policy) {
                failed.push((host, kind))
            }
        }
        let connections =
            if self.limited || !failed.is_empty() || detector.needs_confirmation() || detector.multiple_failures() {
                timeout(Duration::from_secs(2), core.get_connections())
                    .await
                    .ok()
                    .and_then(Result::ok)
                    .and_then(|s| s.connections)
            } else {
                None
            };
        let success = connections.as_ref().and_then(|rows| {
            rows.iter()
                .filter(|c| first_connection::candidate(c) && c.chains.first() == Some(&node.name))
                .filter_map(|c| Some(chrono::DateTime::parse_from_rfc3339(&c.start).ok()?.timestamp_millis()))
                .filter(|&at| at > self.since && at >= now as i64 * 1000 - 12000 && at <= (now as i64 + 1) * 1000)
                .max()
        });
        let recent_pass = history
            .last()
            .is_some_and(|&(at, ok)| ok && at >= (now as i64 - 15) * 1000 && at <= (now as i64 + 1) * 1000);
        let outage = self.outage.observe(
            now,
            key,
            &failed,
            connections.is_some() && success.is_none() && !recent_pass,
        );
        let reason = detector.observe(now, key, &history, success, &failed);
        if self.limited && enabled() && (success.is_some() || recent_pass || reason == Some(Reason::Recovered)) {
            self.limited = false;
        }
        let cold = reason.is_none() && detector.cold_failure(now) && connections.is_some() && !recent_pass;
        let Some(reason) = reason.or_else(|| cold.then_some(Reason::Requests)) else {
            if outage && enabled() && crate::cmd::network::has_ipv4_route().await {
                self.limited = true;

                self.outage = Default::default();
            }
            if !enabled() || now < self.slow_until || self.limited || !failed.is_empty() || !detector.can_probe(now) {
                self.slow = Slow::default();
            } else if now as i64 * 1000 >= self.since + 30000
                && self.slow.last.is_none_or(|t| t.elapsed().as_secs() >= 30)
            {
                let started = std::time::Instant::now();
                let delay = timeout(
                    Duration::from_secs(7),
                    core.delay_proxy_by_name(&node.name, "https://cp.cloudflare.com/generate_204", 6000),
                )
                .await
                .ok()
                .and_then(Result::ok)
                .map(|v| v.delay);
                if self.current(epoch).await != Some(key) {
                    self.clear_route();
                    detector.reset();
                    return None;
                }
                if self
                    .slow
                    .last
                    .is_none_or(|last| started.duration_since(last).as_secs() > 55)
                {
                    self.slow.count = 0;
                }
                self.slow.last = Some(started);
                self.slow.count = if matches!(delay, Some(400..=5999)) {
                    self.slow.count.saturating_add(1)
                } else {
                    0
                };
                if self.slow.count >= 4 {
                    return Some(Reason::Slow);
                }
            }
            return None;
        };
        if reason != Reason::Recovered && !crate::cmd::network::has_ipv4_route().await {
            return (!cold).then_some(Reason::Route);
        }
        if matches!(
            reason,
            Reason::Delay | Reason::Timeout | Reason::Requests | Reason::Refused
        ) && detector.multiple_failures()
            && connections.is_some()
            && success.is_none()
            && matches!(path.as_slice(), ["Tokyo Select", _] | ["GLOBAL", "Tokyo Select", _])
        {
            let recommend = || {
                let cfg = runtime.config.as_ref()?;
                let group = proxies.proxies.get("Tokyo Select")?;
                let members = group.all.as_ref()?;
                let expected = [
                    ("Tokyo Lab HY2 BBR", "Hysteria2"),
                    ("Tokyo Lab HY2 Brutal", "Hysteria2"),
                    ("Tokyo Lab VLESS", "Vless"),
                    ("Tokyo Lab Trojan", "Trojan"),
                ];
                if group.proxy_type.as_str() != "Selector" || members.len() != expected.len() {
                    return None;
                }
                let mut best = None;
                for (index, (name, kind)) in expected.into_iter().enumerate() {
                    let candidate = proxies.proxies.get(name)?;
                    if !members.iter().any(|m| m == name)
                        || candidate.proxy_type.as_str() != kind
                        || !crate::cmd::trace::matches_tokyo_node(cfg, name, kind)
                    {
                        return None;
                    }
                    let pair = super::fault_gate::recent_pair(
                        now,
                        candidate.history.iter().filter_map(|item| {
                            Some((
                                {
                                    let at = chrono::DateTime::parse_from_rfc3339(&item.time)
                                        .ok()?
                                        .timestamp_millis();
                                    if name == node.name && at <= self.since {
                                        return None;
                                    }
                                    at
                                },
                                u64::from(item.delay),
                            ))
                        }),
                    );
                    if name == *path.last()? {
                        if pair != Some([0, 0]) {
                            return None;
                        }
                    } else if let Some([a @ 1..=2000, b @ 1..=2000]) = pair {
                        best = Some(best.map_or((a.max(b), index), |old: (u64, usize)| old.min((a.max(b), index))));
                    }
                }
                best.map(|(delay, index)| Reason::Recommend(index, delay))
            };
            if let Some(result) = recommend() {
                return Some(result);
            }
        }
        if outage
            && enabled()
            && matches!(
                reason,
                Reason::Timeout | Reason::Requests | Reason::Refused | Reason::Dns
            )
        {
            self.limited = true;
            self.outage = Default::default();
            detector.presented(reason, now);
            return None;
        }
        (!cold).then_some(reason)
    }
}

pub async fn watch() {
    let (send, receive) = mpsc::channel(64);
    let mut warnings = Warnings {
        route: None,
        since: 0,
        slow: Slow::default(),
        slow_until: 0,
        limited: false,
        outage: Default::default(),
        socket: None,
        send,
        receive,
        salt: RandomState::new(),
    };
    let mut detector = Detector::default();
    loop {
        sleep(Duration::from_secs(10)).await;
        if Handle::global().is_exiting() {
            return;
        }
        let now = chrono::Utc::now().timestamp() as u64;
        let epoch = EPOCH.load(Ordering::SeqCst);
        let limited = warnings.limited;
        let event = warnings.sample(&mut detector, now, epoch).await;
        let stale = (event.is_some() || limited != warnings.limited)
            && warnings.route.is_some()
            && warnings.current(epoch).await != warnings.route;
        if stale || epoch != EPOCH.load(Ordering::SeqCst) {
            warnings.clear_route();
            detector.reset();
            continue;
        }
        if limited != warnings.limited {
            health_alert(if warnings.limited { "limited" } else { "limited:ok" });
        }
        if DISMISSED.swap(false, Ordering::Relaxed) {
            detector.dismiss(now);
            continue;
        }
        let prefs = PREFERENCES.load(Ordering::Relaxed);
        if prefs == 0 {
            detector.reset();
            continue;
        }
        let Some(reason) = event else {
            continue;
        };
        let app = Handle::app_handle();
        warnings.slow = Slow::default();
        if reason == Reason::Slow {
            if enabled() && first_connection::can_present(app) && peek::show_fault(app, reason).await {
                warnings.slow_until = now + 1800;
            }
        } else if reason == Reason::Recovered {
            if prefs & 2 != 0 && first_connection::can_present(app) {
                peek::show_fault(app, reason).await;
            }
        } else if prefs & 1 == 0 || (first_connection::can_present(app) && peek::show_fault(app, reason).await) {
            detector.presented(reason, now);
        }
    }
}
