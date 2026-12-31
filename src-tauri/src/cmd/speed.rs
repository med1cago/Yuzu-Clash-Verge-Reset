use crate::{config::MixedPort, core::handle::Handle};
use futures::future::try_join_all;
use hyper_util::client::legacy::connect::HttpInfo;
use parking_lot::Mutex;
use reqwest::{Client, Proxy, header::CONTENT_RANGE};
use std::{
    net::Ipv4Addr,
    time::{Duration, Instant},
};
use tauri::Emitter;
use tokio::sync::oneshot;

const M: usize = 1024 * 1024;
const DOMESTIC_WARMUP: Duration = Duration::from_secs(1);
const INTERNATIONAL_WARMUP: Duration = Duration::from_secs(10);
const MB: usize = 1_000_000;
const WINDOW: Duration = Duration::from_secs(10);
const ROUNDS: usize = 3;
const FILE_SIZE: usize = 361680316;
const HOSTS: [&str; 2] = ["mirrors.cloud.tencent.com", "repo.huaweicloud.com"];
const INTERNATIONAL: [(&str, &str); 2] = [
    ("Vultr Tokyo", "https://hnd-jp-ping.vultr.com/vultr.com.100MB.bin"),
    ("Vultr Singapore", "https://sgp-ping.vultr.com/vultr.com.100MB.bin"),
];
type JobResult<T> = Result<T, String>;
static JOB: Mutex<Option<(u32, oneshot::Sender<()>)>> = Mutex::new(None);

#[derive(Default)]
struct Meter {
    warmup: Duration,
    limit: Option<usize>,
    reserved: usize,
    halfway: Option<Instant>,
    ended: Option<Instant>,
    cursor: usize,
    failure: Option<String>,
    received: usize,
    measured: [usize; 2],
    started: Option<Instant>,
    route: String,
}
#[derive(Clone, serde::Serialize, specta::Type)]
pub struct SpeedReading {
    id: u32,
    phase: String,
    round: u8,
    rounds: Vec<f64>,
    bytes: f64,
    ms: u32,
    speed: f64,
    average: f64,
    second_half: Option<f64>,
    sources: [f64; 2],
    route: String,
}
fn rate(bytes: usize, elapsed: Duration) -> f64 {
    bytes as f64 * 8e-6 / elapsed.as_secs_f64().max(0.000001)
}
fn download_limit(mb: Option<u16>) -> JobResult<Option<usize>> {
    match mb {
        None => Ok(None),
        Some(n @ 1..=1000) => Ok(Some(usize::from(n) * MB)),
        _ => Err("budget".into()),
    }
}
impl Meter {
    // Reserve before sending any request. Never retry a reserved range.
    fn reserve(&mut self, lanes: usize, max_len: usize) -> Option<usize> {
        let Some(limit) = self.limit else { return Some(max_len) };
        let len = (limit - self.reserved).min(limit.div_ceil(lanes)).min(max_len);
        self.reserved += len;
        (len > 0).then_some(len)
    }
    fn elapsed(&self) -> Duration {
        let elapsed = self.started.map_or(Duration::ZERO, |start| {
            self.ended.unwrap_or_else(Instant::now).saturating_duration_since(start)
        });
        if self.limit.is_some() {
            elapsed
        } else {
            elapsed.min(WINDOW)
        }
    }
    fn claim(&mut self, len: usize, file_size: usize) -> usize {
        if self.cursor + len > file_size {
            self.cursor = 0;
        }
        let start = self.cursor;
        self.cursor += len;
        start
    }
    fn finished(&self) -> bool {
        self.limit.map_or_else(
            || self.started.is_some_and(|t| t.elapsed() >= WINDOW),
            |n| self.received >= n,
        )
    }
    fn record(&mut self, source: usize, n: usize) {
        if n == 0 {
            return;
        }
        let now = Instant::now();
        let start = *self.started.get_or_insert(now + self.warmup);
        if self.limit.is_some() || (now >= start && now.duration_since(start) < WINDOW) {
            self.measured[source] += n;
            self.received += n;
            if let Some(limit) = self.limit {
                if self.received >= limit / 2 {
                    self.halfway.get_or_insert(now);
                }
                if self.received == limit {
                    self.ended = Some(now);
                }
            }
        }
    }
    fn reading(&self, id: u32, speed: f64, completed: &[SpeedReading]) -> SpeedReading {
        let d = self.elapsed();
        SpeedReading {
            id,
            round: (completed.len() + 1) as u8,
            rounds: completed.iter().map(|r| r.average).collect(),
            phase: if self.started.is_some_and(|start| Instant::now() < start) {
                "warmup"
            } else if self.started.is_some() {
                "measure"
            } else {
                "connecting"
            }
            .into(),
            bytes: self.received as f64,
            ms: d.as_millis() as u32,
            speed,
            average: rate(self.measured.iter().sum(), d),
            second_half: match (self.limit, self.halfway, self.ended) {
                (Some(limit), Some(mid), Some(end)) if end > mid => Some(rate(limit / 2, end - mid)),
                _ => None,
            },
            sources: self.measured.map(|v| rate(v, d)),
            route: self.route.clone(),
        }
    }
}

