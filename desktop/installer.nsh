!macro customInstall
  CreateShortCut "$SMPROGRAMS\Reset MoneyMatters password.lnk" "$INSTDIR\resources\reset-password.cmd"
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Reset MoneyMatters password.lnk"
  # "Start with Windows" must not outlive the app, but an update keeps it.
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "local.moneymatters.desktop"
  ${endIf}
!macroend
