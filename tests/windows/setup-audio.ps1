<#
.SYNOPSIS
Prepares a Windows runner for the proofs: the Windows Audio service running, VB-CABLE installed,
a second playback device (Scream) installed and set as the default, and the cable switched on.

.DESCRIPTION
Each stage is a function, called in order at the bottom. The VB-CABLE package (a VB-Audio product,
www.vb-cable.com, donationware) must already be in vendor\vbcable, put there unmodified by
scripts\fetch-vendor.mjs. Writes windows-setup.json (which way the cable was installed) and
windows-setup.log in the current directory. Every external program runs under a time limit, so a
dialog nobody can click ends in a clear failure instead of a hang.

It changes machine-wide settings: it trusts certificates as root and trusted publisher, installs
kernel drivers, and forces the microphone privacy policy on. It is meant for a throwaway CI machine
only, and refuses to run anywhere else unless -ThisMachineIsThrowaway is given.

With -SkipCable it installs no cable: it only trusts the signers of the cable package's driver
catalogues (so that MiniDJ Setup can later install the cable without a prompt), installs Scream and
makes it the default. The cable must then not be on the machine yet; if it is, that is an error.

.EXAMPLE
pwsh tests/windows/setup-audio.ps1 -Helper native/helper/target/release/minidj-helper.exe
#>
param(
    [Parameter(Mandatory = $true)] [string] $Helper,
    [string] $VendorDir = (Join-Path $PSScriptRoot '..\..\vendor\vbcable'),
    [string] $WorkDir = (Join-Path ([System.IO.Path]::GetTempPath()) 'minidj-setup'),
    [string] $ResultFile = 'windows-setup.json',
    [switch] $SkipCable,
    [switch] $ThisMachineIsThrowaway
)

# This must stay the first thing the script does: nothing may change before it.
if ($env:GITHUB_ACTIONS -ne 'true' -and -not $ThisMachineIsThrowaway) {
    Write-Host 'setup-audio: refusing to run. This script trusts its own certificates as root, installs'
    Write-Host 'drivers and forces the microphone policy on, machine-wide. It is for a throwaway GitHub'
    Write-Host 'Actions runner. To run it on another machine you are prepared to discard, pass -ThisMachineIsThrowaway.'
    exit 2
}

$ErrorActionPreference = 'Stop'
# Exit codes of programs are checked where they matter; a non-zero one must not end the script by itself.
$PSNativeCommandUseErrorActionPreference = $false

$SecondDevice = 'Scream'
$ScreamUrl = 'https://github.com/duncanthrax/scream/releases/download/4.0/Scream4.0.zip'
$ScreamReleaseApi = 'https://api.github.com/repos/duncanthrax/scream/releases/tags/4.0'
$CableHardwareId = 'VBAudioVACWDM'

$script:Result = [ordered]@{ cableInstall = $null; secondDevice = $null; steps = @() }
$script:ScreamDir = $null

New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
$Helper = (Resolve-Path -LiteralPath $Helper).Path
Start-Transcript -Path 'windows-setup.log' -Force | Out-Null

function Write-Stage([string] $Text) {
    Write-Host ''
    Write-Host "==== $Text"
    $script:Result.steps += $Text
}

# Runs a program with its output captured, ending it (and what it started) after $TimeoutSeconds.
# $Environment sets variables for that program alone (a value of $null removes one).
function Invoke-Limited {
    param([string] $FilePath, [string[]] $Arguments = @(), [int] $TimeoutSeconds = 60, [hashtable] $Environment = @{})
    $info = [System.Diagnostics.ProcessStartInfo]::new($FilePath)
    foreach ($a in $Arguments) { $info.ArgumentList.Add($a) }
    # EnvironmentVariables (a StringDictionary, a public type) starts as this process's environment.
    foreach ($name in $Environment.Keys) {
        if ($null -eq $Environment[$name]) { $info.EnvironmentVariables.Remove($name) } else { $info.EnvironmentVariables[$name] = $Environment[$name] }
    }
    $info.UseShellExecute = $false
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.CreateNoWindow = $true
    Write-Host "> $FilePath $($Arguments -join ' ')"
    $p = [System.Diagnostics.Process]::Start($info)
    $out = $p.StandardOutput.ReadToEndAsync()
    $err = $p.StandardError.ReadToEndAsync()
    $timedOut = -not $p.WaitForExit($TimeoutSeconds * 1000)
    if ($timedOut) {
        Write-Host "  (still running after $TimeoutSeconds s: ending it)"
        & taskkill /F /T /PID $p.Id | Out-Host
        $null = $p.WaitForExit(10000)
    }
    $stdout = if ($out.Wait(5000)) { $out.Result } else { '' }
    $stderr = if ($err.Wait(5000)) { $err.Result } else { '' }
    if ($stdout.Trim()) { Write-Host ($stdout.TrimEnd() -replace '(?m)^', '  ') }
    if ($stderr.Trim()) { Write-Host ($stderr.TrimEnd() -replace '(?m)^', '  ! ') }
    $code = if ($timedOut) { $null } else { $p.ExitCode }
    Write-Host "  exit: $(if ($timedOut) { 'timed out' } else { $code })"
    return [pscustomobject]@{ ExitCode = $code; TimedOut = $timedOut; Stdout = $stdout; Stderr = $stderr }
}

