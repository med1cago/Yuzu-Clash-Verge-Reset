#!/usr/bin/python3 -I
"""Single-request Tokyo trace service. Run only as the restricted SSH account."""
import fcntl
import ipaddress
import os
import re
import socket
import subprocess
import sys
import time

request = os.getenv("SSH_ORIGINAL_COMMAND", "")
match = re.fullmatch(r"trace ([046]) ([0-9]{1,2}) ([a-zA-Z0-9.:-]{1,254})", request)
if not match or not 1 <= int(match[2]) <= 64:
    sys.exit(31)

lock = open("/var/lib/verge-trace/last", "r+", encoding="ascii")
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit(33)
now = int(time.time())
if now - int(lock.read() or "0") < 5:
    sys.exit(33)
lock.seek(0)
lock.write(str(now))
lock.truncate()
lock.flush()
os.set_inheritable(lock.fileno(), True)

name = match[3]
family = int(match[1])
try:
    candidates = [ipaddress.ip_address(name)]
except ValueError:
    if not re.fullmatch(r"(?:[a-zA-Z0-9-]{1,63}\.)+[a-zA-Z]{2,63}\.?", name):
        sys.exit(31)
    try:
        answers = socket.getaddrinfo(name.rstrip(".") + ".", None, 0, socket.SOCK_DGRAM)
    except socket.gaierror:
        sys.exit(32)
    candidates = [ipaddress.ip_address(a[4][0]) for a in answers]

addresses = [ip for ip in candidates if not family or ip.version == family]
if not addresses:
    sys.exit(32)
# Pin the resolved IP. Never pass the user's hostname to the probe process.
for ip in addresses:
    if not ip.is_global or ip.is_multicast or ip.is_loopback or ip.is_reserved:
        sys.exit(31)
    if ip.version == 6 and (ip not in ipaddress.ip_network("2000::/3") or ip.sixtofour or ip.teredo):
        sys.exit(31)
dest = min(addresses, key=lambda ip: ip.version)
print(f"Tokyo DNS / IP: {dest}", flush=True)
# Use the distribution's unprivileged ping. Intermediate ICMP errors do not
# include RTT, so report wall time including ping startup as an estimate.
for ttl in range(1, int(match[2]) + 1):
    started = time.monotonic()
    probe = subprocess.run(
        ["/usr/bin/ping", f"-{dest.version}", "-n", "-c", "1", "-W", "0.8",
         "-t", str(ttl), str(dest)],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        env={"LC_ALL": "C"}, timeout=3, check=False,
    )
    elapsed = (time.monotonic() - started) * 1000
    if probe.returncode == 0:
        timing = re.search(r"time[=<]([0-9.]+) ms", probe.stdout)
        ms = timing[1] if timing else f"{elapsed:.2f}"
        print(f"{ttl}: {dest} {ms}ms reached", flush=True)
        break
    if probe.returncode != 1:
        sys.exit(34)
    router = re.search(r"From ([0-9a-fA-F.:]+) .*exceeded", probe.stdout, re.I)
    if router:
        print(f"{ttl}: {router[1]} {elapsed:.2f}ms estimated", flush=True)
    else:
        print(f"{ttl}: no reply", flush=True)
else:
    print("Hop limit exhausted", flush=True)