#[cfg(windows)]
async fn resolve_direct(local: Ipv4Addr, dns: Ipv4Addr, host: &str) -> Option<Ipv4Addr> {
    use dns_parser::{Builder, Packet, QueryClass, QueryType, RData};
    // Resolve-DnsName -Server still follows the TUN default route on Windows.
    let socket = tokio::net::UdpSocket::bind((local, 0)).await.ok()?;
    socket.connect((dns, 53)).await.ok()?;
    let id = getrandom::u32().ok()? as u16;
    let mut query = Builder::new_query(id, true);
    query.add_question(host, false, QueryType::A, QueryClass::IN);
    socket.send(&query.build().ok()?).await.ok()?;
    let mut buf = [0; 4096];
    let n = socket.recv(&mut buf).await.ok()?;
    let reply = Packet::parse(&buf[..n]).ok()?;
    if reply.header.id != id
        || reply.header.query
        || reply.header.truncated
        || reply.questions.len() != 1
        || !reply.questions[0].qname.to_string().eq_ignore_ascii_case(host)
    {
        return None;
    }
    reply.answers.into_iter().find_map(|answer| {
        let RData::A(record) = answer.data else { return None };
        let ip = record.0;
        (!ip.is_private()
            && !ip.is_link_local()
            && !ip.is_loopback()
            && !matches!(
                ip.octets(),
                [0 | 224..=255, ..] | [198, 18 | 19, ..] | [100, 64..=127, ..]
            ))
        .then_some(ip)
    })
}