# Runs the helper and returns its exit code and the last JSON line it printed. The helper's test commands
# (`test listen` here) run only in a test run: those, and only those, get MINIDJ_TEST=1.
function Invoke-Helper([string[]] $Arguments, [int] $TimeoutSeconds = 30) {
    $testRun = if ($Arguments.Count -gt 0 -and $Arguments[0] -ceq 'test') { '1' } else { $null }
    $r = Invoke-Limited -FilePath $Helper -Arguments $Arguments -TimeoutSeconds $TimeoutSeconds -Environment @{ MINIDJ_TEST = $testRun }
    $json = $null
    $lines = @($r.Stdout -split "`r?`n" | Where-Object { $_.Trim() })
    if ($lines.Count -gt 0) {
        try { $json = $lines[-1] | ConvertFrom-Json } catch { $json = $null }
    }
    return [pscustomobject]@{ ExitCode = $r.ExitCode; Json = $json }
}

function Test-CablePresent {
    $r = Invoke-Helper @('audio', 'cable', 'status')
    return $r.ExitCode -eq 0
}

function Wait-Cable([int] $Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    do {
        if (Test-CablePresent) { return $true }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    return $false
}

function Get-PlaybackDevice([string] $Match) {
    $r = Invoke-Helper @('audio', 'devices')
    if ($r.ExitCode -ne 0 -or $null -eq $r.Json) { return $null }
    return @($r.Json.render | Where-Object { $_.name -like "*$Match*" -and $_.state -eq 'active' }) | Select-Object -First 1
}

function Wait-PlaybackDevice([string] $Match, [int] $Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    do {
        if (Get-PlaybackDevice $Match) { return $true }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    return $false
}

function Restart-AudioServices {
    foreach ($svc in 'AudioEndpointBuilder', 'Audiosrv') {
        try { Restart-Service -Name $svc -Force -ErrorAction Stop; Write-Host "restarted $svc" }
        catch { Write-Warning "could not restart ${svc}: $_" }
    }
}

function Show-MediaDevices {
    Get-PnpDevice -Class MEDIA -ErrorAction SilentlyContinue |
        Format-Table -AutoSize Status, FriendlyName, InstanceId | Out-String | Write-Host
}

# --- Stage 1 ------------------------------------------------------------------------------------

function Start-AudioService {
    Write-Stage 'Start the Windows Audio service'
    foreach ($svc in 'AudioEndpointBuilder', 'Audiosrv') {
        Set-Service -Name $svc -StartupType Automatic
        Start-Service -Name $svc
    }
    Get-Service AudioEndpointBuilder, Audiosrv | Format-Table -AutoSize Name, Status, StartType | Out-String | Write-Host
}

# Windows' microphone privacy setting decides whether desktop programs may open any recording device,
# the cable's included: when it is off, every capture fails with "Access is denied". Allow it for
# this machine and this user.
function Grant-MicrophoneAccess {
    Write-Stage 'Allow programs to record (microphone privacy)'
    $store = 'SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone'
    foreach ($key in "HKLM:\$store", "HKLM:\$store\NonPackaged", "HKCU:\$store", "HKCU:\$store\NonPackaged") {
        $before = (Get-ItemProperty -Path $key -Name Value -ErrorAction SilentlyContinue).Value
        if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
        Set-ItemProperty -Path $key -Name Value -Value 'Allow' -Type String
        Write-Host "$key Value: $(if ($before) { $before } else { '(unset)' }) -> Allow"
    }
    $policy = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\AppPrivacy'
    if (-not (Test-Path $policy)) { New-Item -Path $policy -Force | Out-Null }
    Set-ItemProperty -Path $policy -Name LetAppsAccessMicrophone -Value 1 -Type DWord
    Write-Host "$policy LetAppsAccessMicrophone -> 1 (force allow)"
}

# Records briefly from the cable, to show in the log whether recording is allowed.
function Test-CableRecording {
    Write-Stage 'Check that the cable can be recorded'
    $r = Invoke-Helper @('test', 'listen', '--capture', 'CABLE Output', '--hz', '440', '--seconds', '1')
    if ($r.ExitCode -ne 0) {
        Write-Host "::warning::setup-audio: recording from CABLE Output still fails (exit $($r.ExitCode)); the cable proofs will fail"
    }
}

# --- Shared: the Scream package, which also carries devcon ----------------------------------------

function Get-ScreamPackage {
    if ($script:ScreamDir) { return $script:ScreamDir }
    $zip = Join-Path $WorkDir 'Scream.zip'
    $dir = Join-Path $WorkDir 'scream'
    try {
        Invoke-WebRequest -Uri $ScreamUrl -OutFile $zip -TimeoutSec 120
    } catch {
        Write-Warning "downloading $ScreamUrl failed: $_; looking up the release's assets"
        $release = Invoke-RestMethod -Uri $ScreamReleaseApi -TimeoutSec 60
        Write-Host "assets: $(($release.assets | ForEach-Object name) -join ', ')"
        $asset = @($release.assets | Where-Object { $_.name -like '*.zip' }) | Select-Object -First 1
        if (-not $asset) { throw "the Scream 4.0 release has no zip asset" }
        Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -TimeoutSec 120
    }
    if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
    Expand-Archive -LiteralPath $zip -DestinationPath $dir -Force
    $script:ScreamDir = $dir
    return $dir
}

function Get-Devcon {
    $kits = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\Tools' -Recurse -Filter devcon.exe -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match '\\x64\\' } | Select-Object -First 1
    if ($kits) { return $kits.FullName }
    $fromScream = Get-ChildItem (Get-ScreamPackage) -Recurse -Filter 'devcon-x64.exe' | Select-Object -First 1
    if ($fromScream) { return $fromScream.FullName }
    throw 'no devcon.exe found (neither in the Windows Driver Kit nor in the Scream package)'
}

# --- Stage 2 ------------------------------------------------------------------------------------

# Trusts the signers of the package's driver catalogues, so Windows installs without asking.
function Add-CatalogSigners([string] $Dir) {
    foreach ($cat in @(Get-ChildItem $Dir -Recurse -Filter '*.cat')) {
        $sig = Get-AuthenticodeSignature -FilePath $cat.FullName
        Write-Host "$($cat.Name): $($sig.Status) $(if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject })"
        if (-not $sig.SignerCertificate) { continue }
        $cer = Join-Path $WorkDir "$($cat.BaseName).cer"
        [System.IO.File]::WriteAllBytes($cer, $sig.SignerCertificate.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert))
        Import-Certificate -FilePath $cer -CertStoreLocation Cert:\LocalMachine\TrustedPublisher | Out-Null
    }
}

function Install-Cable {
    Write-Stage 'Install VB-CABLE'
    $pkg = (Resolve-Path -LiteralPath $VendorDir).Path
    $setup = Join-Path $pkg 'VBCABLE_Setup_x64.exe'
    if (-not (Test-Path $setup)) { throw "$setup is missing: run node scripts/fetch-vendor.mjs first" }
    if (Test-CablePresent) {
        $script:Result.cableInstall = 'already-installed'
        Write-Host 'VB-CABLE INSTALLED BY: it was already installed'
        return
    }
    Add-CatalogSigners $pkg

    # The product's own install path first: the one the MiniDJ installer will use.
    $r = Invoke-Limited -FilePath $setup -Arguments @('-i', '-h') -TimeoutSeconds 90
    if (Wait-Cable 60) {
        $script:Result.cableInstall = 'setup-exe'
        Write-Host 'VB-CABLE INSTALLED BY: VBCABLE_Setup_x64.exe -i -h'
        return
    }
    Write-Warning "VBCABLE_Setup_x64.exe -i -h did not produce the cable (exit $($r.ExitCode), timed out: $($r.TimedOut)); falling back to devcon"
    Show-MediaDevices

    # The devcon recipe (LABSN/sound-ci-helpers): the Windows 10 driver first, then the Windows 7 one,
    # which Windows Server may accept when it refuses the attestation-signed Windows 10 driver.
    $devcon = Get-Devcon
    foreach ($name in 'win10', 'win7') {
        $inf = Get-ChildItem $pkg -Recurse -Filter "vbMmeCable64_$name.inf" | Select-Object -First 1
        if (-not $inf) { Write-Warning "the package has no vbMmeCable64_$name.inf"; continue }
        Invoke-Limited -FilePath $devcon -Arguments @('install', $inf.FullName, $CableHardwareId) -TimeoutSeconds 90 | Out-Null
        Show-MediaDevices
        Restart-AudioServices
        if (Wait-Cable 30) {
            $script:Result.cableInstall = "devcon-$name"
            Write-Host "VB-CABLE INSTALLED BY: devcon install vbMmeCable64_$name.inf $CableHardwareId"
            return
        }
        Write-Warning "devcon with vbMmeCable64_$name.inf did not produce the cable"
        Invoke-Limited -FilePath $devcon -Arguments @('remove', $CableHardwareId) -TimeoutSeconds 60 | Out-Null
    }
    throw 'VB-CABLE could not be installed: neither VBCABLE_Setup_x64.exe nor devcon produced both cable endpoints'
}

# -SkipCable: no cable, but its signers trusted, so that the installer under test can install it silently.
function Approve-CablePackage {
    Write-Stage 'Trust the VB-CABLE package (the cable itself is left to MiniDJ Setup)'
    $pkg = (Resolve-Path -LiteralPath $VendorDir).Path
    if (-not (Test-Path (Join-Path $pkg 'VBCABLE_Setup_x64.exe'))) { throw "$pkg has no VBCABLE_Setup_x64.exe: run node scripts/fetch-vendor.mjs first" }
    if (Test-CablePresent) {
        $script:Result.cableInstall = 'skipped-but-present'
        throw 'a cable is already on this machine, but -SkipCable needs a machine without one'
    }
    Add-CatalogSigners $pkg
    Get-ChildItem Cert:\LocalMachine\TrustedPublisher | Format-Table -AutoSize Subject, Thumbprint | Out-String | Write-Host
    $script:Result.cableInstall = 'skipped'
    Write-Host 'VB-CABLE: not installed (-SkipCable); its signers are trusted'
}

# --- Stage 3 ------------------------------------------------------------------------------------

function Find-Signtool {
    $onPath = Get-Command signtool.exe -ErrorAction SilentlyContinue
    if ($onPath) { return $onPath.Source }
    $kit = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Recurse -Filter signtool.exe -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match '\\x64\\' } | Sort-Object FullName -Descending | Select-Object -First 1
    if ($kit) { return $kit.FullName }
    return $null
}

