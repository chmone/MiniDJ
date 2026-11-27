; MiniDJ's additions to electron-builder's one-click, per-user NSIS installer.
;
; customInstall runs at the end of the install, after the app's files are in $INSTDIR. It brings the
; VB-CABLE driver (a VB-Audio product, donationware: www.vb-cable.com) if the PC has none, registers the
; sign-in check, and leaves the user's default playback and recording devices as it found them.
; customUnInstall runs at the start of the uninstall, before the files are removed.
;
; Nothing here fails the install: each helper command's exit code is read, a failure is noted with
; DetailPrint (the installer's log, where the build offers one), and the install carries on.
;
; The helper exits 0 when all is well, 1 on any other failure, 3 when the cable is not installed and
; 5 when access was denied; "failed" below means it could not be started at all.
;
; The record lives in HKCU\Software\MiniDJ, which an upgrade (a silent uninstall, then a fresh install)
; leaves in place:
;   CableInstalledByMiniDJ  DWORD 1 once this installer has installed the cable itself
;   ManageCable             DWORD 1 when MiniDJ may manage the cable, 0 when it must leave it alone
; "Managing" the cable means switching it off and on, the sign-in check, and sending apps into it.
; Two empty marker files in $INSTDIR\resources\vbcable tell the app, and are made again on every install:
;   installed-by-minidj     when CableInstalledByMiniDJ is 1
;   leave-alone             when the cable is not to be managed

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

; ---------------------------------------------------------------------------------------------------
; Building blocks, shared by the install and the uninstall
; ---------------------------------------------------------------------------------------------------

; Runs the helper with ARGS, waits for it, and puts its exit code in OUT ("failed" if it did not start).
; Never used with --notify: that waits for the user to close a message box.
!macro MiniDJ_Helper OUT ARGS
  ClearErrors
  ExecWait `"${MINIDJ_HELPER}" ${ARGS}` ${OUT}
  ${If} ${Errors}
    StrCpy ${OUT} "failed"
  ${EndIf}
  DetailPrint `MiniDJ: helper ${ARGS}: exit ${OUT}`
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
    ; "error" with the Windows error code (1223: the user said no), or "no_wait".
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
; Install
; ---------------------------------------------------------------------------------------------------

; Step b, exit code 3: there is no cable. Installs it and sets $miniDJCable to "managed", or to "none"
; if it is still missing afterwards (the user refused the Windows prompt, or the setup failed).
!macro MiniDJ_InstallCable
  ${IfNot} ${Silent}
    MessageBox MB_OK|MB_ICONINFORMATION|MB_TOPMOST|MB_SETFOREGROUND "MiniDJ uses the VB-CABLE audio driver by VB-Audio to bring Spotify in. VB-CABLE is donationware: www.vb-cable.com. Windows will now ask for permission to install it." /SD IDOK
  ${EndIf}
  !insertmacro MiniDJ_RunCableSetup "-i -h"

  ; The cable's devices take a moment to appear: ask once a second, for up to 30 seconds.
  StrCpy $miniDJTries 0
  ${Do}
    !insertmacro MiniDJ_Helper $miniDJExit "audio cable status"
    ${If} $miniDJExit == 0
      ${ExitDo}
    ${EndIf}
    IntOp $miniDJTries $miniDJTries + 1
    ${If} $miniDJTries >= 30
      ${ExitDo}
    ${EndIf}
    Sleep 1000
  ${Loop}

  ${If} $miniDJExit == 0
    WriteRegDWORD HKCU "${MINIDJ_RECORD_KEY}" "CableInstalledByMiniDJ" 1
    WriteRegDWORD HKCU "${MINIDJ_RECORD_KEY}" "ManageCable" 1
    StrCpy $miniDJInstalledBy 1
    StrCpy $miniDJManage 1
    StrCpy $miniDJCable "managed"
  ${Else}
    ; Record nothing: the app deals with a missing cable, and can install it later.
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST|MB_SETFOREGROUND "VB-CABLE was not installed. MiniDJ will still start, but Spotify will not play through it until the cable is installed. You can install it later from MiniDJ's menu." /SD IDOK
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
  Var /GLOBAL miniDJWasManaged   ; 1 when the record said "managed" before this install
  Var /GLOBAL miniDJCable        ; managed | alone | none | unknown, decided in step b
  Var /GLOBAL miniDJTries
  Var /GLOBAL miniDJFile
  Var /GLOBAL miniDJShellResult
  Var /GLOBAL miniDJShellValue

  ReadRegDWORD $miniDJInstalledBy HKCU "${MINIDJ_RECORD_KEY}" "CableInstalledByMiniDJ"
  ReadRegDWORD $miniDJManage HKCU "${MINIDJ_RECORD_KEY}" "ManageCable"
  StrCpy $miniDJWasManaged 0
  ${If} $miniDJInstalledBy == 1
  ${OrIf} $miniDJManage == 1
    StrCpy $miniDJWasManaged 1
  ${EndIf}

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
    ; The helper could not tell (it may have been blocked): touch nothing of the cable.
    StrCpy $miniDJCable "unknown"
  ${EndIf}
  DetailPrint "MiniDJ: cable: $miniDJCable"

  ; c. Put the default devices back, whenever step a saved them.
  ${If} $miniDJSaved == 1
    !insertmacro MiniDJ_Helper $miniDJExit `audio defaults restore --file "${MINIDJ_DEFAULTS}"`
  ${EndIf}

  ; d. Act on the decision.
  ${If} $miniDJCable == "managed"
    !insertmacro MiniDJ_Helper $miniDJExit "audio cable off"
    !insertmacro MiniDJ_AddGuard
    Delete "${MINIDJ_CABLE_DIR}\leave-alone"

  ${ElseIf} $miniDJCable == "alone"
    !insertmacro MiniDJ_Marker "leave-alone"
    !insertmacro MiniDJ_RemoveGuard
    ${If} $miniDJWasManaged == 1
      ; MiniDJ had been keeping the cable off; it is the user's again.
      !insertmacro MiniDJ_Helper $miniDJExit "audio cable on"
    ${EndIf}

  ${ElseIf} $miniDJCable == "none"
    ; Without a cable the guard and the shortcut do nothing; they are ready if the app installs one later.
    !insertmacro MiniDJ_AddGuard
    Delete "${MINIDJ_CABLE_DIR}\leave-alone"

  ${Else}
    ; "unknown": run no cable command, and follow the record as it stands, so that a cable the user
    ; asked MiniDJ to leave alone stays left alone. With no record, do as for "none".
    ${If} $miniDJWasManaged != 1
    ${AndIf} $miniDJManage == 0
      !insertmacro MiniDJ_Marker "leave-alone"
      !insertmacro MiniDJ_RemoveGuard
    ${Else}
      !insertmacro MiniDJ_AddGuard
      Delete "${MINIDJ_CABLE_DIR}\leave-alone"
    ${EndIf}
  ${EndIf}

  ; e. Tell the app whether the cable is MiniDJ's own.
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
  Var /GLOBAL miniDJUnExit
  Var /GLOBAL miniDJUnInstalledBy
  Var /GLOBAL miniDJUnManage
  Var /GLOBAL miniDJUnParams
  Var /GLOBAL miniDJUnOption
  Var /GLOBAL miniDJShellResult
  Var /GLOBAL miniDJShellValue

  ReadRegDWORD $miniDJUnInstalledBy HKCU "${MINIDJ_RECORD_KEY}" "CableInstalledByMiniDJ"
  ReadRegDWORD $miniDJUnManage HKCU "${MINIDJ_RECORD_KEY}" "ManageCable"

  ; Switch the cable off if it is managed, or if there is no record; leave it alone if the user said so.
  ${If} $miniDJUnInstalledBy != 1
  ${AndIf} $miniDJUnManage == 0
    DetailPrint "MiniDJ: the cable is left alone"
  ${Else}
    !insertmacro MiniDJ_Helper $miniDJUnExit "audio cable off"
  ${EndIf}

  !insertmacro MiniDJ_RemoveGuard

  ; The one-click uninstaller always runs in silent mode once the user has confirmed, so ${Silent} cannot
  ; tell; a silent uninstall is one started with /S, which is also how an upgrade runs the old uninstaller.
  ${GetParameters} $miniDJUnParams
  ClearErrors
  ${GetOptions} $miniDJUnParams "/S" $miniDJUnOption
  ${If} ${Errors}
    ; Not silent: offer to remove the driver MiniDJ installed, then forget the record.
    ${If} $miniDJUnInstalledBy == 1
      ${If} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION|MB_TOPMOST|MB_SETFOREGROUND "Remove the VB-CABLE audio driver as well?" IDYES`
        !insertmacro MiniDJ_RunCableSetup "-u -h"
      ${EndIf}
    ${EndIf}
    DeleteRegKey HKCU "${MINIDJ_RECORD_KEY}"
  ${Else}
    ; Silent (or an upgrade): the driver and the record stay.
    DetailPrint "MiniDJ: silent uninstall keeps the driver and the record"
  ${EndIf}
!macroend
