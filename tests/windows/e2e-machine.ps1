<#
.SYNOPSIS
The machine side of the e2e job: records the state before MiniDJ Setup, runs Setup and its uninstaller
silently, prints what they left, and checks what the silent uninstall must leave.

.DESCRIPTION
Called once per step of the job with -Action:
  Record            checks the leg's starting point (fresh: no cable; preinstalled and declined: the
                    cable on) and saves the default playback and recording devices to -DefaultsFile
  Install           runs -Setup with /S, waits for it (time limit -TimeoutSeconds), and prints the state
  Show              prints the state, under -Label; with -NoAppRunning it also checks that no MiniDJ
                    is running (and ends any that is)
  Uninstall         runs the uninstaller's silent command (QuietUninstallString), waits for it and its
                    temporary copy to end and for the app to be gone, and prints the state
  CheckUninstalled  checks the state the silent uninstall must leave for the leg

Every state it checks is printed first. It uses -Helper, the helper built in the job, never the
installed one. It appends to windows-e2e-machine.log (a transcript) and windows-e2e-machine.json (one
entry per action, with the state and any failures). It exits 1 when a check fails.

It runs installers and drivers' tools that change the whole machine: like setup-audio.ps1 it refuses
to run outside a throwaway GitHub Actions runner unless -ThisMachineIsThrowaway is given.
#>
param(
    [Parameter(Mandatory = $true)] [ValidateSet('Record', 'Install', 'Show', 'Uninstall', 'CheckUninstalled')] [string] $Action,
    [Parameter(Mandatory = $true)] [ValidateSet('fresh', 'preinstalled', 'declined')] [string] $Leg,
    [Parameter(Mandatory = $true)] [string] $Helper,
    [string] $Setup,
    [string] $DefaultsFile = 'e2e-defaults.json',
    [string] $Label = $Action,
    [int] $TimeoutSeconds = 300,
    [switch] $NoAppRunning,
    [switch] $ThisMachineIsThrowaway
)

# This must stay the first thing the script does: nothing may change before it.
if ($env:GITHUB_ACTIONS -ne 'true' -and -not $ThisMachineIsThrowaway) {
    Write-Host 'e2e-machine: refusing to run. This script installs and uninstalls MiniDJ and its audio driver'
    Write-Host 'machine-wide. It is for a throwaway GitHub Actions runner. To run it on another machine you are'
    Write-Host 'prepared to discard, pass -ThisMachineIsThrowaway.'
    exit 2
}

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

$Cable = 'VB-Audio Virtual Cable'
$InstallDir = Join-Path $env:LOCALAPPDATA 'Programs\MiniDJ'
$AppExe = Join-Path $InstallDir 'MiniDJ.exe'
$CableDir = Join-Path $InstallDir 'resources\vbcable'
$RecordKey = 'HKCU:\Software\MiniDJ'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
$Shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Restore normal sound (MiniDJ).lnk'
$Managed = $Leg -ne 'declined'
$LogFile = 'windows-e2e-machine.log'
$ResultFile = 'windows-e2e-machine.json'

$Helper = (Resolve-Path -LiteralPath $Helper).Path
Start-Transcript -Path $LogFile -Append | Out-Null
$script:Failures = @()
$script:Notes = [ordered]@{}

function Fail([string] $Text) {
    Write-Host "::error::e2e-machine ${Action} (${Leg}): $Text"
    $script:Failures += $Text
}

function Check([bool] $Ok, [string] $Text) {
    if ($Ok) { Write-Host "  ok: $Text" } else { Fail $Text }
}

