//! Pure state machine. Times are seconds except for precise sample ordering.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    Core,
    Crash,
    Unclassified,
    Route,
    Dns,
    Certificate,
    Authentication,
    Refused,
    Timeout,
    Slow,
    Delay,
    Requests,
    Recommend(usize, u64),
    Recovered,
}

// Only classify the error suffix. Never retain the original message.
pub fn dial_reason(error: &str) -> Option<Reason> {
    let text = error.to_ascii_lowercase();
    let has = |parts: &[&str]| parts.iter().any(|part| text.contains(*part));
    if text.trim().is_empty()
        || has(&[
            "context canceled",
            "context cancelled",
            "operation canceled",
            "use of closed network connection",
        ])
    {
        None
    } else if has(&["x509:", "certificate verify failed", "failed to verify certificate"]) {
        Some(Reason::Certificate)
    } else if has(&[
        "proxy authentication required",
        "authentication failed",
        "invalid password",
    ]) {
        Some(Reason::Authentication)
    } else if has(&[
        "dns resolve failed",
        "no such host",
        "dns query failed",
        "couldn't find ip",
        "resolve ip error",
    ]) {
        Some(Reason::Dns)
    } else if text.contains("connection refused") {
        Some(Reason::Refused)
    } else if has(&["timeout", "timed out"]) {
        Some(Reason::Timeout)
    } else if has(&["unreachable", "connection reset", "broken pipe"]) {
        Some(Reason::Requests)
    } else {
        Some(Reason::Unclassified)
    }
}

// Cold starts have no known-good baseline. Require separate rounds of
// failed requests, a live connection snapshot and multiple destinations.
#[derive(Default)]
pub struct Outage {
    key: Option<u64>,
    rounds: Vec<(u64, u64)>,
}
impl Outage {
    pub fn observe(&mut self, now: u64, key: u64, failed: &[(u64, Reason)], no_success: bool) -> bool {
        if self.key != Some(key) || !no_success || self.rounds.last().is_some_and(|(t, _)| now < *t || now - *t > 35) {
            self.rounds.clear();
            self.key = Some(key);
        }
        if !no_success || failed.is_empty() {
            return false;
        }
        self.rounds.retain(|(at, _)| now - *at <= 60);
        self.rounds.extend(
            failed
                .iter()
                .filter(|(_, r)| matches!(r, Reason::Timeout | Reason::Requests | Reason::Dns | Reason::Refused))
                .map(|(host, _)| (now, *host)),
        );
        self.rounds.len() >= 4
            && self.rounds.last().is_some_and(|row| row.0 == now)
            && self.rounds[0].0 < now
            && self.rounds.iter().any(|row| row.1 != self.rounds[0].1)
    }
}

#[derive(Default)]
pub struct Detector {
    last: Option<u64>,
    key: Option<u64>,
    misses: u8,
    newest: i64,
    delays: Vec<i64>,
    requests: Vec<(u64, u64, Reason)>,
    verified: bool,
    alerted: Option<Reason>,
    quiet_until: u64,
    after: i64,
    proof: Option<u64>,
    silent: bool,
}

// Require independent recent measurements. Use the slower result for comparisons.
pub fn recent_pair(now: u64, samples: impl Iterator<Item = (i64, u64)>) -> Option<[u64; 2]> {
    let ms = now as i64 * 1000;
    let mut rows: Vec<_> = samples.filter(|(t, _)| *t >= ms - 120000 && *t <= ms + 1000).collect();
    rows.sort_unstable();
    let (a, x) = rows.pop()?;
    let (b, y) = rows.pop()?;
    (a > b).then_some([x, y])
}

impl Detector {
    pub fn multiple_failures(&self) -> bool {
        self.requests.len() >= 3 && self.requests.iter().any(|r| r.1 != self.requests[0].1)
    }

    pub fn can_probe(&self, now: u64) -> bool {
        self.alerted.is_none() && self.requests.is_empty() && self.delays.is_empty() && now >= self.quiet_until
    }

    pub fn cold_failure(&self, now: u64) -> bool {
        !self.verified && self.alerted.is_none() && now >= self.quiet_until && self.multiple_failures()
    }

    pub fn needs_confirmation(&self) -> bool {
        self.alerted.is_some() || !self.verified || !self.requests.is_empty()
    }

    pub fn reset(&mut self) {
        *self = Self {
            quiet_until: self.quiet_until,
            ..Self::default()
        };
    }

