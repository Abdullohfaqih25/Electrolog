!macro customInit
  Delete "$TEMP\electrolog_config_backup.ini"
  IfFileExists "$INSTDIR\config.ini" 0 no_existing_instdir_cfg
    CopyFiles /SILENT "$INSTDIR\config.ini" "$TEMP\electrolog_config_backup.ini"
    Goto done_cfg_backup
  no_existing_instdir_cfg:
  IfFileExists "$PROGRAMFILES64\ElectroLogIXS\config.ini" 0 done_cfg_backup
    CopyFiles /SILENT "$PROGRAMFILES64\ElectroLogIXS\config.ini" "$TEMP\electrolog_config_backup.ini"
  done_cfg_backup:
!macroend

!macro customInstall
  ; Folder riwayat download untuk semua akun operator. Di luar $INSTDIR agar tidak ikut terhapus saat upgrade.
  ; Dibuat oleh installer (admin) + izin Modify untuk grup Users (SID S-1-5-32-545), karena file yang dibuat
  ; satu akun di ProgramData secara default tidak bisa ditambah oleh akun lain.
  Push $0
  ReadEnvStr $0 "PROGRAMDATA"
  CreateDirectory "$0\ElectroLogIXS\riwayat"
  nsExec::Exec 'icacls "$0\ElectroLogIXS\riwayat" /grant *S-1-5-32-545:(OI)(CI)M'
  Pop $0 ; kode keluar icacls (diabaikan)
  Pop $0 ; kembalikan $0 semula

  IfFileExists "$TEMP\electrolog_config_backup.ini" 0 no_cfg_restore
    ExecWait '"$INSTDIR\ElectroLogIXS.exe" --no-sandbox --migrate-config "$TEMP\electrolog_config_backup.ini" "$INSTDIR\config.ini"'
    Delete "$TEMP\electrolog_config_backup.ini"
  no_cfg_restore:

  ; Jalan otomatis setelah login Windows (folder Startup semua akun, karena instalasi perMachine), agar download
  ; per jam tidak berhenti setelah PC restart. Dibuat ulang tiap upgrade karena uninstaller versi lama menghapusnya.
  ; --autostart: download pertama ditunda agar switch & ELIXS yang ikut menyala sempat siap (main.js)
  CreateShortCut "$SMSTARTUP\ElectroLogIXS.lnk" "$INSTDIR\ElectroLogIXS.exe" "--autostart"
!macroend

!macro customUnInstall
  Delete "$SMSTARTUP\ElectroLogIXS.lnk"
!macroend