# Runs the helper with a time limit; returns its exit code and the last JSON line it printed.
function Invoke-Helper([string[]] $Arguments, [int] $Seconds = 30) {
    $info = [System.Diagnostics.ProcessStartInfo]::new($Helper)
    foreach ($a in $Arguments) { $info.ArgumentList.Add($a) }
    $info.UseShellExecute = $false
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.CreateNoWindow = $true
    $p = [System.Diagnostics.Process]::Start($info)
    $out = $p.StandardOutput.ReadToEndAsync()
    if (-not $p.WaitForExit($Seconds * 1000)) {
        & taskkill /F /T /PID $p.Id | Out-Null
        Write-Host "> helper $($Arguments -join ' '): timed out after $Seconds s"
        return [pscustomobject]@{ ExitCode = $null; Json = $null }
    }
    $stdout = if ($out.Wait(5000)) { $out.Result } else { '' }
    $lines = @($stdout -split "`r?`n" | Where-Object { $_.Trim() })
    $json = $null
    if ($lines.Count -gt 0) { try { $json = $lines[-1] | ConvertFrom-Json } catch { $json = $null } }
    $shown = if ($lines.Count -gt 0) { $lines[-1] } else { '(no output)' }
    if ($shown.Length -gt 600) { $shown = $shown.Substring(0, 600) + '...' }
    Write-Host "> helper $($Arguments -join ' '): exit $($p.ExitCode): $shown"
    return [pscustomobject]@{ ExitCode = $p.ExitCode; Json = $json }
}

function Get-RegValue([string] $Key, [string] $Name) {
    $item = Get-ItemProperty -LiteralPath $Key -Name $Name -ErrorAction SilentlyContinue
    if ($null -eq $item) { return $null }
    return $item.$Name
}

function Get-Defaults {
    $r = Invoke-Helper @('audio', 'devices')
    if ($r.ExitCode -ne 0 -or $null -eq $r.Json) { throw "audio devices failed (exit $($r.ExitCode))" }
    foreach ($flow in 'render', 'capture') {
        foreach ($d in @($r.Json.$flow)) {
            Write-Host ("  {0,-8} {1,-10} {2,-8} {3}  {4}" -f $flow, $d.state, $(if ($d.default) { 'default' } else { '' }), $d.name, $d.id)
        }
    }
    $render = @($r.Json.render | Where-Object { $_.default }) | Select-Object -First 1
    $capture = @($r.Json.capture | Where-Object { $_.default }) | Select-Object -First 1
    return [ordered]@{
        render = $(if ($render) { $render.id } else { $null }); renderName = $(if ($render) { $render.name } else { $null })
        capture = $(if ($capture) { $capture.id } else { $null }); captureName = $(if ($capture) { $capture.name } else { $null })
    }
}