#[cfg(windows)]
async fn direct_client(source: u8, saver: bool) -> JobResult<(Client, Ipv4Addr, [bool; 2])> {
    let script = r#"
$ErrorActionPreference='Stop'
$phys=@(Get-NetAdapter -Physical | Where-Object Status -eq Up | Select-Object -ExpandProperty ifIndex)
$weak=@(Get-NetIPInterface -AddressFamily IPv4 -ConnectionState Connected | Where-Object WeakHostSend -eq Enabled)
$routes=Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Where-Object InterfaceIndex -in $phys | Sort-Object {$_.RouteMetric+$_.InterfaceMetric}
foreach($r in $routes){
 $i=$r.InterfaceIndex
 if($weak | Where-Object InterfaceIndex -ne $i){continue}
 $ip=Get-NetIPAddress -InterfaceIndex $i -AddressFamily IPv4 | Where-Object {$_.AddressState -eq 'Preferred' -and !$_.SkipAsSource} | Select-Object -First 1
 if(!$ip){continue}
 foreach($dns in (Get-DnsClientServerAddress -InterfaceIndex $i -AddressFamily IPv4).ServerAddresses){
  "$($ip.IPAddress) $dns"
 }
}
"#;
    let out = tokio::process::Command::new("powershell.exe")
        .creation_flags(0x08000000)
        .kill_on_drop(true)
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
        .await
        .map_err(|_| "adapter")?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let mut adapters: Vec<(Ipv4Addr, Vec<Ipv4Addr>)> = Vec::new();
    for line in stdout.lines() {
        let Some((ip, dns)) = line.split_once(' ') else {
            continue;
        };
        let (Ok(ip), Ok(dns)) = (ip.parse(), dns.parse::<Ipv4Addr>()) else {
            continue;
        };
        if dns.is_loopback() || matches!(dns.octets(), [198, 18 | 19, ..]) {
            continue;
        }
        if let Some((_, servers)) = adapters.iter_mut().find(|(addr, _)| *addr == ip) {
            servers.push(dns);
        } else {
            adapters.push((ip, vec![dns]));
        }
    }
    if adapters.is_empty() {
        return Err("adapter".into());
    }
    let attempts = adapters.into_iter().enumerate().map(|(index, (local, servers))| {
        Box::pin(async move {
            tokio::time::sleep(Duration::from_millis(index as u64 * 750)).await;
            let servers = &servers;
            let resolve = |host| async move {
                for dns in servers {
                    if let Ok(Some(ip)) =
                        tokio::time::timeout(Duration::from_millis(1500), resolve_direct(local, *dns, host)).await
                    {
                        return Some(ip);
                    }
                }
                None
            };
            let (a, b) = match source {
                1 => (resolve(HOSTS[0]).await, None),
                2 => (None, resolve(HOSTS[1]).await),
                _ => tokio::join!(resolve(HOSTS[0]), resolve(HOSTS[1])),
            };
            let mut builder = client_builder(saver).local_address(std::net::IpAddr::V4(local));
            let ips = [a, b];
            for (host, ip) in HOSTS.iter().zip(ips) {
                if let Some(ip) = ip {
                    builder = builder.resolve(host, (ip, 443).into());
                }
            }
            if ips == [None, None] {
                return Err("fake_dns".to_string());
            }
            let client = builder.build().map_err(|_| "connect")?;
            // A working DNS server does not imply a usable Internet uplink.
            let probe_client = &client;
            let probes = ips.iter().enumerate().filter(|(_, ip)| ip.is_some()).map(|(i, _)| {
                Box::pin(async move {
                    if saver {
                        probe_client.head(mirror_url(i)).send().await.map_err(|_| "connect")?;
                        return Ok(());
                    }
                    let response = probe_client
                        .get(mirror_url(i))
                        .header("Range", "bytes=0-5")
                        .header("Accept-Encoding", "identity")
                        .send()
                        .await
                        .map_err(|_| "connect")?;
                    if response.status().as_u16() != 206 || response.content_length() != Some(6) {
                        return Err("response".to_string());
                    }
                    Ok(())
                })
            });
            futures::future::select_ok(probes).await?;
            Ok((client, local, ips.map(|ip| ip.is_some())))
        })
    });
    Ok(futures::future::select_ok(attempts).await?.0)
}

#[cfg(not(windows))]
async fn direct_client(_source: u8, _saver: bool) -> JobResult<(Client, Ipv4Addr, [bool; 2])> {
    Err("adapter".into())
}

fn mirror_url(source: usize) -> String {
    format!(
        "https://{}/ubuntu/pool/main/l/linux-firmware/linux-firmware_20240318.git3b128b60.orig.tar.xz",
        HOSTS[source]
    )
}

pub(super) async fn proxy_route(resp: &reqwest::Response, name: &str) -> JobResult<String> {
    let host = resp.url().host_str().ok_or("route")?;
    let port = resp
        .extensions()
        .get::<HttpInfo>()
        .ok_or("route")?
        .local_addr()
        .port()
        .to_string();
    let active = Handle::mihomo().get_connections().await.map_err(|_| "route")?;
    let conn = active
        .connections
        .unwrap_or_default()
        .into_iter()
        .find(|c| c.metadata.host == host && c.metadata.source_port == port && c.metadata.source_ip == "127.0.0.1")
        .ok_or("route")?;
    if conn.chains.is_empty()
        || conn
            .chains
            .iter()
            .any(|c| matches!(c.as_str(), "REJECT" | "REJECT-DROP" | "DNS" | "PASS" | "COMPATIBLE"))
    {
        return Err("route".into());
    }
    if conn.chains.iter().any(|c| c.as_str() == "DIRECT") {
        return Err("direct".into());
    }
    Ok(format!("{name} · {}", conn.chains[0]))
}