function Install-SecondDevice {
    Write-Stage "Install the second playback device ($SecondDevice)"
    if (Get-PlaybackDevice $SecondDevice) {
        $script:Result.secondDevice = 'already-installed'
        Write-Host "$SecondDevice is already installed"
        return
    }
    $dir = Get-ScreamPackage
    $inf = Get-ChildItem $dir -Recurse -Filter 'Scream.inf' | Where-Object { $_.FullName -match '\\x64\\' } | Select-Object -First 1
    if (-not $inf) { throw "the Scream package has no x64 Scream.inf (files: $((Get-ChildItem $dir -Recurse -File | ForEach-Object Name) -join ', '))" }
    $cat = Join-Path $inf.DirectoryName 'Scream.cat'
    $devcon = Get-ChildItem $dir -Recurse -Filter 'devcon-x64.exe' | Select-Object -First 1
    if (-not $devcon) { throw 'the Scream package has no devcon-x64.exe' }

    # Re-sign the catalogue with a certificate this machine trusts, so the install needs no prompt.
    $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=MiniDJ CI Scream catalogue' -CertStoreLocation Cert:\LocalMachine\My
    $cer = Join-Path $WorkDir 'ScreamCatalogue.cer'
    Export-Certificate -Cert $cert -FilePath $cer | Out-Null
    Import-Certificate -FilePath $cer -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
    Import-Certificate -FilePath $cer -CertStoreLocation Cert:\LocalMachine\TrustedPublisher | Out-Null
    $signtool = Find-Signtool
    if ($signtool) {
        $s = Invoke-Limited -FilePath $signtool -Arguments @('sign', '/v', '/fd', 'SHA256', '/sm', '/s', 'My', '/sha1', $cert.Thumbprint, $cat) -TimeoutSeconds 60
        if ($s.ExitCode -ne 0) { throw "signtool could not sign $cat" }
    } else {
        Write-Warning 'signtool not found; signing the catalogue with Set-AuthenticodeSignature'
        Set-AuthenticodeSignature -FilePath $cat -Certificate $cert -HashAlgorithm SHA256 | Format-List | Out-String | Write-Host
    }
    Write-Host "catalogue signature: $((Get-AuthenticodeSignature -FilePath $cat).Status)"

    $r = Invoke-Limited -FilePath $devcon.FullName -Arguments @('install', $inf.FullName, '*Scream') -TimeoutSeconds 120
    Show-MediaDevices
    if (-not (Wait-PlaybackDevice $SecondDevice 30)) {
        Restart-AudioServices
        if (-not (Wait-PlaybackDevice $SecondDevice 30)) {
            throw "$SecondDevice could not be installed: devcon exit $($r.ExitCode) (timed out: $($r.TimedOut)), and no active playback device named $SecondDevice appeared"
        }
    }
    $script:Result.secondDevice = 'scream-devcon'
}

