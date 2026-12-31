# Run only in the diagnostic child. Never edit adapters, DNS settings or routes.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$target = $env:TRACE_TARGET
$family = [int]$env:TRACE_FAMILY
$literal = $null
if ([ipaddress]::TryParse($target, [ref]$literal)) {
    $version = if ($literal.AddressFamily -eq 'InterNetwork') { 4 } else { 6 }
    if (($family -and $family -ne $version) -or $literal.IsIPv4MappedToIPv6) { exit 23 }
    $family = $version
}

function Get-AdapterDns($index) {
    foreach ($server in (Get-DnsClientServerAddress -InterfaceIndex $index).ServerAddresses) {
        if (!$server) { continue }
        $route = Find-NetRoute -RemoteIPAddress $server -ErrorAction SilentlyContinue
        if ($route -and $route[0].InterfaceIndex -eq $index) { return $server }
    }
}

$physical = @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | Select-Object -ExpandProperty ifIndex)
$failure = 20
$destination = $null
foreach ($version in 4, 6) {
    if ($family -and $family -ne $version) { continue }
    $prefix = if ($version -eq 4) { '0.0.0.0/0' } else { '::/0' }
    $routes = Get-NetRoute -DestinationPrefix $prefix -ErrorAction SilentlyContinue |
        Where-Object { $_.InterfaceIndex -in $physical } |
        Sort-Object { $_.RouteMetric + $_.InterfaceMetric }
    $route = $routes | Select-Object -First 1
    if (!$route) { continue }
    $index = $route.InterfaceIndex
    # Source binding requires strong-host sending on competing interfaces.
    $weak = Get-NetIPInterface -AddressFamily "IPv$version" -ConnectionState Connected |
        Where-Object { $_.InterfaceIndex -ne $index -and $_.WeakHostSend -eq 'Enabled' }
    if ($weak) { continue }
    $source = Get-NetIPAddress -InterfaceIndex $index -AddressFamily "IPv$version" |
        Where-Object { $_.AddressState -eq 'Preferred' -and !$_.SkipAsSource -and $_.IPAddress -notmatch '^(fe80:|169\.254\.)' } |
        Select-Object -First 1
    if (!$source) { continue }
    if (!$literal -or $env:TRACE_RESOLVE -eq '1') { $dns = Get-AdapterDns $index }
    if ($literal) { $destination = $literal; break }
    $failure = 21
    if (!$dns) { continue }
    $type = if ($version -eq 4) { 'A' } else { 'AAAA' }
    $record = Resolve-DnsName ($target.TrimEnd('.') + '.') -Server $dns -DnsOnly -NoHostsFile -Type $type -QuickTimeout -ErrorAction SilentlyContinue |
        Where-Object { $_.Type -eq $type -and $_.Section -eq 'Answer' } | Select-Object -First 1
    if ($record) { $destination = [ipaddress]$record.IPAddress; break }
}
if (!$destination) { exit $failure }
if ($destination.ToString() -match '^(198\.(18|19)\.|2001:2:)' -or [ipaddress]::IsLoopback($destination)) { exit 22 }
if ($env:TRACE_DOMESTIC_ONLY -eq '1') {
    # Keep the resolved IP pinned while the parent checks its local country database.
    [Console]::WriteLine($destination.ToString())
    if ([Console]::ReadLine() -ne 'ok') { exit 25 }
}
Write-Output "物理网卡 $($source.InterfaceAlias) · $($source.IPAddress) → $target [$destination]"

Add-Type -TypeDefinition @'
using System;
using System.Net;
using System.Runtime.InteropServices;

