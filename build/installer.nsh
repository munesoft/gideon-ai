; Gideon NSIS customization.
; On uninstall the user chooses whether to keep or permanently delete local Gideon data
; (conversations, settings, encrypted credentials). Silent uninstalls keep data (/SD IDYES).
!macro customUnInstall
  MessageBox MB_YESNO|MB_ICONQUESTION \
    "Keep your Gideon data?$\r$\n$\r$\nYes preserves conversations, settings, and encrypted credentials for a future install.$\r$\nNo permanently deletes all local Gideon data." \
    /SD IDYES IDYES gideonKeepData
    RMDir /r "$APPDATA\gideon-ai-desktop"
    ; The folder name used by early development builds.
    RMDir /r "$APPDATA\gideon-desktop"
  gideonKeepData:
!macroend