# Everything the checks look at, printed.
function Get-State {
    Write-Host ''
    Write-Host "==== State: $Label ($Leg)"
    $c = Invoke-Helper @('audio', 'cable', 'status')
    $cable = [ordered]@{
        exit = $c.ExitCode
        present = [bool]($c.Json -and $c.Json.present)
        render = $(if ($c.Json -and $c.Json.render) { $c.Json.render.state } else { $null })
        capture = $(if ($c.Json -and $c.Json.capture) { $c.Json.capture.state } else { $null })
        extra = @($(if ($c.Json -and $c.Json.extra) { $c.Json.extra | ForEach-Object { "$($_.name): $($_.state)" } }))
        extraStates = @($(if ($c.Json -and $c.Json.extra) { $c.Json.extra | ForEach-Object { $_.state } }))
    }
    Write-Host "cable: present $($cable.present), render $($cable.render), capture $($cable.capture), extra $($cable.extra -join '; ')"
    Write-Host 'devices:'
    $defaults = Get-Defaults
    $record = [ordered]@{
        keyExists = Test-Path -LiteralPath $RecordKey
        CableInstalledByMiniDJ = Get-RegValue $RecordKey 'CableInstalledByMiniDJ'
        ManageCable = Get-RegValue $RecordKey 'ManageCable'
    }
    Write-Host "record ${RecordKey}: exists $($record.keyExists), CableInstalledByMiniDJ $($record.CableInstalledByMiniDJ), ManageCable $($record.ManageCable)"
    $run = Get-RegValue $RunKey 'MiniDJGuard'
    Write-Host "Run value MiniDJGuard: $(if ($null -ne $run) { $run } else { '(absent)' })"
    $files = [ordered]@{
        installDir = Test-Path -LiteralPath $InstallDir
        appExe = Test-Path -LiteralPath $AppExe
        managedMarker = Test-Path -LiteralPath (Join-Path $CableDir 'managed-by-minidj')
        installedMarker = Test-Path -LiteralPath (Join-Path $CableDir 'installed-by-minidj')
        leaveAloneMarker = Test-Path -LiteralPath (Join-Path $CableDir 'leave-alone')
        shortcut = Test-Path -LiteralPath $Shortcut
    }
    Write-Host "files: $(($files.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ')"
    Write-Host "shortcut path: $Shortcut"
    if ($files.installDir -and (Test-Path -LiteralPath $CableDir)) {
        Write-Host "in ${CableDir}: $((Get-ChildItem -LiteralPath $CableDir -Force | ForEach-Object Name) -join ', ')"
    }
    $uninstall = @(Get-ChildItem -LiteralPath $UninstallKey -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath } |
        Where-Object { $_.DisplayName -like 'MiniDJ*' } | ForEach-Object { [ordered]@{ key = $_.PSChildName; name = $_.DisplayName; version = $_.DisplayVersion; quiet = $_.QuietUninstallString } })
    foreach ($u in $uninstall) { Write-Host "uninstall entry $($u.key): $($u.name) $($u.version); quiet: $($u.quiet)" }
    if ($uninstall.Count -eq 0) { Write-Host 'uninstall entry: none' }
    $procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -in @('MiniDJ', 'minidj-helper', 'Un_A', 'Au_') -or $_.ProcessName -like 'MiniDJ-Setup*' } |
        ForEach-Object { "$($_.ProcessName) [$($_.Id)] $($_.Path)" })
    Write-Host "processes: $(if ($procs) { $procs -join '; ' } else { 'none' })"
    return [ordered]@{ cable = $cable; defaults = $defaults; record = $record; run = $run; files = $files; uninstall = $uninstall; processes = $procs }
}

function Save-Entry($State) {
    $all = @()
    if (Test-Path -LiteralPath $ResultFile) { try { $all = @(Get-Content -LiteralPath $ResultFile -Raw | ConvertFrom-Json) } catch { $all = @() } }
    $all += [ordered]@{ action = $Action; label = $Label; leg = $Leg; at = (Get-Date).ToString('o'); state = $State; notes = $script:Notes; failures = $script:Failures }
    ConvertTo-Json -InputObject $all -Depth 8 | Set-Content -LiteralPath $ResultFile -Encoding utf8
}

# The default the uninstall must leave: the one from before Setup. A cable endpoint that was the default
# then (on the build machine the cable is the only recording device) cannot be one while the cable is
# switched off: a disabled device is never a default, so none is expected.
function Get-ExpectedDefault($Before, [string] $Flow, [bool] $CableOff) {
    $name = $Before."${Flow}Name"
    if ($CableOff -and $name -and $name.Contains($Cable)) { return $null }
    return $Before.$Flow
}

# Waits up to $Seconds for $Done to be true, printing what is still running every 10 s.
function Wait-Until([scriptblock] $Done, [int] $Seconds, [string] $What) {
    $t0 = Get-Date
    $next = 10
    while (-not (& $Done)) {
        $elapsed = ((Get-Date) - $t0).TotalSeconds
        if ($elapsed -ge $Seconds) { return $false }
        if ($elapsed -ge $next) {
            $left = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -in @('Un_A', 'Au_', 'MiniDJ', 'VBCABLE_Setup_x64') -or $_.ProcessName -like 'MiniDJ-Setup*' -or $_.ProcessName -like 'Uninstall*' } | ForEach-Object { "$($_.ProcessName) [$($_.Id)]" })
            Write-Host "  still waiting for ${What} after $([int]$elapsed) s; running: $(if ($left) { $left -join ', ' } else { 'none of the installer processes' })"
            $next += 10
        }
        Start-Sleep -Milliseconds 500
    }
    Write-Host "  ${What}: after $([math]::Round(((Get-Date) - $t0).TotalSeconds, 1)) s"
    return $true
}

