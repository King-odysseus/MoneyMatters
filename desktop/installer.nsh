!macro customInstall
  CreateShortCut "$SMPROGRAMS\Reset MoneyMatters password.lnk" "$INSTDIR\resources\reset-password.cmd"
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Reset MoneyMatters password.lnk"
!macroend
