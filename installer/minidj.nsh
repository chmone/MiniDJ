; MiniDJ's additions to electron-builder's one-click, per-user NSIS installer.
;
; customInstall runs at the end of the install, after the app's files are in $INSTDIR. It brings the
; VB-CABLE driver (a VB-Audio product, donationware: www.vb-cable.com) if the PC has none, except during
; an update (Setup started with --updated), which never installs it; it registers the sign-in check, and
; leaves the user's default playback and recording devices as it found them.
; customUnInstall runs at the start of the uninstall, before the files are removed.
; customCheckAppRunning runs, in Setup and in the uninstaller, before anything of a running MiniDJ is
; ended: it gives the music back to the speakers first (see below).
;
; Nothing here fails the install: each helper command's exit code is read, a failure is noted with
; DetailPrint (the installer's log, where the build offers one), and the install carries on. Nor does
; anything here wait for ever on the helper: each call has a time limit, after which the helper is
; ended and the call counts as failed (see MINIDJ_CABLE_OFF_LIMIT_MS and MINIDJ_HELPER_LIMIT_MS).
;
; The helper exits 0 when all is well, 1 on any other failure, 3 when the cable is not installed and
; 5 when access was denied; "error" below means it could not be started at all, and "timeout" that it
; was ended at its time limit.
;
; The record lives in HKCU\Software\MiniDJ, which an upgrade (a silent uninstall, then a fresh install)
; leaves in place:
;   CableInstalledByMiniDJ  DWORD 1 once this installer has installed the cable itself
;   ManageCable             DWORD 1 when MiniDJ may manage the cable, 0 when it must leave it alone
; "Managing" the cable means switching it off and on, the sign-in check, and sending apps into it.
;
; The rule: MiniDJ may use the cable only when this installer said so. No yes on record, or anything
; going wrong, means hands off; the uninstaller, too, touches the cable only when MiniDJ manages it.
; This installer is the only place that installs the cable, puts the
; default devices back and asks for consent. Two empty marker files in $INSTDIR\resources\vbcable tell
; the app, and are made again (or deleted) on every install:
;   managed-by-minidj       the app may manage the cable; only when this install decided "managed"
;   installed-by-minidj     the cable is MiniDJ's own: CableInstalledByMiniDJ is 1
; (A "leave-alone" file from an earlier build of this installer is deleted on every install.)

!include LogicLib.nsh
!include FileFunc.nsh

!define MINIDJ_HELPER "$INSTDIR\resources\bin\minidj-helper.exe"
!define MINIDJ_CABLE_DIR "$INSTDIR\resources\vbcable"
!define MINIDJ_CABLE_SETUP "$INSTDIR\resources\vbcable\VBCABLE_Setup_x64.exe"
!define MINIDJ_DEFAULTS "$PLUGINSDIR\defaults.json"
!define MINIDJ_RECORD_KEY "Software\MiniDJ"
!define MINIDJ_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define MINIDJ_RUN_VALUE "MiniDJGuard"
!define MINIDJ_SHORTCUT "$SMPROGRAMS\Restore normal sound (MiniDJ).lnk"

; The helper's time limits, in milliseconds. Switching the cable off gives the music back to the
; speakers and comes first whenever MiniDJ is about to stop, so it has a short limit of its own: a
; helper stuck in Windows' sound service holds Setup or the uninstaller there for 10 s at most. The
; other calls have 30 s.
!define MINIDJ_CABLE_OFF_LIMIT_MS 10000
!define MINIDJ_HELPER_LIMIT_MS 30000

; ---------------------------------------------------------------------------------------------------
; Building blocks, shared by the install and the uninstall
; ---------------------------------------------------------------------------------------------------

; Runs the helper with ARGS, waits for it for MINIDJ_HELPER_LIMIT_MS at most, and puts the result in
; OUT: its exit code, "error" if it did not start, or "timeout" if it was ended at the limit. nsExec
; runs it without a console window and pushes exactly one result, popped here. Its limit counts from
; the helper's last output; the helper prints only once it is done, so the limit counts from the start.
; Never used with --notify: that waits for the user to close a message box.
!macro MiniDJ_Helper OUT ARGS
  nsExec::Exec /TIMEOUT=${MINIDJ_HELPER_LIMIT_MS} `"${MINIDJ_HELPER}" ${ARGS}`
  Pop ${OUT}
  DetailPrint `MiniDJ: helper ${ARGS}: exit ${OUT}`
!macroend

; Runs "audio cable off" as MiniDJ_Helper does, with the switch-off's own limit,
; MINIDJ_CABLE_OFF_LIMIT_MS. Every caller carries on after "timeout" as after any other failure.
!macro MiniDJ_CableOff OUT
  nsExec::Exec /TIMEOUT=${MINIDJ_CABLE_OFF_LIMIT_MS} `"${MINIDJ_HELPER}" audio cable off`
  Pop ${OUT}
  DetailPrint `MiniDJ: helper audio cable off: exit ${OUT}`
!macroend

; Runs the VB-CABLE setup with ARGS with administrator rights and waits for it to end. ShellExecuteEx
; with the "runas" verb (StdUtils' ExecShellWaitEx, which ships with electron-builder) makes Windows ask
; the user for permission, even in a silent install; WaitForProcEx then waits and reads the exit code.
; The outcome is only noted: the caller checks the cable itself.
!macro MiniDJ_RunCableSetup ARGS
  ${StdUtils.ExecShellWaitEx} $miniDJShellResult $miniDJShellValue "${MINIDJ_CABLE_SETUP}" "runas" "${ARGS}"
  ${If} $miniDJShellResult == "ok"
    ${StdUtils.WaitForProcEx} $miniDJShellValue $miniDJShellValue
    DetailPrint `MiniDJ: VB-CABLE setup ${ARGS}: exit $miniDJShellValue`
  ${Else}
    ; "error" with the Windows error code (1223: the user said no): it did not start. Or "no_wait": it
    ; was started, but no handle came back to wait on.
    DetailPrint `MiniDJ: VB-CABLE setup ${ARGS}: $miniDJShellResult $miniDJShellValue`
  ${EndIf}
!macroend

; Registers the sign-in check and the Start menu shortcut that switches the cable off by hand.
!macro MiniDJ_AddGuard
  WriteRegStr HKCU "${MINIDJ_RUN_KEY}" "${MINIDJ_RUN_VALUE}" `"${MINIDJ_HELPER}" guard check --app-exe MiniDJ.exe`
  CreateShortCut "${MINIDJ_SHORTCUT}" "${MINIDJ_HELPER}" "audio cable off --notify" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
!macroend

; Removes what MiniDJ_AddGuard made, if it is there.
!macro MiniDJ_RemoveGuard
  DeleteRegValue HKCU "${MINIDJ_RUN_KEY}" "${MINIDJ_RUN_VALUE}"
  Delete "${MINIDJ_SHORTCUT}"
!macroend

; Removes MiniDJ's own sign-in entry (Start with Windows, written by the app as a login item named
; MiniDJ) and the switch Task Manager keeps for it. Nothing is run: two registry values are deleted,
; and a value that is not there is no error.
!macro MiniDJ_RemoveLoginItem
  DeleteRegValue HKCU "${MINIDJ_RUN_KEY}" "MiniDJ"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "MiniDJ"
!macroend

; Creates the empty file NAME in the cable folder.
!macro MiniDJ_Marker NAME
  ClearErrors
  FileOpen $miniDJFile "${MINIDJ_CABLE_DIR}\${NAME}" w
  ${If} ${Errors}
    DetailPrint `MiniDJ: could not create ${NAME}`
  ${Else}
    FileClose $miniDJFile
  ${EndIf}
!macroend

; ---------------------------------------------------------------------------------------------------
; A MiniDJ that is running, in Setup (run over the installed app) and in the uninstaller
; ---------------------------------------------------------------------------------------------------

; electron-builder includes these only when no customCheckAppRunning is defined; the one below ends
; with electron-builder's own check, which needs them.
!include "getProcessInfo.nsh"
Var pid

; electron-builder's own check (_CHECK_APP_RUNNING) ends every process in $INSTDIR at the same moment:
; MiniDJ, its guard and its keyboard helper together. None of MiniDJ's shutdown steps would run, and
; with the guard gone too, the cable would stay on and Spotify silent. So, first:
;   1. When MiniDJ manages the cable (its own cable, a yes on record, or the marker the installed
;      version left), the installed helper switches it off: Spotify plays on the speakers again at
;      once, whichever version of MiniDJ is running and whether or not it answers. (Without a yes,
;      as everywhere here, no cable command is run.) A helper that has not switched it off within
;      MINIDJ_CABLE_OFF_LIMIT_MS is ended, and step 2 follows as after any other failure.
;   2. A running MiniDJ is asked to quit cleanly: a second launch with --quit, which the running copy
;      hears and answers with its shutdown steps (routes cleared, the cable off, the guard told to
;      stand down), then exits. This waits for MiniDJ to be gone, for 10 s at most. (A MiniDJ that
;      does not know --quit, or does not answer, is ended by step 3.)
;   3. electron-builder's own check ends whatever is left.
; Nothing here waits for ever on MiniDJ or on the helper.
!macro customCheckAppRunning
  Var /GLOBAL miniDJQuitExit         ; exit code of "audio cable off"
  Var /GLOBAL miniDJQuitRunning      ; 0 while a MiniDJ.exe is found (nsProcess)
  Var /GLOBAL miniDJQuitTries
  Var /GLOBAL miniDJQuitInstalledBy
  Var /GLOBAL miniDJQuitManage

  ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ; 1.
    ReadRegDWORD $miniDJQuitInstalledBy HKCU "${MINIDJ_RECORD_KEY}" "CableInstalledByMiniDJ"
    ReadRegDWORD $miniDJQuitManage HKCU "${MINIDJ_RECORD_KEY}" "ManageCable"
    ${If} $miniDJQuitInstalledBy == 1
    ${OrIf} $miniDJQuitManage == 1
    ${OrIf} ${FileExists} "${MINIDJ_CABLE_DIR}\managed-by-minidj"
      ; Whether or not MiniDJ is found running: off is right whenever MiniDJ is about to stop.
      !insertmacro MiniDJ_CableOff $miniDJQuitExit
    ${EndIf}
    ; 2.
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $miniDJQuitRunning
    ${If} $miniDJQuitRunning == 0
      DetailPrint "MiniDJ: asking the running MiniDJ to quit"
      ClearErrors
      Exec `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --quit`
      StrCpy $miniDJQuitTries 0
      ${Do}
        Sleep 250
        ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $miniDJQuitRunning
        ${If} $miniDJQuitRunning != 0
          ${ExitDo}
        ${EndIf}
        IntOp $miniDJQuitTries $miniDJQuitTries + 1
      ${LoopUntil} $miniDJQuitTries >= 40
      DetailPrint "MiniDJ: after the request to quit, MiniDJ is $\"$miniDJQuitRunning$\" (0: still running)"
    ${EndIf}
  ${EndIf}
  ; 3.
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
!macroend

; ---------------------------------------------------------------------------------------------------
; Install
; ---------------------------------------------------------------------------------------------------

; Step b, exit code 3: there is no cable. Installs it and sets $miniDJCable to "managed", or to "none"
; if it is still missing afterwards (the user refused the Windows prompt, or the setup failed); "none"
; also clears CableInstalledByMiniDJ and ManageCable from the record. During an update (Setup started
; with --updated) it installs nothing and takes the missing cable as a no.
!macro MiniDJ_InstallCable
  ; An update (Setup started with --updated) never installs the cable: Windows would ask for admin
  ; rights out of nowhere. A missing cable is taken as the user's no, as when the user refuses Windows'
  ; prompt: no message, no setup run, and the "still missing" branch below follows. Running Setup by
  ; hand installs the cable.
  ${If} ${isUpdated}
    DetailPrint "MiniDJ: an update does not install VB-CABLE"
    StrCpy $miniDJExit 3
  ${Else}
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONINFORMATION|MB_TOPMOST|MB_SETFOREGROUND "MiniDJ uses the VB-CABLE audio driver by VB-Audio to bring Spotify in. VB-CABLE is donationware: www.vb-cable.com. Windows will now ask for permission to install it." /SD IDOK
    ${EndIf}
    !insertmacro MiniDJ_RunCableSetup "-i -h"

    ${If} $miniDJShellResult == "error"
      ; The setup did not start (the user refused the Windows prompt, or it could not be run): ask once.
      !insertmacro MiniDJ_Helper $miniDJExit "audio cable status"
    ${Else}
      ; The setup may have run: "ok" (MiniDJ_RunCableSetup waited for it to end), or "no_wait" or anything
      ; else (it may have started, and may still be running, but there was no handle to wait on). The
      ; cable's devices take a moment to appear: ask once a second, for up to 30 seconds. A helper that
      ; was ended at its time limit is stuck: it is not asked again (29 more tries would hold Setup here
      ; for about a quarter of an hour), and what follows takes it as any other failure.
      StrCpy $miniDJTries 0
      ${Do}
        !insertmacro MiniDJ_Helper $miniDJExit "audio cable status"
        ${If} $miniDJExit == 0
        ${OrIf} $miniDJExit == "timeout"
          ${ExitDo}
        ${EndIf}
        IntOp $miniDJTries $miniDJTries + 1
        ${If} $miniDJTries >= 30
          ${ExitDo}
        ${EndIf}
        Sleep 1000
      ${Loop}
    ${EndIf}
  ${EndIf}

  ${If} $miniDJExit == 0
    WriteRegDWORD HKCU "${MINIDJ_RECORD_KEY}" "CableInstalledByMiniDJ" 1
    WriteRegDWORD HKCU "${MINIDJ_RECORD_KEY}" "ManageCable" 1
    StrCpy $miniDJInstalledBy 1
    StrCpy $miniDJManage 1
    StrCpy $miniDJCable "managed"
  ${Else}
    ; There is no cable: clear any earlier record that says MiniDJ installed or manages one, so that a
    ; cable the user installs later is asked about. Running Setup again is what installs the cable.
    DeleteRegValue HKCU "${MINIDJ_RECORD_KEY}" "CableInstalledByMiniDJ"
    DeleteRegValue HKCU "${MINIDJ_RECORD_KEY}" "ManageCable"
    StrCpy $miniDJInstalledBy ""
    StrCpy $miniDJManage ""
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST|MB_SETFOREGROUND "VB-CABLE was not installed. MiniDJ will still start, but Spotify will not play through it. To install the cable, run MiniDJ Setup again." /SD IDOK
    ${EndIf}
    StrCpy $miniDJCable "none"
  ${EndIf}
!macroend

; Step b, exit code 0: a cable is there. Sets $miniDJCable to "managed" or "alone".
!macro MiniDJ_DecideExistingCable
  ${If} $miniDJInstalledBy == 1
    ; MiniDJ's own cable.
    StrCpy $miniDJCable "managed"
  ${ElseIf} $miniDJManage == 1
    ; The user agreed before.
    StrCpy $miniDJCable "managed"
  ${ElseIf} ${Silent}
    ; Nobody can be asked: leave it alone and record nothing, so that a later ordinary install asks.
    StrCpy $miniDJCable "alone"
  ${Else}
    ; Ask, default No. An ordinary install with ManageCable = 0 on record asks again: that is how the
    ; user changes their mind.
    ${If} ${Cmd} `MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION|MB_TOPMOST|MB_SETFOREGROUND "VB-CABLE is already installed on this PC.$\r$\n$\r$\nMiniDJ uses VB-CABLE to bring Spotify in, and keeps it switched off whenever MiniDJ is closed. Anything else that uses VB-CABLE would stop working while MiniDJ is closed.$\r$\n$\r$\nLet MiniDJ use VB-CABLE?$\r$\n$\r$\nYes: MiniDJ uses it.$\r$\nNo: MiniDJ leaves it alone. Spotify will then not play through MiniDJ. You can change this by running MiniDJ Setup again." /SD IDNO IDYES`
      WriteRegDWORD HKCU "${MINIDJ_RECORD_KEY}" "ManageCable" 1
      StrCpy $miniDJManage 1
      StrCpy $miniDJCable "managed"
    ${Else}
      WriteRegDWORD HKCU "${MINIDJ_RECORD_KEY}" "ManageCable" 0
      StrCpy $miniDJManage 0
      StrCpy $miniDJCable "alone"
    ${EndIf}
  ${EndIf}
!macroend

!macro customInstall
  Var /GLOBAL miniDJExit         ; exit code of the last helper command
  Var /GLOBAL miniDJSaved        ; 1 when step a saved the defaults
  Var /GLOBAL miniDJInstalledBy  ; the record's CableInstalledByMiniDJ ("" when absent)
  Var /GLOBAL miniDJManage       ; the record's ManageCable ("" when absent)
  Var /GLOBAL miniDJCable        ; managed | alone | none | unknown, decided in step b
  Var /GLOBAL miniDJTries
  Var /GLOBAL miniDJFile
  Var /GLOBAL miniDJShellResult
  Var /GLOBAL miniDJShellValue

  ReadRegDWORD $miniDJInstalledBy HKCU "${MINIDJ_RECORD_KEY}" "CableInstalledByMiniDJ"
  ReadRegDWORD $miniDJManage HKCU "${MINIDJ_RECORD_KEY}" "ManageCable"

  ; a. Save the default devices: installing the driver may make the cable the default.
  StrCpy $miniDJSaved 0
  !insertmacro MiniDJ_Helper $miniDJExit `audio defaults snapshot --file "${MINIDJ_DEFAULTS}"`
  ${If} $miniDJExit == 0
    StrCpy $miniDJSaved 1
  ${EndIf}

  ; b. Is there a cable?
  !insertmacro MiniDJ_Helper $miniDJExit "audio cable status"
  ${If} $miniDJExit == 3
    !insertmacro MiniDJ_InstallCable
  ${ElseIf} $miniDJExit == 0
    !insertmacro MiniDJ_DecideExistingCable
  ${Else}
    ; The helper could not tell (it may have been blocked): touch nothing of the cable; step d follows
    ; the record.
    StrCpy $miniDJCable "unknown"
  ${EndIf}
  DetailPrint "MiniDJ: cable: $miniDJCable"

  ; c. Put the default devices back, whenever step a saved them.
  ${If} $miniDJSaved == 1
    !insertmacro MiniDJ_Helper $miniDJExit `audio defaults restore --file "${MINIDJ_DEFAULTS}"`
  ${EndIf}

  ; d. Act on the decision. Only "managed" (or "unknown" with a yes on record) lets the app use the cable.
  ${If} $miniDJCable == "managed"
    ; Switch it off until MiniDJ runs, guard it at sign-in, and tell the app it may use it.
    !insertmacro MiniDJ_CableOff $miniDJExit
    !insertmacro MiniDJ_AddGuard
    !insertmacro MiniDJ_Marker "managed-by-minidj"

  ${ElseIf} $miniDJCable == "alone"
    ; Hands off: no cable command; remove what an earlier install registered.
    !insertmacro MiniDJ_RemoveGuard
    Delete "${MINIDJ_CABLE_DIR}\managed-by-minidj"

  ${ElseIf} $miniDJCable == "none"
    ; No cable, and it could not be installed: as "alone". With no cable there is nothing to guard, and
    ; a cable the user installs on their own later must not be switched off at sign-in. Running Setup
    ; again installs the cable and registers everything.
    !insertmacro MiniDJ_RemoveGuard
    Delete "${MINIDJ_CABLE_DIR}\managed-by-minidj"

  ${Else}
    ; "unknown" (the helper could not run): no cable command; follow the record, which step b did not
    ; change. A yes on record (MiniDJ's own cable, or ManageCable = 1): register as for "managed".
    ; Anything else, including no record: as "alone".
    ${If} $miniDJInstalledBy == 1
    ${OrIf} $miniDJManage == 1
      !insertmacro MiniDJ_AddGuard
      !insertmacro MiniDJ_Marker "managed-by-minidj"
    ${Else}
      !insertmacro MiniDJ_RemoveGuard
      Delete "${MINIDJ_CABLE_DIR}\managed-by-minidj"
    ${EndIf}
  ${EndIf}

  ; e. Tell the app whether the cable is MiniDJ's own, and drop the old "leave-alone" marker.
  Delete "${MINIDJ_CABLE_DIR}\leave-alone"
  ${If} $miniDJInstalledBy == 1
    !insertmacro MiniDJ_Marker "installed-by-minidj"
  ${Else}
    Delete "${MINIDJ_CABLE_DIR}\installed-by-minidj"
  ${EndIf}
!macroend

; ---------------------------------------------------------------------------------------------------
; Uninstall
; ---------------------------------------------------------------------------------------------------

!macro customUnInstall
  Var /GLOBAL miniDJUnExit        ; exit code of "audio cable off", or "skipped" when it was not run
  Var /GLOBAL miniDJUnInstalledBy
  Var /GLOBAL miniDJUnManage
  Var /GLOBAL miniDJUnParams
  Var /GLOBAL miniDJUnOption
  Var /GLOBAL miniDJUnSilent      ; 1 when started with /S
  Var /GLOBAL miniDJUnUpgrade     ; 1 when run by a newer installer's upgrade
  Var /GLOBAL miniDJShellResult
  Var /GLOBAL miniDJShellValue

  ReadRegDWORD $miniDJUnInstalledBy HKCU "${MINIDJ_RECORD_KEY}" "CableInstalledByMiniDJ"
  ReadRegDWORD $miniDJUnManage HKCU "${MINIDJ_RECORD_KEY}" "ManageCable"

  ; How was this uninstaller started? The one-click uninstaller always runs in silent mode once the user
  ; has confirmed, so ${Silent} cannot tell: a silent uninstall is one started with /S. An upgrade runs
  ; the old uninstaller with "/S /KEEP_APP_DATA ..." (uninstallOldVersion in electron-builder's
  ; installUtil.nsh), always with /KEEP_APP_DATA, whereas --updated is left out when app data is deleted.
  ${GetParameters} $miniDJUnParams
  StrCpy $miniDJUnSilent 0
  ClearErrors
  ${GetOptions} $miniDJUnParams "/S" $miniDJUnOption
  ${IfNot} ${Errors}
    StrCpy $miniDJUnSilent 1
  ${EndIf}
  StrCpy $miniDJUnUpgrade 0
  ClearErrors
  ${GetOptions} $miniDJUnParams "/KEEP_APP_DATA" $miniDJUnOption
  ${IfNot} ${Errors}
    StrCpy $miniDJUnUpgrade 1
  ${EndIf}

  ; 1. Switch the cable off only when MiniDJ manages it: its own cable, a yes on record, or the marker
  ;    the last install left (the app's files are still in place here). Otherwise run no cable command.
  StrCpy $miniDJUnExit "skipped"
  ${If} $miniDJUnInstalledBy == 1
  ${OrIf} $miniDJUnManage == 1
  ${OrIf} ${FileExists} "${MINIDJ_CABLE_DIR}\managed-by-minidj"
    !insertmacro MiniDJ_CableOff $miniDJUnExit
  ${Else}
    DetailPrint "MiniDJ: the cable is not MiniDJ's to manage; it is left as it is"
  ${EndIf}

  ; 2. Remove the sign-in check, the shortcut and MiniDJ's own sign-in entry (Start with Windows), except
  ;    in an upgrade: if replacing the old files fails, the old version is put back and still needs them.
  ;    The new install's step d writes or removes the check and the shortcut; the new MiniDJ writes its own
  ;    sign-in entry again at its first start, from the kept settings.
  ${If} $miniDJUnUpgrade == 1
    DetailPrint "MiniDJ: upgrade keeps the sign-in check, the shortcut and MiniDJ's own sign-in entry for the new install to decide"
  ${Else}
    !insertmacro MiniDJ_RemoveGuard
    !insertmacro MiniDJ_RemoveLoginItem
  ${EndIf}

  ; 3. An ordinary uninstall tells the user what happened, offers to remove MiniDJ's own driver, and
  ;    forgets the record. A silent one (an upgrade included) keeps the driver and the record.
  ${If} $miniDJUnSilent == 0
    ; The switch-off was tried and did not work: an exit code other than 0, "error" or "timeout" (3
    ; would mean there is no cable to switch).
    ${If} $miniDJUnExit != "skipped"
    ${AndIf} $miniDJUnExit != 0
    ${AndIf} $miniDJUnExit != 3
      MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST|MB_SETFOREGROUND "MiniDJ could not switch VB-CABLE off.$\r$\n$\r$\nIf Spotify has no sound after this, open Windows sound settings and switch off CABLE Input, or set Spotify's output to Default in the volume mixer."
    ${EndIf}
    ${If} $miniDJUnInstalledBy == 1
      ; MiniDJ's own cable: offer to remove the driver, default No (removing it is harder to undo).
      ${If} ${Cmd} `MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION|MB_TOPMOST|MB_SETFOREGROUND "Remove the VB-CABLE audio driver as well?$\r$\n$\r$\nMiniDJ installed it. If you keep it, it stays switched off." IDYES`
        !insertmacro MiniDJ_RunCableSetup "-u -h"
      ${EndIf}
    ${ElseIf} $miniDJUnManage == 1
    ${AndIf} $miniDJUnExit == 0
      ; A cable that was there before MiniDJ, which the user let MiniDJ manage, and which is now switched
      ; off: it stays installed. Say how to get it back.
      MessageBox MB_OK|MB_ICONINFORMATION|MB_TOPMOST|MB_SETFOREGROUND "VB-CABLE was on this PC before MiniDJ, so it stays installed. It is switched off now, so that Spotify keeps playing through your speakers.$\r$\n$\r$\nTo use VB-CABLE again, switch on CABLE Input and CABLE Output in Windows sound settings, and set Spotify's output back to Default in the volume mixer."
    ${EndIf}
    DeleteRegKey HKCU "${MINIDJ_RECORD_KEY}"
  ${Else}
    DetailPrint "MiniDJ: silent uninstall keeps the driver and the record"
  ${EndIf}
!macroend