    pub fn presented(&mut self, reason: Reason, now: u64) {
        self.alerted = Some(reason);
        self.after = (now as i64 + 1) * 1000;
        self.proof = None;
        self.silent = false;
        self.quiet_until = now + 1800;
    }

    pub fn dismiss(&mut self, now: u64) {
        self.silent = true;
        self.quiet_until = now + 1800;
    }

    fn tick(&mut self, now: u64) {
        if self.last.is_some_and(|last| now < last || now - last > 35) {
            self.reset();
        }
        self.last = Some(now);
    }

    // Explicit sidecar termination is evidence even before the first route snapshot.
    pub fn crashed(&mut self, now: u64) -> Option<Reason> {
        self.tick(now);
        self.confirm_missing(now, Reason::Crash)
    }

    pub fn missing(&mut self, now: u64) -> Option<Reason> {
        self.tick(now);
        if self.key.is_none() && self.misses < 5 {
            self.misses += 1;
            return None;
        }
        self.confirm_missing(now, Reason::Core)
    }

    fn confirm_missing(&mut self, now: u64, reason: Reason) -> Option<Reason> {
        self.misses = self.misses.saturating_add(1);
        (self.misses >= 3 && now >= self.quiet_until && self.alerted.is_none()).then_some(reason)
    }