struct Run {
    lanes: usize,
    endpoint: usize,
    local: Option<Ipv4Addr>,
    meter: Mutex<Meter>,
}
async fn transfer(run: &Run, client: Client, i: usize) -> JobResult<()> {
    let cn = run.local.is_some();
    let source = if cn { i % 2 } else { 0 };
    let url = if cn {
        mirror_url(source)
    } else {
        INTERNATIONAL[run.endpoint].1.to_owned()
    };
    // Small adaptive ranges amplify a slowdown by putting more request latency into the measurement window.
    let max_len = if cn { 64 * M } else { 100 * M };
    let file_size = if cn { FILE_SIZE } else { 100 * M };
    loop {
        let (offset, len, ranged) = {
            let mut state = run.meter.lock();
            if state.finished() {
                return Ok(());
            }
            let Some(len) = state.reserve(run.lanes, max_len) else {
                return Ok(());
            };
            let ranged = cn || state.limit.is_some();
            (if ranged { state.claim(len, file_size) } else { 0 }, len, ranged)
        };
        let range = format!("{offset}-{}", offset + len - 1);
        let q = client.get(&url).header("Accept-Encoding", "identity");
        let mut resp = if ranged {
            q.header("Range", format!("bytes={range}"))
        } else {
            q
        }
        .send()
        .await
        .map_err(|_| "connect")?;
        if resp.status().as_u16() == 429 {
            return Err("limited".into());
        }
        if resp.status().as_u16() == 403 {
            return Err("forbidden".into());
        }
        if resp.status().as_u16() != if ranged { 206 } else { 200 } || resp.content_length() != Some(len as u64) {
            return Err("response".into());
        }
        if ranged {
            let expected = format!("bytes {range}/{file_size}");
            if resp.headers().get(CONTENT_RANGE).and_then(|x| x.to_str().ok()) != Some(expected.as_str()) {
                return Err("response".into());
            }
        }
        if let Some(ip) = run.local {
            if resp
                .extensions()
                .get::<HttpInfo>()
                .is_none_or(|v| v.local_addr().ip() != ip)
            {
                return Err("range".into());
            }
        } else {
            let route = proxy_route(&resp, INTERNATIONAL[run.endpoint].0).await?;
            let mut state = run.meter.lock();
            if !state.route.is_empty() && state.route != route {
                return Err("changed".into());
            }
            state.route = route;
        }
        let mut read = 0;
        while let Some(chunk) = resp.chunk().await.map_err(|_| "read")? {
            let mut state = run.meter.lock();
            if state.finished() {
                return Ok(());
            }
            if cn && offset == 0 && read < 6 {
                let end = (read + chunk.len()).min(6);
                if chunk[..end - read] != b"\xfd7zXZ\0"[read..end] {
                    return Err("response".into());
                }
            }
            read += chunk.len();
            if read > len {
                return Err("response".into());
            }
            state.record(source, chunk.len());
        }
        if read != len {
            return Err("read".into());
        }
    }
}
async fn worker(run: &Run, client: Client, i: usize) -> JobResult<()> {
    if run.meter.lock().limit.is_some() {
        return transfer(run, client, i).await;
    }
    for attempt in 0..2 {
        match transfer(run, client.clone(), i).await {
            Err(e) if matches!(e.as_str(), "connect" | "read" | "forbidden" | "limited" | "response") => {
                if attempt == 1 || matches!(e.as_str(), "forbidden" | "limited") || run.local.is_none() {
                    run.meter.lock().failure = Some(e);
                    break;
                }
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
            result => return result,
        }
    }
    Ok(())
}

fn client_builder(saver: bool) -> reqwest::ClientBuilder {
    let builder = Client::builder()
        .no_proxy()
        .http1_only()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(8))
        .user_agent("VergeSpeedProbe/0.2");
    if saver {
        builder.read_timeout(Duration::from_secs(32))
    } else {
        builder.timeout(Duration::from_secs(32))
    }
}
async fn measure(
    app: tauri::AppHandle,
    id: u32,
    international: bool,
    source: u8,
    limit: Option<usize>,
) -> JobResult<SpeedReading> {
    if source > 2 {
        return Err("source".into());
    }
    let (client, local, enabled) = if international {
        let proxies = Handle::mihomo().get_proxies().await.map_err(|_| "core")?;
        if !proxies.proxies.values().any(|p| {
            p.all.is_none()
                && !matches!(
                    p.proxy_type.as_str(),
                    "Direct" | "Reject" | "RejectDrop" | "Pass" | "Compatible" | "Dns" | "PassRule"
                )
        }) {
            return Err("empty".into());
        }
        let port = MixedPort::effective().await;
        let client = client_builder(limit.is_some())
            .proxy(Proxy::https(format!("http://127.0.0.1:{port}")).map_err(|_| "core")?)
            .build()
            .map_err(|_| "connect")?;
        (client, None, [true, true])
    } else {
        let (client, ip, enabled) = direct_client(source, limit.is_some()).await?;
        (client, Some(ip), enabled)
    };
    if limit.is_some() {
        return measure_source(
            &app,
            id,
            &client,
            local,
            enabled,
            usize::from(international && source == 2),
            &[],
            limit,
        )
        .await;
    }
    let mut completed = Vec::with_capacity(ROUNDS);
    let mut endpoint = if international && source == 2 { 1 } else { 0 };
    for _ in 0..ROUNDS {
        let test = |endpoint| measure_source(&app, id, &client, local, enabled, endpoint, &completed, None);
        let result = match test(endpoint).await {
            Err(e)
                if international
                    && source == 0
                    && completed.is_empty()
                    && matches!(e.as_str(), "connect" | "read" | "forbidden" | "limited" | "response") =>
            {
                endpoint = 1;
                test(endpoint).await?
            }
            other => other?,
        };
        completed.push(result);
    }
    let rounds = completed.iter().map(|r| r.average).collect();
    completed.sort_by(|a, b| a.average.total_cmp(&b.average));
    let mut median = completed.swap_remove(ROUNDS / 2);
    median.rounds = rounds;
    Ok(median)
}