# --- Stage 4 ------------------------------------------------------------------------------------

function Set-DefaultDevices {
    Write-Stage "Make $SecondDevice the default playback device"
    $r = Invoke-Helper @('audio', 'default-set', '--match', $SecondDevice)
    if ($r.ExitCode -ne 0) { throw "audio default-set --match $SecondDevice failed (exit $($r.ExitCode))" }
}

# --- Stage 5 ------------------------------------------------------------------------------------

function Enable-Cable {
    Write-Stage 'Switch the cable on'
    $r = Invoke-Helper @('audio', 'cable', 'on')
    if ($r.ExitCode -ne 0) { throw "audio cable on failed (exit $($r.ExitCode))" }
    $deadline = (Get-Date).AddSeconds(15)
    do {
        $s = Invoke-Helper @('audio', 'cable', 'status')
        if ($s.Json -and $s.Json.render.state -eq 'active' -and $s.Json.capture.state -eq 'active') { break }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    if (-not ($s.Json -and $s.Json.render.state -eq 'active' -and $s.Json.capture.state -eq 'active')) {
        throw 'the cable did not report both sides active after audio cable on'
    }
    # Windows may make a newly enabled device the default; the proofs need Scream as the default.
    $default = (Invoke-Helper @('audio', 'devices')).Json.render | Where-Object { $_.default } | Select-Object -First 1
    if (-not $default -or $default.name -notlike "*$SecondDevice*") {
        Write-Warning "switching the cable on changed the default to $(if ($default) { $default.name } else { 'nothing' }); setting $SecondDevice again"
        Set-DefaultDevices
    }
}

function Show-Devices {
    Write-Stage 'Sound devices'
    $r = Invoke-Helper @('audio', 'devices')
    if ($r.Json) {
        foreach ($flow in 'render', 'capture') {
            foreach ($d in $r.Json.$flow) {
                Write-Host ("{0,-8} {1,-10} {2,-8} {3}" -f $flow, $d.state, $(if ($d.default) { 'default' } else { '' }), $d.name)
            }
        }
    }
}

function Save-Result([string] $ErrorText) {
    $script:Result.error = $ErrorText
    $script:Result | ConvertTo-Json -Depth 4 | Set-Content -Path $ResultFile -Encoding utf8
}

# --- Main ---------------------------------------------------------------------------------------

$failure = $null
try {
    Start-AudioService
    Grant-MicrophoneAccess
    if ($SkipCable) { Approve-CablePackage } else { Install-Cable }
    Install-SecondDevice
    Set-DefaultDevices
    if (-not $SkipCable) {
        Enable-Cable
        Test-CableRecording
    }
} catch {
    $failure = "$_"
    Write-Host "::error::setup-audio: $failure"
    Write-Host $_.ScriptStackTrace
}
try { Show-Devices } catch { Write-Warning "could not list the devices: $_" }
Save-Result $failure
Write-Host ''
Write-Host "cable installed by: $($script:Result.cableInstall); second device: $($script:Result.secondDevice)"
Stop-Transcript | Out-Null
if ($failure) { exit 1 }
exit 0
