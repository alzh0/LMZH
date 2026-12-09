; LMZH uninstaller: asks before removing the user's chats, projects and settings (%APPDATA%\LMZH).
; The default answer is No. A reinstall or update (isUpdated) never asks and never removes them.
; Model files are never touched: they are not in either folder.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also remove your LMZH chats, projects and settings?$\r$\n$\r$\nThey are in $APPDATA\LMZH. Choose No to keep them for a later install.$\r$\nYour model files are never removed." /SD IDNO IDYES lmzhRemoveData IDNO lmzhKeepData
    lmzhRemoveData:
      RMDir /r "$APPDATA\LMZH"
    lmzhKeepData:
  ${endIf}
!macroend