async fn measure_source(
    app: &tauri::AppHandle,
    id: u32,
    client: &Client,
    local: Option<Ipv4Addr>,
    enabled: [bool; 2],
    endpoint: usize,
    completed: &[SpeedReading],
    limit: Option<usize>,
) -> JobResult<SpeedReading> {
    let threads = if local.is_none() { 4 } else { 8 };
    let run = Run {
        lanes: (0..threads).filter(|i| enabled[i % 2]).count(),
        endpoint,
        local,
        meter: Mutex::new(Meter {
            limit,
            warmup: if limit.is_some() {
                Duration::ZERO
            } else if local.is_some() {
                DOMESTIC_WARMUP
            } else {
                INTERNATIONAL_WARMUP
            },
            route: completed
                .first()
                .map(|r| r.route.clone())
                .or_else(|| local.map(|ip| ip.to_string()))
                .unwrap_or_default(),
            ..Meter::default()
        }),
    };
    let tasks = try_join_all(
        (0..threads)
            .filter(|i| enabled[i % 2])
            .map(|i| worker(&run, client.clone(), i)),
    );
    tokio::pin!(tasks);
    let mut tick = tokio::time::interval(Duration::from_millis(100));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut samples = std::collections::VecDeque::from([(Duration::ZERO, 0)]);
    loop {
        let deadline = run.meter.lock().started.filter(|_| limit.is_none()).map(|t| t + WINDOW);
        tokio::select! {
            result = &mut tasks => {
                result?;
                let state = run.meter.lock();
                if !state.finished() {
                    if state.started.is_some() { return Err("incomplete".into()); }
                    return Err(state.failure.clone().unwrap_or_else(|| "incomplete".into()));
                }
            },
            _ = tick.tick() => {},
            _ = tokio::time::sleep_until(deadline.unwrap_or_else(Instant::now).into()), if deadline.is_some() => {},
        }
        let state = run.meter.lock();
        let elapsed = state.elapsed();
        while samples
            .get(1)
            .is_some_and(|(t, _)| elapsed.saturating_sub(*t) >= Duration::from_secs(1))
        {
            samples.pop_front();
        }
        let (last, prev) = samples[0];
        let speed = rate(state.received - prev, elapsed.saturating_sub(last));
        if !elapsed.is_zero() {
            samples.push_back((elapsed, state.received));
        }
        let mut point = state.reading(id, speed, completed);
        if limit.is_some() && state.finished() {
            point.phase = "volume".into();
            return Ok(point);
        }
        if limit.is_none() && point.ms == WINDOW.as_millis() as u32 {
            if state.received == 0 {
                return Err("incomplete".into());
            }
            point.phase = "time".into();
            return Ok(point);
        }
        // Wry can wait for the UI thread while holding the webview lock.
        // Window move/resize events need the same lock on that thread.
        drop(state);
        let dispatcher = app.clone();
        app.run_on_main_thread(move || {
            if JOB.lock().as_ref().is_some_and(|(active, _)| *active == id) {
                let _ = dispatcher.emit("speed-sample", point);
            }
        })
        .map_err(|_| "window")?;
    }
}
#[tauri::command]
#[specta::specta]
pub async fn run_speed_test(
    app: tauri::AppHandle,
    id: u32,
    international: bool,
    source: u8,
    limit_mb: Option<u16>,
) -> JobResult<SpeedReading> {
    let limit = download_limit(limit_mb)?;
    let (tx, rx) = oneshot::channel();
    {
        let mut job = JOB.lock();
        if job.is_some() {
            return Err("busy".into());
        }
        *job = Some((id, tx));
    }
    let result = tokio::select! {
        _ = rx => Err("cancel".into()),
        v = tokio::time::timeout(Duration::from_secs(if limit.is_some(){600}else{120}), Box::pin(measure(app, id, international, source,limit))) =>
            v.unwrap_or_else(|_| Err("timeout".into())),
    };
    {
        let mut job = JOB.lock();
        if job.as_ref().is_some_and(|(current, _)| *current == id) {
            job.take();
        }
    }
    result
}
#[tauri::command]
#[specta::specta]
pub fn cancel_speed_test(id: u32) {
    let mut job = JOB.lock();
    if job.as_ref().is_some_and(|(current, _)| *current == id)
        && let Some((_, tx)) = job.take()
    {
        let _ = tx.send(());
    }
}