    pub fn observe(
        &mut self,
        now: u64,
        key: u64,
        history: &[(i64, bool)],
        success: Option<i64>,
        failed: &[(u64, Reason)],
    ) -> Option<Reason> {
        self.tick(now);
        if self.key != Some(key) || self.misses > 0 {
            let previous = (self.alerted, self.silent);
            let same = self.key == Some(key);
            self.reset();
            self.key = Some(key);
            self.last = Some(now);
            self.newest = history
                .iter()
                .map(|h| h.0)
                .max()
                .unwrap_or_default()
                .max(now as i64 * 1000);
            self.verified = success.is_some();
            if !self.verified && !same {
                self.requests
                    .extend(failed.iter().map(|&(target, kind)| (now, target, kind)));
            }
            if same {
                (self.alerted, self.silent) = previous;
                self.after = self.newest;
            }
            return None;
        }
        let ms = now as i64 * 1000;
        self.delays.retain(|t| *t >= ms - 600_000);
        self.requests.retain(|(at, ..)| now - *at <= 60);
        let mut good = success;
        let mut interrupted = !failed.is_empty();
        for &(at, ok) in history {
            if at <= self.newest || at > ms + 1000 {
                continue;
            }
            self.newest = at;
            if ok {
                self.delays.clear();
                self.verified = true;
                self.requests.clear();
                good = good.max(Some(at));
            } else if at >= ms - 600_000 {
                interrupted = true;
                self.delays.push(at);
            }
        }
        if success.is_some() {
            self.verified = true;
            self.requests.clear();
        } else {
            self.requests
                .extend(failed.iter().map(|&(target, kind)| (now, target, kind)));
        }
        // Consume recovery even when notifications are blocked. Never queue stale celebrations.
        if self.alerted.is_some() {
            if interrupted {
                self.proof = None;
                self.after = ms + 1000;
            } else if let Some(at) = good.filter(|&at| at > self.after && at >= ms - 12000 && at <= ms + 1000) {
                self.after = at;
                if self.proof.replace(now).is_some_and(|t| now - t <= 120) {
                    let notify = !self.silent;
                    self.reset();
                    return notify.then_some(Reason::Recovered);
                }
            }
            return None;
        }
        if now < self.quiet_until {
            return None;
        }
        if self.delays.len() >= 3 && self.newest >= ms - 60_000 {
            return Some(Reason::Delay);
        }
        if self.verified && self.multiple_failures() {
            let kind = self.requests[0].2;
            return Some(if self.requests.iter().all(|r| r.2 == kind) {
                kind
            } else {
                Reason::Requests
            });
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cold_start_requires_persistent_evidence() {
        let mut d = Detector::default();
        for t in [0, 10, 20, 30, 40] {
            assert_eq!(d.missing(t), None);
        }
        assert_eq!(d.missing(50), Some(Reason::Core));
        d.presented(Reason::Core, 50);
        assert_eq!(d.missing(60), None);
        let mut d = Detector::default();
        d.observe(0, 1, &[], None, &[]);
        let failed = [(1, Reason::Requests), (2, Reason::Requests), (1, Reason::Timeout)];
        assert_eq!(d.observe(10, 1, &[], None, &failed), None);
        assert!(d.cold_failure(10));
        d.observe(20, 1, &[], Some(19000), &[]);
        assert!(!d.cold_failure(20));
    }

    #[test]
    fn requires_new_distinct_samples_for_one_route() {
        let mut d = Detector::default();
        let h = [(1000, false), (2000, false), (3000, false)];
        for t in [5, 15, 25] {
            assert_eq!(d.observe(t, 1, &h, None, &[]), None);
        }
        let more = [(26000, false), (27000, false), (28000, false)];
        assert_eq!(d.observe(30, 2, &more, None, &[]), None);
        assert_eq!(
            d.observe(40, 2, &[(31000, false), (33000, true), (35000, false)], None, &[]),
            None
        );
        assert_eq!(
            d.observe(50, 2, &[(36000, false), (43000, false)], None, &[]),
            Some(Reason::Delay)
        );
        d.presented(Reason::Delay, 50);
        assert_eq!(d.observe(60, 2, &[(55000, false)], None, &[]), None);
    }

    #[test]
    fn ignores_startup_sleep_and_disabled_proxy() {
        let mut d = Detector::default();
        for t in [0, 10, 20] {
            assert_eq!(d.missing(t), None);
        }
        d.observe(30, 1, &[], None, &[]);
        assert_eq!(d.missing(40), None);
        assert_eq!(d.missing(50), None);
        assert_eq!(d.missing(60), Some(Reason::Core));
        d.presented(Reason::Core, 60);
        d.observe(70, 1, &[], None, &[]);
        for t in [80, 90, 100, 2000] {
            assert_eq!(d.missing(t), None);
        }
        d.observe(2010, 1, &[], None, &[]);
        d.reset();
        for t in [2020, 2030, 2040] {
            assert_eq!(d.missing(t), None);
        }
    }

    #[test]
    fn failures_need_prior_success_and_multiple_destinations() {
        let mut d = Detector::default();
        d.observe(0, 1, &[], None, &[]);
        assert_eq!(
            d.observe(
                10,
                1,
                &[],
                None,
                &[(1, Reason::Requests), (2, Reason::Requests), (3, Reason::Requests)]
            ),
            None
        );
        d.observe(20, 1, &[], Some(19000), &[]);
        assert_eq!(
            d.observe(
                30,
                1,
                &[],
                None,
                &[(1, Reason::Requests), (1, Reason::Requests), (1, Reason::Requests)]
            ),
            None
        );
        assert_eq!(
            d.observe(40, 1, &[], None, &[(2, Reason::Requests)]),
            Some(Reason::Requests)
        );
        assert_eq!(d.observe(50, 1, &[], Some(19000), &[]), None);
    }

    fn incident() -> Detector {
        let mut d = Detector::default();
        d.observe(10, 1, &[], None, &[]);
        d.presented(Reason::Delay, 10);
        d
    }

    #[test]
    fn two_distinct_rounds_recover_once() {
        let mut d = incident();
        assert_eq!(d.observe(20, 1, &[], Some(19000), &[]), None);
        assert_eq!(d.observe(30, 1, &[], Some(19000), &[]), None);
        assert_eq!(d.observe(40, 1, &[(39000, true)], None, &[]), Some(Reason::Recovered));
        assert_eq!(d.observe(50, 1, &[], Some(49000), &[]), None);
        assert_eq!(
            d.observe(60, 1, &[(51000, false), (53000, false), (54000, false)], None, &[]),
            None
        );
    }

    #[test]
    fn interrupted_or_dismissed() {
        let mut d = incident();
        d.observe(20, 1, &[], Some(19000), &[]);
        d.observe(30, 1, &[], None, &[(12, Reason::Requests)]);
        assert_eq!(d.observe(40, 1, &[], Some(39000), &[]), None);
        d.dismiss(41);
        assert_eq!(d.observe(50, 1, &[], Some(49000), &[]), None);
        assert!(d.alerted.is_none());
    }

    #[test]
    fn no_recovery_after_sleep_or_switch() {
        for (t, key) in [(20, 2), (90, 1)] {
            let mut d = incident();
            for at in [t, t + 10, t + 20] {
                assert_eq!(d.observe(at, key, &[], Some(at as i64 * 1000), &[]), None);
            }
        }
    }
}
