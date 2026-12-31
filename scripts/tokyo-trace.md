# Tokyo diagnostic service

The Windows client measures two independent routes. It sends ICMP from the physical adapter to the VPS IPv4 address, then asks the VPS to resolve and probe the destination with ICMP. A timeout on the first leg does not prevent the second. Neither leg proves the path of an individual proxied application connection. Never add the RTTs across rows or legs. Intermediate Linux timings include process startup.

## Server

The service runs on demand under Ubuntu OpenSSH. It uses Python 3, GNU timeout and iputils ping. It does not require a new listener, changes to the proxy, or a daemon restart.

* Install `tokyo-trace.py` as root-owned executable `/usr/local/bin/verge-trace`.
* Use a dedicated password-locked system account `verge-trace` with shell `/bin/sh`, home `/var/lib/verge-trace`, and no supplementary groups. Keep the home and its `.ssh` directory owned by root, group verge-trace, mode 0750.
* Create an empty `last` file in the home owned by verge-trace, mode 0600. This is the only persistent service state. The lock permits one job at a time and a five-second minimum interval.
* In the root-owned `.ssh/authorized_keys`, add the following prefix before each authorized public key. Use a separate key per client. Never authorize a bare key for this account.

```text
restrict,command="/usr/bin/timeout -k 2 75 /usr/local/bin/verge-trace" ssh-ed25519 PUBLIC_KEY
```

The forced command accepts only `trace FAMILY HOPS TARGET` with family 0, 4 or 6, hop limit 1–64 and one public address or DNS name. It validates resolved addresses before invoking ping on a numeric address. An SSH disconnect may leave the current probe running briefly. The hard timeout is 75 seconds. Remove the corresponding authorization to revoke future access.

## Windows client

Keep these files in `%LOCALAPPDATA%\VergeTrace` under an ACL restricted to the current Windows user. Never put them in Git or a distributable build.

* `tokyo.txt` contains the IPv4 address for the first leg followed by the SSH transport address, separated by a space.
* `tokyo` is the dedicated private key for Windows OpenSSH batch use.
* `known_hosts` contains the transport address and host key verified against the Lightsail console.

The current deployment uses IPv6 for SSH. With no diagnostic profile, the full trace cannot connect to Tokyo. The full trace sends the target to Tokyo and includes both legs in copied and saved output. Treat exported reports as network information.

## Checking reachability

The fixed panel reads the VPS IPv4 from the client profile. Its ICMP indicator reflects the first leg of the current run. The diagnostic service indicator reflects the SSH request and response for the second leg. The client closes the SSH session after the request, so a completed response does not imply an ongoing connection.

For the deployed Lightsail instance, allow IPv4 Ping (echo request type 8) only from the physical network's public IPv4 /32. For direct IPv6 Ping tests, allow ICMPv6 echo request type 128 from the corresponding /128. These grants are separate from SSH and proxy traffic. When the client's public address changes, verify the new source, update the matching rule and remove the obsolete address. Use the physical network's egress address, not the proxy exit. To roll back the reachability change, remove only those two Ping grants.

## Domestic access

When no supported Tokyo exit is selected, only the physical trace is available. The Windows resolver supplies the selected numeric target to the backend, which checks the local Country.mmdb before authorizing ICMP to that same address. Only CN is accepted. Unknown addresses, other regions and lookup failures stop the probe. Domains are classified by the selected address, so a CDN or DNS change can affect eligibility.

Global mode follows GLOBAL. Rule mode follows the MATCH policy through the live proxy groups. A leaf must match the configured Tokyo server, protocol and port. Direct mode, ambiguous exits and unavailable core data fall back to domestic access. The UI and backend recheck selection during use. This is a local feature restriction based on the selected configuration. It does not verify account ownership. The remote diagnostic service still requires an authorized SSH key.