#[cfg(test)]
mod budget_tests {
    use super::*;

    #[test]
    fn decimal_limits_and_parallel_ranges() {
        assert_eq!(download_limit(None).unwrap(), None);
        for mb in [0, 1001, u16::MAX] {
            assert!(download_limit(Some(mb)).is_err());
        }
        for mb in [1, 20, 100, 999, 1000] {
            for (lanes, maximum, file) in [(4, 100 * M, 100 * M), (4, 64 * M, FILE_SIZE), (8, 64 * M, FILE_SIZE)] {
                let mut meter = Meter {
                    limit: download_limit(Some(mb)).unwrap(),
                    ..Meter::default()
                };
                let mut total = 0;
                while let Some(n) = meter.reserve(lanes, maximum) {
                    assert!(n > 0 && n <= maximum);
                    assert!(meter.claim(n, file) + n <= file);
                    total += n;
                }
                assert_eq!(total, usize::from(mb) * 1_000_000);
                assert_eq!(meter.reserve(lanes, maximum), None);
            }
        }
    }

    #[test]
    fn second_half_starts_at_half_the_bytes() {
        let mut m = Meter {
            limit: Some(MB),
            ..Meter::default()
        };
        m.record(0, 490_000);
        assert!(m.halfway.is_none());
        m.record(1, 20_000);
        assert!(m.halfway.is_some());
        assert!(!m.finished());
        m.record(0, 490_000);
        assert!(m.finished());
        let end = Instant::now();
        m.started = Some(end - Duration::from_secs(15));
        m.halfway = Some(end - Duration::from_secs(2));
        m.ended = Some(end);
        let p = m.reading(1, 0.0, &[]);
        assert_eq!(p.ms, 15000);
        assert_eq!(p.second_half, Some(2.0));
        assert_eq!(p.bytes, 1_000_000.0);
    }

    #[test]
    fn standard_keeps_warmup_and_window() {
        let mut m = Meter {
            warmup: INTERNATIONAL_WARMUP,
            ..Meter::default()
        };
        m.record(0, MB);
        assert_eq!(m.received, 0);
        assert_eq!(m.reserve(4, 100 * M), Some(100 * M));
        m.started = Some(Instant::now() - WINDOW);
        assert!(m.finished());
        assert_eq!(m.elapsed(), WINDOW);
    }
}
