<#
.SYNOPSIS
The machine side of the e2e job: records the state before MiniDJ Setup, runs Setup and its uninstaller
silently, prints what they left, and checks what the silent uninstall must leave.

.DESCRIPTION
Called once per step of the job with -Action:
  Record            checks the leg's starting point (fresh: no cable; preinstalled and declined: the
                    cable on) and saves the default playback and recording devices to -DefaultsFile
  Install           runs -Setup with /S, waits for it (time limit -TimeoutSeconds), and prints the state;
                    with -Upgrade (Setup run over the installed app) it first puts a file of its own in
                    the install folder and then requires it gone: the old version was uninstalled first.
                    With -Upgrade it also writes MiniDJ's sign-in entry first (Set-SignInEntry),
                    requires the upgrade to have kept it, and then removes it.
                    With -StallCableOffMs <ms> (an upgrade in a managed leg), every "audio cable off" of
                    that Setup run first stalls for <ms> (the helper's test hook): Setup must still end
                    with exit code 0, in less than <ms> and in less than 10 s per stalled switch-off
                    plus 30 s; exactly four must have stalled (Setup's own check, the old uninstaller's
                    check and its step 1, the new install's step d), each ended at its time limit, and
                    none may be left running.
                    It prints "MINIDJ-E2E-STARTED <ms since 1970> <file>" as it starts Setup (Uninstall
                    does the same for the uninstaller), for the spec that times the music coming back
                    while MiniDJ runs
  CheckDefaults     the managed legs, right after Setup: switches the cable on and requires the default
                    playback device (and in preinstalled the recording one) to be the one from before
                    Setup, then switches it off. It also shows that this check can fail here: a cable
                    made the default, switched off and on again, must come back as the default.
  CableOn           switches the cable on and requires every endpoint active, so that what a later step
                    sees switched off is that step's doing
  Show              prints the state, under -Label; with -NoAppRunning it also checks that no MiniDJ
                    is running (and ends any that is)
  Uninstall         writes MiniDJ's sign-in entry (Set-SignInEntry) for the uninstaller to remove,
                    runs the uninstaller's silent command (QuietUninstallString), holds the temporary
                    copy that does the work (NSIS's launcher starts it and exits at once), requires
                    exit code 0 of both, waits for the app to be gone, and prints the state
  CheckUninstalled  checks the state the silent uninstall must leave for the leg, MiniDJ's sign-in
                    entry and its Task Manager switch gone among it
  CheckResults      checks a Playwright JSON result file (-Results): exactly the tests in -Passed (titles
                    separated by '|') passed, exactly -Skipped others were skipped, and none failed

Every state it checks is printed first. It uses -Helper, the helper built in the job, never the
installed one. It appends to windows-e2e-machine.log (a transcript) and windows-e2e-machine.json (one
entry per action, with the state and any failures). It exits 1 when a check fails.

It runs installers and drivers' tools that change the whole machine: like setup-audio.ps1 it refuses
to run outside a throwaway GitHub Actions runner unless -ThisMachineIsThrowaway is given.
#>
param(
    [Parameter(Mandatory = $true)] [ValidateSet('Record', 'Install', 'CheckDefaults', 'CableOn', 'Show', 'Uninstall', 'CheckUninstalled', 'CheckResults')] [string] $Action,
    [Parameter(Mandatory = $true)] [ValidateSet('fresh', 'preinstalled', 'declined')] [string] $Leg,
    [Parameter(Mandatory = $true)] [string] $Helper,
    [string] $Setup,
    [string] $DefaultsFile = 'e2e-defaults.json',
    [string] $Label = $Action,
    [int] $TimeoutSeconds = 300,
    [switch] $NoAppRunning,
    [switch] $Upgrade,
    # Install only: how long every "audio cable off" of that Setup run stalls first (0: no stall).
    [int] $StallCableOffMs = 0,
    [string] $Results,
    # Test titles separated by '|' (pwsh -File passes every argument as one string).
    [string] $Passed = '',
    [int] $Skipped = 0,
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
# Task Manager's switch for each Run value (Startup apps): 02 first is on, 03 off.
$ApprovedKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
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

# MiniDJ's sign-in entry, as Start with Windows leaves it: the Run value MiniDJ (the installed MiniDJ.exe, in quotes)
# and its switch in Task Manager (StartupApproved\Run, on). The upgrade and the uninstall write it themselves just
# before Setup or the uninstaller runs: a MiniDJ started with Start with Windows off removes the entry, as it should,
# so no earlier step can leave one for them to keep or remove. The app's own writing is the spec's test.
$SignInRun = "`"$AppExe`""
$SignInApproved = [byte[]](2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
$SignInApprovedHex = ($SignInApproved | ForEach-Object { '{0:x2}' -f $_ }) -join ' '

# The entry as it is now: the Run value's text and the switch's bytes in hex, each $null when it is not there.
function Get-SignInEntry {
    $bytes = Get-RegValue $ApprovedKey 'MiniDJ'
    return [ordered]@{
        run = Get-RegValue $RunKey 'MiniDJ'
        approved = $(if ($null -ne $bytes) { (@($bytes) | ForEach-Object { '{0:x2}' -f $_ }) -join ' ' } else { $null })
    }
}

function Format-SignInEntry($Entry) {
    "Run value MiniDJ $(if ($null -ne $Entry.run) { $Entry.run } else { '(absent)' }); its switch in Task Manager (StartupApproved\Run) $(if ($null -ne $Entry.approved) { $Entry.approved } else { '(absent)' })"
}

function Set-SignInEntry {
    foreach ($key in $RunKey, $ApprovedKey) {
        # New-Item -Force over a key that is there would empty it: only a missing key is made.
        if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
    }
    Set-ItemProperty -Path $RunKey -Name 'MiniDJ' -Value $SignInRun -Type String
    Set-ItemProperty -Path $ApprovedKey -Name 'MiniDJ' -Value $SignInApproved -Type Binary
    Write-Host "wrote MiniDJ's sign-in entry: $(Format-SignInEntry (Get-SignInEntry))"
}

function Remove-SignInEntry {
    foreach ($key in $RunKey, $ApprovedKey) { Remove-ItemProperty -LiteralPath $key -Name 'MiniDJ' -ErrorAction SilentlyContinue }
    Write-Host "removed MiniDJ's sign-in entry: $(Format-SignInEntry (Get-SignInEntry))"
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
    $signIn = Get-SignInEntry
    Write-Host "MiniDJ's sign-in entry: $(Format-SignInEntry $signIn)"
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
    return [ordered]@{ cable = $cable; defaults = $defaults; record = $record; run = $run; signIn = $signIn; files = $files; uninstall = $uninstall; processes = $procs }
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

# The moment a program of the install is started, for the spec that times the music coming back from it
# (milliseconds since 1970, as JavaScript's Date.now()).
function Write-Started([string] $File) {
    Write-Host "MINIDJ-E2E-STARTED $([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) $File"
}

# Runs a program and waits for it within the time limit; returns its exit code ($null on timeout).
function Invoke-Waited([string] $File, [string[]] $Arguments) {
    Write-Host "> $File $($Arguments -join ' ')"
    Write-Started $File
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

# Switches the cable with this script's helper and waits up to 15 s for every endpoint with the cable's
# name to agree; a check, printed either way.
function Set-Cable([bool] $On) {
    $op = if ($On) { 'on' } else { 'off' }
    $want = if ($On) { 'active' } else { 'disabled' }
    $r = Invoke-Helper @('audio', 'cable', $op)
    $deadline = (Get-Date).AddSeconds(15)
    do {
        $c = Invoke-Helper @('audio', 'cable', 'status')
        $states = @()
        if ($c.Json) { $states = @($c.Json.render.state, $c.Json.capture.state) + @($c.Json.extra | ForEach-Object { $_.state }) }
        $ok = $r.ExitCode -eq 0 -and $states.Count -ge 2 -and @($states | Where-Object { $_ -ne $want }).Count -eq 0
        if ($ok) { break }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    Check $ok "audio cable ${op}: every endpoint $want (exit $($r.ExitCode); states $($states -join ', '))"
    return $ok
}

# Every spec in a Playwright JSON report, however deep its suites go.
function Get-Specs($Suite) {
    foreach ($s in @($Suite.specs)) { if ($s) { $s } }
    foreach ($c in @($Suite.suites)) { if ($c) { Get-Specs $c } }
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
            # An upgrade uninstalls the old version first, which removes the install folder: a file of
            # this script's own there must be gone afterwards (a Setup that only wrote over the files
            # would leave it).
            $probe = Join-Path $InstallDir 'e2e-upgrade-probe'
            if ($Upgrade) {
                Check (Test-Path -LiteralPath $AppExe) "before the upgrade, MiniDJ.exe is installed at $AppExe"
                New-Item -ItemType File -Path $probe -Force | Out-Null
                Check (Test-Path -LiteralPath $probe) "before the upgrade: put $probe beside MiniDJ.exe"
                # MiniDJ's sign-in entry, for the upgrade to keep.
                Set-SignInEntry
            }
            # With -StallCableOffMs, every "audio cable off" of this Setup run waits that long first, as a
            # helper stuck in Windows' sound service would: the helper's test hook, which counts only with
            # MINIDJ_TEST=1. Setup, and the old version's uninstaller that it runs, pass their environment
            # on to the helper, so the hook's variables are set for this run only and removed after it.
            $stallLog = $null
            if ($StallCableOffMs -gt 0) {
                $stallLog = Join-Path $env:TEMP "minidj-e2e-stall-$([guid]::NewGuid().ToString('N')).log"
                $env:MINIDJ_TEST = '1'
                $env:MINIDJ_TEST_STALL_CABLE_OFF_MS = "$StallCableOffMs"
                $env:MINIDJ_TEST_STALL_LOG = $stallLog
                Write-Host "every audio cable off of this Setup run stalls for $StallCableOffMs ms first; stall log: $stallLog"
            }
            $t0 = Get-Date
            try {
                $code = Invoke-Waited $Setup @('/S')
            } finally {
                if ($StallCableOffMs -gt 0) {
                    Remove-Item -Path 'Env:MINIDJ_TEST', 'Env:MINIDJ_TEST_STALL_CABLE_OFF_MS', 'Env:MINIDJ_TEST_STALL_LOG' -ErrorAction SilentlyContinue
                }
            }
            $tookMs = [int](((Get-Date) - $t0).TotalMilliseconds)
            $script:Notes.setupExit = $code
            Check ($code -eq 0) "Setup /S exit code $code"
            if ($StallCableOffMs -gt 0) {
                # Each switch-off has a time limit of its own, far shorter than the stall. So Setup ends
                # well inside one stall, and every stalled helper was ended at its limit: its "start" line
                # is in the log, no "end" line is, and none is still running (to switch the cable off in
                # the middle of a later step).
                $lines = @(if (Test-Path -LiteralPath $stallLog) { Get-Content -LiteralPath $stallLog | Where-Object { $_.Trim() } })
                $script:Notes.stalledSetupMs = $tookMs
                $script:Notes.stallLog = $lines
                Write-Host "Setup with every cable switch-off stalled for $StallCableOffMs ms took $tookMs ms"
                Write-Host "stall log ${stallLog}: $(if ($lines) { $lines -join '; ' } else { '(empty)' })"
                Check ($tookMs -lt $StallCableOffMs) "Setup took $tookMs ms, less than one stall ($StallCableOffMs ms)"
                $starts = @($lines | Where-Object { $_ -match '^start ' })
                $ends = @($lines | Where-Object { $_ -match '^end ' })
                # An upgrade in a managed leg switches the cable off four times: Setup's own check, the
                # old uninstaller's check and its step 1, and the new install's step d.
                Check ($starts.Count -eq 4) "the helper stalled in exactly four switch-offs ($($starts.Count) start lines)"
                # Each stalled switch-off is ended at its 10 s limit; the rest of the upgrade took 8 to 13 s in run #43.
                Check ($tookMs -lt ($starts.Count * 10000 + 30000)) "Setup took $tookMs ms, less than 10 s per stalled switch-off plus 30 s ($($starts.Count * 10000 + 30000) ms)"
                Check ($ends.Count -eq 0) "no stalled switch-off waited out its stall ($($ends.Count) end lines)"
                $lingering = @(Get-CimInstance Win32_Process -Filter "Name = 'minidj-helper.exe'" | Where-Object { $_.CommandLine -like '*audio cable off*' })
                Check ($lingering.Count -eq 0) "no stalled switch-off is still running ($(if ($lingering) { ($lingering | ForEach-Object { "[$($_.ProcessId)] $($_.CommandLine)" }) -join '; ' } else { 'none' }))"
                foreach ($p in $lingering) { & taskkill /F /PID $p.ProcessId | Out-Host }
            }
            $null = Wait-Until { Test-Path -LiteralPath $AppExe } 30 'the installed MiniDJ.exe'
            $state = Get-State
            Check $state.files.appExe "MiniDJ.exe is at $AppExe"
            # A silent install must not start the app.
            Check (-not ($state.processes | Where-Object { $_ -like 'MiniDJ *' })) 'Setup /S left no MiniDJ running'
            if ($Upgrade) {
                $left = Test-Path -LiteralPath $probe
                Write-Host "after the upgrade, ${probe}: $(if ($left) { 'still there' } else { 'gone' })"
                Check (-not $left) 'the upgrade removed the old version first (the probe file is gone)'
                # The old uninstaller leaves MiniDJ's own sign-in entry in an upgrade: the new MiniDJ writes it again at its
                # first start, from the kept settings. The entry was this script's, so it goes once checked.
                $kept = $state.signIn.run -eq $SignInRun -and $state.signIn.approved -eq $SignInApprovedHex
                Check $kept "an upgrade keeps MiniDJ's sign-in entry ($(Format-SignInEntry $state.signIn))"
                Remove-SignInEntry
            }
        }
        'CheckDefaults' {
            if (-not $Managed) { throw 'CheckDefaults is for the managed legs only' }
            # With the cable switched off, Scream is the only playback device left and there is no
            # recording device, so the defaults say nothing then. They are compared with the cable on.
            $before = Get-Content -LiteralPath $DefaultsFile -Raw | ConvertFrom-Json
            Write-Host "defaults before Setup: playback $($before.renderName) ($($before.render)), recording $(if ($before.captureName) { "$($before.captureName) ($($before.capture))" } else { 'none' })"
            Write-Host ''
            Write-Host '-- with the cable switched on, the defaults must be the ones from before Setup'
            $null = Set-Cable $true
            $now = Get-Defaults
            Check ($now.render -eq $before.render) "default playback device with the cable on: $($now.renderName) ($($now.render)); expected $($before.renderName) ($($before.render))"
            if ($Leg -eq 'preinstalled') {
                Check ($now.capture -eq $before.capture) "default recording device with the cable on: $($now.captureName) ($($now.capture)); expected $($before.captureName) ($($before.capture))"
            } else {
                Write-Host "default recording device with the cable on: $($now.captureName) (there was no recording device before Setup, so nothing is required)"
            }
            $null = Set-Cable $false
            Write-Host ''
            Write-Host '-- the check above can fail on this machine: a cable made the default comes back as the default'
            $null = Set-Cable $true
            $r = Invoke-Helper @('audio', 'default-set', '--match', 'CABLE Input')
            Check ($r.ExitCode -eq 0) "audio default-set --match 'CABLE Input': exit $($r.ExitCode)"
            $null = Set-Cable $false
            $null = Set-Cable $true
            $back = Get-Defaults
            $script:Notes.cableCameBackAsDefault = [bool]($back.renderName -and $back.renderName.Contains('CABLE Input'))
            Check $script:Notes.cableCameBackAsDefault "after off and on, CABLE Input is the default playback device again (it is: $($back.renderName)). If not, the comparison above cannot tell a cable left as the default from one put back."
            $r = Invoke-Helper @('audio', 'default-set', '--match', 'Scream')
            Check ($r.ExitCode -eq 0) "audio default-set --match Scream: exit $($r.ExitCode)"
            $null = Set-Cable $false
            $state = Get-State
            Check ($state.defaults.render -eq $before.render) "the default playback device is $($before.renderName) again"
        }
        'CableOn' {
            $null = Set-Cable $true
            $state = Get-State
        }
        'CheckResults' {
            $want = @($Passed -split '\|' | Where-Object { $_ })
            $json = Get-Content -LiteralPath $Results -Raw | ConvertFrom-Json
            $specs = @(Get-Specs $json)
            $passedNow = @()
            $skippedNow = @()
            $other = @()
            Write-Host "results in ${Results}:"
            foreach ($s in $specs) {
                $status = (@($s.tests | ForEach-Object { $_.status }) | Select-Object -Unique) -join ','
                Write-Host "  $($status.PadRight(10)) $($s.title)"
                if ($status -eq 'expected') { $passedNow += $s.title }
                elseif ($status -eq 'skipped') { $skippedNow += $s.title }
                else { $other += "$($s.title): $status" }
            }
            Check ($other.Count -eq 0) "no test failed, was flaky or did not run ($(if ($other) { $other -join '; ' } else { 'none' }))"
            $missing = @($want | Where-Object { $_ -notin $passedNow })
            $extra = @($passedNow | Where-Object { $_ -notin $want })
            Check ($missing.Count -eq 0 -and $extra.Count -eq 0) "passed: $($passedNow.Count), expected $($want.Count)$(if ($missing) { "; missing: $($missing -join '; ')" })$(if ($extra) { "; unexpected: $($extra -join '; ')" })"
            Check ($skippedNow.Count -eq $Skipped) "skipped: $($skippedNow.Count), expected $Skipped"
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
            # MiniDJ's sign-in entry, for the uninstaller to remove.
            Set-SignInEntry
            # The NSIS uninstaller is only a launcher: it copies itself to the temporary folder (Un_A.exe;
            # Au_.exe in older versions), starts the copy and exits 0 at once, without waiting for it. The
            # copy does the uninstall, so its exit code is the one that says how it went. It is caught while
            # it runs, and a handle to it is taken at once, so that its exit code can be read once it ends.
            $copyNames = @('Un_A', 'Au_')
            $earlier = @(Get-Process -Name $copyNames -ErrorAction SilentlyContinue | ForEach-Object Id)
            if ($earlier) { Write-Host "  already running before the uninstall, and not counted: $($earlier -join ', ')" }
            Write-Host "> $file $($uninstallArgs -join ' ')"
            Write-Started $file
            $t0 = Get-Date
            $launcher = Start-Process -FilePath $file -ArgumentList $uninstallArgs -PassThru
            $null = $launcher.Handle
            $copy = $null
            $launcherDone = $null
            $copyDone = $null
            $deadline = $t0.AddSeconds($TimeoutSeconds)
            while ((Get-Date) -lt $deadline) {
                $now = Get-Date
                if (-not $copy) {
                    foreach ($p in @(Get-Process -Name $copyNames -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $earlier })) {
                        try {
                            $null = $p.Handle
                            $copy = $p
                            Write-Host "  the uninstaller's copy: $($p.ProcessName) [$($p.Id)] $($p.Path), seen $([math]::Round(($now - $t0).TotalSeconds, 1)) s after the start"
                            break
                        } catch {
                            Write-Host "  could not hold $($p.ProcessName) [$($p.Id)]: $_"
                            $earlier += $p.Id
                        }
                    }
                }
                if (-not $launcherDone -and $launcher.HasExited) {
                    $launcherDone = $now
                    Write-Host "  the launcher exited with $($launcher.ExitCode) after $([math]::Round(($now - $t0).TotalSeconds, 1)) s"
                }
                if ($copy -and -not $copyDone -and $copy.HasExited) { $copyDone = $now }
                if ($launcherDone -and $copyDone) { break }
                # The copy is started before the launcher exits: one not seen 10 s after that is not coming.
                if ($launcherDone -and -not $copy -and ($now - $launcherDone).TotalSeconds -ge 10) { break }
                Start-Sleep -Milliseconds 50
            }
            if (-not $launcherDone) {
                Fail "the uninstaller's launcher did not end within $TimeoutSeconds s"
                & taskkill /F /T /PID $launcher.Id | Out-Host
            } else {
                $script:Notes.uninstallLauncherExit = $launcher.ExitCode
                Check ($launcher.ExitCode -eq 0) "the uninstaller's launcher exit code $($launcher.ExitCode)"
            }
            if (-not $copy) {
                Fail "the uninstaller's temporary copy ($($copyNames -join ' or ')) was never seen running, so how the uninstall ended is not known"
            } elseif (-not $copyDone) {
                Fail "the uninstaller's copy $($copy.ProcessName) [$($copy.Id)] did not end within $TimeoutSeconds s"
                & taskkill /F /T /PID $copy.Id | Out-Host
            } else {
                $copy.WaitForExit()
                $script:Notes.uninstallExit = $copy.ExitCode
                Check ($copy.ExitCode -eq 0) "the uninstaller's copy $($copy.ProcessName) exit code $($copy.ExitCode), after $([math]::Round(($copyDone - $t0).TotalSeconds, 1)) s"
            }
            $gone = Wait-Until { -not (Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -in $copyNames -or $_.ProcessName -like 'Uninstall*' }) -and -not (Test-Path -LiteralPath $AppExe) } $TimeoutSeconds 'the uninstaller to finish and MiniDJ.exe to be gone'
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
            Check ($null -eq $state.signIn.run -and $null -eq $state.signIn.approved) "the uninstaller removed MiniDJ's sign-in entry and its Task Manager switch ($(Format-SignInEntry $state.signIn))"
            Check (-not $state.files.shortcut) 'the shortcut is gone'
            Check (-not $state.files.appExe) 'MiniDJ.exe is gone'
            Check (-not $state.files.installDir) "MiniDJ's install folder is gone ($InstallDir)"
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
