use serde_yaml_ng::{Mapping, Value};

macro_rules! revise {
    ($map: expr, $key: expr, $val: expr) => {
        let ret_key = Value::String($key.into());
        $map.insert(ret_key, Value::from($val));
    };
}

pub fn use_tun(mut config: Mapping, enable: bool) -> Mapping {
    let tun_key = Value::from("tun");
    let tun_val = config.get(&tun_key);
    let mut tun_val = tun_val.map_or_else(Mapping::new, |val| {
        val.as_mapping().cloned().unwrap_or_else(Mapping::new)
    });

    if enable {
        let dns_key = Value::from("dns");
        let dns_val = config.get(&dns_key);
        let mut dns_val = dns_val.map_or_else(Mapping::new, |val| {
            val.as_mapping().cloned().unwrap_or_else(Mapping::new)
        });
        let ipv6_key = Value::from("ipv6");
        let ipv6_val = config.get(&ipv6_key).and_then(|v| v.as_bool()).unwrap_or(false);

        let current_mode = dns_val
            .get(Value::from("enhanced-mode"))
            .and_then(|v| v.as_str())
            .unwrap_or("fake-ip");

        if current_mode == "fake-ip" || !dns_val.contains_key(Value::from("enhanced-mode")) {
            revise!(dns_val, "enable", true);
            revise!(dns_val, "ipv6", ipv6_val);

            if !dns_val.contains_key(Value::from("enhanced-mode")) {
                revise!(dns_val, "enhanced-mode", "fake-ip");
            }

            if !dns_val.contains_key(Value::from("fake-ip-range")) {
                revise!(dns_val, "fake-ip-range", "198.18.0.1/16");
            }

            if ipv6_val && !dns_val.contains_key(Value::from("fake-ip-range6")) {
                revise!(dns_val, "fake-ip-range6", "2001:2::0/64");
            }
        }

        revise!(config, "dns", dns_val);
    }

    revise!(tun_val, "enable", enable);
    revise!(config, "tun", tun_val);

    config
}

#[cfg(all(windows, feature = "dev-sidecar"))]
pub(super) fn isolate_tun_addresses(config: &mut Mapping) {
    // Mihomo derives the IPv4 interface from the final DNS range, even in redir-host mode.
    let Some(tun) = config.get_mut("tun").and_then(Value::as_mapping_mut) else {
        return;
    };
    if tun.get("enable").and_then(Value::as_bool) != Some(true) {
        return;
    }
    let legacy_v6 = "fdfe:dcba:9876::1/126";
    if tun.get("inet6-address").is_none_or(|v| {
        v.as_sequence()
            .is_some_and(|a| a.is_empty() || (a.len() == 1 && a[0].as_str() == Some(legacy_v6)))
    }) {
        revise!(
            tun,
            "inet6-address",
            Value::Sequence(vec![Value::from("2001:2:0:19::1/126")])
        );
    }
    let dns = config
        .entry(Value::from("dns"))
        .or_insert_with(|| Value::Mapping(Mapping::new()));
    let Some(dns) = dns.as_mapping_mut() else { return };
    if matches!(
        dns.get("fake-ip-range").and_then(Value::as_str),
        None | Some("" | "198.18.0.1/16" | "198.18.0.0/16")
    ) {
        revise!(dns, "fake-ip-range", "198.19.0.1/16");
    }
    if matches!(
        dns.get("fake-ip-range6").and_then(Value::as_str),
        Some("fdfe:dcba:9876::1/64" | "2001:2::0/64" | "2001:2::/64")
    ) {
        revise!(dns, "fake-ip-range6", "2001:2:0:19::1/64");
    }
}

#[cfg(all(test, windows, feature = "dev-sidecar"))]
#[test]
fn isolates_final_tun_defaults_only() {
    let mut config = use_tun(Mapping::new(), false);
    let off = config.clone();
    isolate_tun_addresses(&mut config);
    assert_eq!(config, off);
    let mut config = use_tun(config, true);
    isolate_tun_addresses(&mut config);
    assert_eq!(config["dns"]["fake-ip-range"].as_str(), Some("198.19.0.1/16"));
    assert_eq!(config["tun"]["inet6-address"][0].as_str(), Some("2001:2:0:19::1/126"));
    config["dns"]["fake-ip-range"] = Value::from("198.19.128.1/17");
    config["tun"]["inet6-address"][0] = Value::from("fd00:1::1/126");
    let custom = config.clone();
    isolate_tun_addresses(&mut config);
    assert_eq!(config, custom);
}
