[CmdletBinding(DefaultParameterSetName='Build')]
param(
    [Parameter(Mandatory)][string]$Payload,
    [Parameter(Mandatory,ParameterSetName='Build')][string]$Runtime,
    [Parameter(Mandatory,ParameterSetName='Build')][string]$MakeNSIS,
    [Parameter(Mandatory,ParameterSetName='Build')][string]$OutputDirectory,
    [Parameter(Mandatory,ParameterSetName='Check')][switch]$CheckOnly,
    [string]$BuiltApp
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/..").Path
if (!$BuiltApp) { $BuiltApp = Join-Path $root 'target/fast-release/clash-verge.exe' }
$Payload = (Resolve-Path -LiteralPath $Payload).Path
$tag = git -C $root describe --tags --exact-match --match 'v[0-9]*' HEAD
if ($LASTEXITCODE -ne 0 -or $tag -notmatch '^v(\d+\.\d+\.\d+)$') { throw 'Expected a release tag vX.Y.Z at HEAD.' }
$version = $Matches[1]
$app = Join-Path $Payload 'Clash Verge重制版.exe'
if ((Get-FileHash -LiteralPath $app).Hash -ne (Get-FileHash -LiteralPath $BuiltApp).Hash) {
    throw 'The staged application differs from the selected build. Refresh the payload.'
}
foreach ($item in 'verge-mihomo.exe','verge-mihomo-alpha.exe','resources/Country.mmdb','resources/ASN.mmdb','resources/geoip.dat','resources/geosite.dat') {
    if ((Get-Item -LiteralPath (Join-Path $Payload $item)).Length -le 0) { throw "Empty component: $item" }
}
$service = Get-Content -Raw -Encoding UTF8 -LiteralPath "$root/src-tauri/src/core/service.rs"
foreach ($suffix in @('', '-install', '-uninstall')) {
    $name = "clash-verge-service$suffix.exe"
    $hash = (Get-FileHash -LiteralPath "$Payload/dev-service/$name").Hash.ToLowerInvariant()
    if (!$service.Contains('("' + $name + '", "' + $hash + '")')) { throw "Incorrect development service: $name" }
}
$stable = (Get-FileHash -LiteralPath "$Payload/verge-mihomo.exe").Hash
$alpha = (Get-FileHash -LiteralPath "$Payload/verge-mihomo-alpha.exe").Hash
if (Get-ChildItem -LiteralPath $Payload -Filter '*.lnk' -File -Recurse) { throw 'Remove shortcuts from the staging copy. NSIS creates the launchers.' }
if ($CheckOnly) { Write-Output "Payload checks passed for $tag. No installer built."; return }
$Runtime = (Resolve-Path -LiteralPath $Runtime).Path
$MakeNSIS = (Resolve-Path -LiteralPath $MakeNSIS).Path
$signature = Get-AuthenticodeSignature -LiteralPath $Runtime
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') {
    throw 'The standalone WebView2 x64 installer must have a valid Microsoft signature.'
}
if ((Get-Item -LiteralPath $Runtime).Length -lt 50MB) { throw 'Expected standalone WebView2, not a bootstrapper.' }
$output = (New-Item -ItemType Directory -Force -Path $OutputDirectory).FullName
$exe = Join-Path $output "Verge-Remake-$version-Windows-x64-Offline.exe"
& $MakeNSIS /V3 /INPUTCHARSET UTF8 "/DREMAKE_VERSION=$version" "/DROOT=$root" "/DPAYLOAD=$Payload" "/DRUNTIME=$Runtime" "/DOUT=$exe" "/DSTABLE=$stable" "/DALPHA=$alpha" "$root/src-tauri/packages/windows/remake-offline.nsi"
if ($LASTEXITCODE) { throw "NSIS failed: $LASTEXITCODE" }
$hash = (Get-FileHash -LiteralPath $exe).Hash
Set-Content -LiteralPath "$exe.sha256" -Encoding ascii -Value "$hash  $(Split-Path $exe -Leaf)"
foreach ($artifact in @($app,$exe)) {
    $sig = Get-AuthenticodeSignature -LiteralPath $artifact
    [pscustomobject]@{File=(Split-Path $artifact -Leaf);SHA256=(Get-FileHash -LiteralPath $artifact).Hash;Status=$sig.Status.ToString();Publisher=$sig.SignerCertificate.Subject;TimestampAuthority=$sig.TimeStamperCertificate.Subject}
    if ($sig.Status -ne 'Valid' -or !$sig.TimeStamperCertificate) { Write-Warning "Signature or timestamp not verified for $artifact" }
}
