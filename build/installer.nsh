; LMZH's installer and uninstaller pages and steps (electron-builder includes this file).
; - English only, whatever the Windows language (multiLanguageInstaller: false in the builder settings),
;   and DPI-aware, so its text stays sharp when Windows scales it up.
; - Per user, with no "for whom" page and no administrator prompt for the install itself.
; - A welcome page, the standard "License Agreement" page (MIT license, Terms of Use, Privacy Policy;
;   "I Agree" to go on), then an "Offline mode" page with one checkbox (Windows Firewall's block),
;   instead of message boxes whose buttons Windows would show in its own language.
; - The uninstaller asks with a checkbox (off by default) whether to remove the user's data too.

!include nsDialogs.nsh

!macro customHeader
  ManifestDPIAware true
!macroend

; Always this user's own install: the page that asks "for whom" is skipped.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to LM Manager LMZH"
  !define MUI_WELCOMEPAGE_TEXT "LMZH runs AI models on your own PC, fully offline.$\r$\n$\r$\nThis sets up LM Manager LMZH for you. Your models and chats stay on this PC.$\r$\n$\r$\nClick Next to continue."
  !insertmacro MUI_PAGE_WELCOME

  ; The standard license page: the MIT license, the Terms of Use and the Privacy Policy in one box
  ; (build/installer-license.rtf, made by scripts/legal-copies.cjs from LICENSE and lmzh.app's pages, so it
  ; needs no internet), and an "I Agree" button in place of Next. A silent install shows no pages.
  !insertmacro MUI_PAGE_LICENSE "${BUILD_RESOURCES_DIR}\installer-license.rtf"
!macroend

; The "Offline mode" page: Windows Firewall can block LMZH and the programs it runs while Internet
; access is off. Checked by default; Windows asks for permission when it is set up.
!macro customPageAfterChangeDir
  Var lmzhFirewall
  Var lmzhFirewallBox
  Var lmzhRulesThere
  Page custom lmzhFirewallPage lmzhFirewallLeave

  Function lmzhFirewallPage
    ${if} ${isUpdated}
      Abort ; an update keeps what the user chose before (and never asks)
    ${endIf}
    ; The folder chosen on the page before: this installer never asks for administrator rights, so a folder
    ; this Windows user cannot write to (Program Files and the like) gets a page that says so, with Next off,
    ; and Back returns to the folder page. A folder made only for this check is removed again.
    StrCpy $1 ""
    IfFileExists "$INSTDIR\*.*" +2 0
      StrCpy $1 "made"
    ClearErrors
    CreateDirectory "$INSTDIR"
    FileOpen $0 "$INSTDIR\lmzh-write-check.tmp" w
    ${if} ${Errors}
      ${if} $1 == "made"
        RMDir "$INSTDIR"
      ${endIf}
      !insertmacro MUI_HEADER_TEXT "Choose another folder" "LMZH cannot be installed in this folder."
      nsDialogs::Create 1018
      Pop $0
      ${if} $0 == error
        Abort
      ${endIf}
      ${NSD_CreateLabel} 0 0 100% 30u "This folder needs administrator rights, and LMZH installs for your Windows user only, without them."
      Pop $0
      ${NSD_CreateLabel} 0 36u 100% 30u "Press Back and choose a folder inside your own user folder, such as the one suggested at first."
      Pop $0
      GetDlgItem $0 $HWNDPARENT 1
      EnableWindow $0 0
      nsDialogs::Show
      Return
    ${endIf}
    FileClose $0
    Delete "$INSTDIR\lmzh-write-check.tmp"
    ${if} $1 == "made"
      RMDir "$INSTDIR"
    ${endIf}
    GetDlgItem $0 $HWNDPARENT 1
    EnableWindow $0 1
    ; Rules already there (a reinstall): the page says they are brought up to date.
    nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "if (Get-NetFirewallRule -Group 'LMZH offline mode' -ErrorAction SilentlyContinue) { exit 3 }"`
    Pop $lmzhRulesThere
    Pop $0
    !insertmacro MUI_HEADER_TEXT "Offline mode" "Windows can make sure LMZH stays offline."
    nsDialogs::Create 1018
    Pop $0
    ${if} $0 == error
      Abort
    ${endIf}
    ${NSD_CreateLabel} 0 0 100% 20u "LMZH works fully offline. It only connects to the internet if you turn on Internet access in its Settings."
    Pop $0
    ${NSD_CreateLabel} 0 26u 100% 20u "Windows Firewall can also block LMZH and the programs it runs (its AI engines, Node.js, Python and uv) while Internet access is off. Connections inside this PC keep working."
    Pop $0
    ${NSD_CreateCheckbox} 0 56u 100% 12u "Block LMZH from the internet while Internet access is off (recommended)"
    Pop $lmzhFirewallBox
    ${NSD_Check} $lmzhFirewallBox
    ${if} $lmzhRulesThere == 3
      ${NSD_CreateLabel} 0 76u 100% 30u "The block is already set up: it is brought up to date for this version. Windows asks for permission now, and again each time you switch Internet access. The rules are removed when you uninstall LMZH."
    ${else}
      ${NSD_CreateLabel} 0 76u 100% 30u "Windows asks for permission now, and again each time you switch Internet access. The rules are removed when you uninstall LMZH."
    ${endIf}
    Pop $0
    nsDialogs::Show
  FunctionEnd

  Function lmzhFirewallLeave
    ${NSD_GetState} $lmzhFirewallBox $lmzhFirewall
  FunctionEnd
!macroend

; Shortcuts from before the rename ("LMZH"): the app is now "LM Manager LMZH", so the old ones go and
; only the new desktop and Start menu shortcuts stay. Then the Windows block, if chosen on the
; "Offline mode" page (a silent install never asks and never sets it up).
!macro customInstall
  Delete "$DESKTOP\LMZH.lnk"
  Delete "$SMPROGRAMS\LMZH.lnk"
  ${if} $lmzhFirewall == ${BST_CHECKED}
    DetailPrint "Setting up Windows Firewall's block (Windows asks for permission)..."
    ExecWait '"$INSTDIR\LMZH.exe" --lmzh-firewall=on' $2
    ${if} $2 != 0
      DetailPrint "The Windows block was not set up. LMZH's own lock still keeps it offline; set it up later in Settings, Privacy."
    ${else}
      DetailPrint "Windows Firewall's block is set up."
    ${endIf}
  ${endIf}
!macroend

; The uninstaller: its welcome page, then a page with one checkbox (off by default) to remove the
; user's data too. A reinstall or update (isUpdated) never shows it and never removes the data.
!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
  Var lmzhRemoveData
  Var lmzhRemoveBox
  UninstPage custom un.lmzhDataPage un.lmzhDataLeave

  Function un.lmzhDataPage
    ${if} ${isUpdated}
      Abort
    ${endIf}
    !insertmacro MUI_HEADER_TEXT "Your data" "Choose whether to keep your chats and settings."
    nsDialogs::Create 1018
    Pop $0
    ${if} $0 == error
      Abort
    ${endIf}
    ${NSD_CreateLabel} 0 0 100% 20u "Your chats, projects and settings are in $APPDATA\LMZH, with the engines and tool packages LMZH downloaded. Keep them to find them again in a later install."
    Pop $0
    ${NSD_CreateCheckbox} 0 30u 100% 12u "Also remove my LMZH chats, projects and settings"
    Pop $lmzhRemoveBox
    ${NSD_CreateLabel} 0 50u 100% 12u "Your model files are never removed."
    Pop $0
    nsDialogs::Show
  FunctionEnd

  Function un.lmzhDataLeave
    ${NSD_GetState} $lmzhRemoveBox $lmzhRemoveData
  FunctionEnd
!macroend

; A real uninstall removes the data only if that box was ticked (a silent uninstall never does), and
; LMZH's Windows Firewall rules (Windows asks for permission; a silent uninstall leaves them, and they
; then only name programs that are gone). Model files are never touched: they are not in either folder.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} $lmzhRemoveData == ${BST_CHECKED}
      RMDir /r "$APPDATA\LMZH"
    ${endIf}
    ; Reading the rules needs no permission: Windows only asks when there are rules to remove.
    nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "if (Get-NetFirewallRule -Group 'LMZH offline mode' -ErrorAction SilentlyContinue) { exit 3 }"`
    Pop $0
    Pop $1
    ${if} $0 == 3
    ${andIfNot} ${Silent}
      DetailPrint "Removing LMZH's Windows Firewall rules (Windows asks for permission)..."
      ExecShellWait "runas" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" `-NoProfile -NonInteractive -WindowStyle Hidden -Command "Remove-NetFirewallRule -Group 'LMZH offline mode' -ErrorAction SilentlyContinue"` SW_HIDE
      nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "if (Get-NetFirewallRule -Group 'LMZH offline mode' -ErrorAction SilentlyContinue) { exit 3 }"`
      Pop $0
      Pop $1
      ${if} $0 == 3
        DetailPrint "LMZH's Windows Firewall rules are still there. To delete them: Windows Defender Firewall with Advanced Security, Outbound Rules, the rules named LMZH - block internet (offline mode)."
      ${endIf}
    ${endIf}
  ${endIf}
!macroend