public static class RouteProbe {
    [DllImport("iphlpapi.dll")] static extern IntPtr IcmpCreateFile();
    [DllImport("iphlpapi.dll")] static extern IntPtr Icmp6CreateFile();
    [DllImport("iphlpapi.dll")] static extern bool IcmpCloseHandle(IntPtr handle);
    [DllImport("iphlpapi.dll", SetLastError=true)]
    static extern uint IcmpSendEcho2Ex(IntPtr handle, IntPtr ev, IntPtr cb, IntPtr ctx,
        uint src, uint dst, byte[] data, ushort len, byte[] options, [Out] byte[] reply, uint size, uint timeout);
    [DllImport("iphlpapi.dll", SetLastError=true)]
    static extern uint Icmp6SendEcho2(IntPtr handle, IntPtr ev, IntPtr cb, IntPtr ctx,
        byte[] src, byte[] dst, byte[] data, ushort len, byte[] options, [Out] byte[] reply, uint size, uint timeout);

    static byte[] SockAddr(IPAddress address) {
        var bytes = new byte[28]; // SOCKADDR_IN6
        bytes[0] = 23;
        address.GetAddressBytes().CopyTo(bytes, 8);
        BitConverter.GetBytes((uint)address.ScopeId).CopyTo(bytes, 24);
        return bytes;
    }

    public static uint Send(IPAddress src, IPAddress dst, byte ttl, uint timeout, out string address, out uint ms) {
        bool v6 = dst.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6;
        var handle = v6 ? Icmp6CreateFile() : IcmpCreateFile();
        if (handle == new IntPtr(-1)) throw new InvalidOperationException();
        try {
            var reply = new byte[1024];
            var options = new byte[16]; // IP_OPTION_INFORMATION, TTL followed by zeroed fields
            options[0] = ttl;
            var z = IntPtr.Zero;
            uint count = v6
                ? Icmp6SendEcho2(handle, z, z, z, SockAddr(src), SockAddr(dst),
                    new byte[16], 16, options, reply, 1024, timeout)
                : IcmpSendEcho2Ex(handle, z, z, z, BitConverter.ToUInt32(src.GetAddressBytes(), 0),
                    BitConverter.ToUInt32(dst.GetAddressBytes(), 0), new byte[16], 16, options, reply, 1024, timeout);
            address = "";
            ms = 0;
            if (count == 0) return (uint)Marshal.GetLastWin32Error();
            // ICMPV6_ECHO_REPLY uses packed IPV6_ADDRESS_EX before Status and RoundTripTime.
            var ip = new byte[v6 ? 16 : 4];
            Array.Copy(reply, v6 ? 6 : 0, ip, 0, ip.Length);
            address = new IPAddress(ip).ToString();
            ms = BitConverter.ToUInt32(reply, v6 ? 32 : 8);
            return BitConverter.ToUInt32(reply, v6 ? 28 : 4);
        } finally { IcmpCloseHandle(handle); }
    }
}
'@

for ($ttl = 1; $ttl -le [int]$env:TRACE_HOPS; $ttl++) {
    $peer = ''
    $done = $false
    $times = foreach ($attempt in 1..3) {
        $address = ''
        $ms = [uint32]0
        $status = [RouteProbe]::Send($source.IPAddress, $destination, $ttl, $env:TRACE_TIMEOUT, [ref]$address, [ref]$ms)
        if ($status -eq 11010) { '*'; continue }
        if ($status -notin 0, 11013) { [Console]::WriteLine("ICMP $status"); exit 24 }
        if ($status -eq 0) { $done = $true }
        if (!$peer -or $done) { $peer = $address }
        if ($ms) { "$ms ms" } else { '<1 ms' }
    }
    if ($peer -and $dns -and $env:TRACE_RESOLVE -eq '1') {
        $ptr = Resolve-DnsName $peer -Type PTR -Server $dns -DnsOnly -NoHostsFile -QuickTimeout -ErrorAction SilentlyContinue |
            Where-Object Type -eq PTR | Select-Object -First 1
        if ($ptr) { $peer = "$($ptr.NameHost) [$peer]" }
    }
    Write-Output ("{0,3} {1,8} {2,8} {3,8}  {4}" -f $ttl, $times[0], $times[1], $times[2], $peer)
    if ($done) { Write-Output '已到达目标'; exit 0 }
}
Write-Output '已达到最大跳数，未确认到达目标'