# Runs a program and waits for it within the time limit; returns its exit code ($null on timeout).
function Invoke-Waited([string] $File, [string[]] $Arguments) {
    Write-Host "> $File $($Arguments -join ' ')"
    $t0 = Get-Date
    $p = if ($Arguments.Count -gt 0) { Start-Process -FilePath $File -ArgumentList $Arguments -PassThru } else { Start-Process -FilePath $File -PassThru }
    # Without a handle taken now, a process started this way may report no exit code.
    $null = $p.Handle
    if (-not $p.WaitForExit($TimeoutSeconds * 1000)) {
        Fail "$File did not end within $TimeoutSeconds s"
        & taskkill /F /T /PID $p.Id | Out-Host
        return $null
    }
    $p.WaitForExit()
    Write-Host "  exit $($p.ExitCode) after $([math]::Round(((Get-Date) - $t0).TotalSeconds, 1)) s"
    return $p.ExitCode
}

$state = $null
try {
    switch ($Action) {
        'Record' {
            $state = Get-State
            if ($Leg -eq 'fresh') {
                Check (-not $state.cable.present) 'fresh leg: no cable before Setup'
            } else {
                Check $state.cable.present "${Leg} leg: the cable is there before Setup"
                $extraOn = @($state.cable.extraStates | Where-Object { $_ -ne 'active' }).Count -eq 0
                Check ($state.cable.render -eq 'active' -and $state.cable.capture -eq 'active' -and $extraOn) "${Leg} leg: the cable is switched on before Setup (render $($state.cable.render), capture $($state.cable.capture), also $($state.cable.extra -join '; '))"
            }
            $expectManage = if ($Leg -eq 'preinstalled') { 1 } else { $null }
            Check ($null -eq $state.record.CableInstalledByMiniDJ -and $state.record.ManageCable -eq $expectManage) "record before Setup: CableInstalledByMiniDJ $($state.record.CableInstalledByMiniDJ) (expected none), ManageCable $($state.record.ManageCable) (expected $(if ($null -ne $expectManage) { $expectManage } else { 'none' }))"
            Check (-not $state.files.installDir) "MiniDJ is not installed before Setup"
            $state.defaults | ConvertTo-Json | Set-Content -LiteralPath $DefaultsFile -Encoding utf8
            Write-Host "saved the defaults to ${DefaultsFile}: playback $($state.defaults.renderName), recording $($state.defaults.captureName)"
        }
        'Install' {
            if (-not $Setup) { throw '-Setup is required for Install' }
            $Setup = (Resolve-Path -LiteralPath $Setup).Path
            $code = Invoke-Waited $Setup @('/S')
            $script:Notes.setupExit = $code
            Check ($code -eq 0) "Setup /S exit code $code"
            $null = Wait-Until { Test-Path -LiteralPath $AppExe } 30 'the installed MiniDJ.exe'
            $state = Get-State
            Check $state.files.appExe "MiniDJ.exe is at $AppExe"
            # A silent install must not start the app.
            Check (-not ($state.processes | Where-Object { $_ -like 'MiniDJ *' })) 'Setup /S left no MiniDJ running'
        }
        'Show' {
            $state = Get-State
            if ($NoAppRunning) {
                $left = @(Get-Process -Name 'MiniDJ' -ErrorAction SilentlyContinue)
                Check ($left.Count -eq 0) "no MiniDJ is left running ($($left.Count) found)"
                if ($left.Count -gt 0) { & taskkill /F /T /IM MiniDJ.exe | Out-Host }
            }
        }
        'Uninstall' {
            $entry = @(Get-ChildItem -LiteralPath $UninstallKey -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath } | Where-Object { $_.DisplayName -like 'MiniDJ*' }) | Select-Object -First 1
            if (-not $entry -or -not $entry.QuietUninstallString) { throw 'no uninstall entry with a QuietUninstallString for MiniDJ' }
            Write-Host "QuietUninstallString: $($entry.QuietUninstallString)"
            if ($entry.QuietUninstallString -notmatch '^\s*"([^"]+)"\s*(.*)$') { throw "cannot read $($entry.QuietUninstallString)" }
            $file = $Matches[1]
            $uninstallArgs = @($Matches[2] -split '\s+' | Where-Object { $_ })
            $code = Invoke-Waited $file $uninstallArgs
            $script:Notes.uninstallExit = $code
            # The NSIS uninstaller copies itself to the temporary folder and runs from there.
            $gone = Wait-Until { -not (Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -in @('Un_A', 'Au_') -or $_.ProcessName -like 'Uninstall*' }) -and -not (Test-Path -LiteralPath $AppExe) } $TimeoutSeconds 'the uninstaller to finish and MiniDJ.exe to be gone'
            Check $gone "the uninstall ended and removed MiniDJ.exe within $TimeoutSeconds s"
            $state = Get-State
        }
        'CheckUninstalled' {
            $state = Get-State
            $before = Get-Content -LiteralPath $DefaultsFile -Raw | ConvertFrom-Json
            Write-Host "defaults before Setup: playback $($before.renderName), recording $($before.captureName)"
            Check $state.cable.present 'the cable is still installed (a silent uninstall never removes the driver)'
            $want = if ($Managed) { 'disabled' } else { 'active' }
            # Every endpoint with the cable's name, not only the two sides.
            $extraOff = @($state.cable.extraStates | Where-Object { $_ -ne $want }).Count -eq 0
            Check ($state.cable.render -eq $want -and $state.cable.capture -eq $want -and $extraOff) "the cable is $want (render $($state.cable.render), capture $($state.cable.capture), also $($state.cable.extra -join '; '))"
            Check ($null -eq $state.run) "the Run value MiniDJGuard is gone ($(if ($null -ne $state.run) { $state.run } else { 'absent' }))"
            Check (-not $state.files.shortcut) 'the shortcut is gone'
            Check (-not $state.files.appExe) 'MiniDJ.exe is gone'
            # A silent uninstall keeps the record.
            $wantInstalledBy = if ($Leg -eq 'fresh') { 1 } else { $null }
            $wantManage = if ($Managed) { 1 } else { $null }
            Check ($state.record.CableInstalledByMiniDJ -eq $wantInstalledBy -and $state.record.ManageCable -eq $wantManage) "the record is kept: CableInstalledByMiniDJ $($state.record.CableInstalledByMiniDJ) (expected $(if ($null -ne $wantInstalledBy) { $wantInstalledBy } else { 'none' })), ManageCable $($state.record.ManageCable) (expected $(if ($null -ne $wantManage) { $wantManage } else { 'none' }))"
            foreach ($flow in 'render', 'capture') {
                $expected = Get-ExpectedDefault $before $flow $Managed
                $nameNow = $state.defaults."${flow}Name"
                Check ($state.defaults.$flow -eq $expected) "default $flow device: $(if ($nameNow) { $nameNow } else { 'none' }) ($($state.defaults.$flow)); expected $(if ($expected) { $expected } else { 'none' })"
            }
        }
    }
} catch {
    Fail "$_"
    Write-Host $_.ScriptStackTrace
}
try { Save-Entry $state } catch { Write-Warning "could not write ${ResultFile}: $_" }
Stop-Transcript | Out-Null
if ($script:Failures.Count -gt 0) { exit 1 }
exit 0
