; Installation worker embedded in the signed-or-hashed WPF setup.

Unicode true
ManifestDPIAware true
RequestExecutionLevel admin
SetCompressor /SOLID lzma
Name "PhantomZaiq"
OutFile "stage\install.exe"
InstallDir "$PROGRAMFILES64\PhantomZaiq"
SilentInstall silent
BrandingText "PhantomZaiq · форк Zaiq · JarzyUndead"
ShowInstDetails nevershow
ShowUninstDetails nevershow

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "PhantomZaiq"
VIAddVersionKey "FileDescription" "Установщик PhantomZaiq"
VIAddVersionKey "CompanyName" "JarzyUndead (fork of Zaiq by Andrey Morozov / andmz)"
VIAddVersionKey "LegalCopyright" "© 2026 Andrey Morozov (andmz) · форк PhantomZaiq © 2026 JarzyUndead"
VIAddVersionKey "FileVersion" "${APP_VERSION}.0"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"

!include "MUI2.nsh"
!include "LogicLib.nsh"

!define MUI_ICON "..\resources\assets\icon.ico"
!define MUI_UNICON "..\resources\assets\icon.ico"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Russian"

Var DesktopState
Var StartMenuState

Function .onInit
  ReadEnvStr $DesktopState "PZ_SETUP_DESKTOP"
  ReadEnvStr $StartMenuState "PZ_SETUP_START"
  ReadEnvStr $0 "PZ_SETUP_FOLDER"
  ; Fail closed if NSIS rejected or transformed the requested /D path.
  ${If} $0 == ""
  ${OrIf} $0 != $INSTDIR
    SetErrorLevel 12
    Abort
  ${EndIf}
FunctionEnd

; Штатный выход нужен для возврата DNS и прокси. Проверяем только выбранную папку.
!macro RequireClosed File
  ${DoWhile} ${FileExists} "$INSTDIR\${File}"
    ClearErrors
    FileOpen $0 "$INSTDIR\${File}" a
    ${IfNot} ${Errors}
      FileClose $0
      ${ExitDo}
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Файл занят или недоступен: $INSTDIR\${File}.$\r$\nЗакройте PhantomZaiq через меню в трее и повторите попытку." /SD IDCANCEL IDRETRY +3
    SetErrorLevel 11
    Abort
  ${Loop}
!macroend

!macro CheckApplicationClosed
  !insertmacro RequireClosed "PhantomZaiq.exe"
  !insertmacro RequireClosed "resources\runtime\bin\zaiq-engine.exe"
  !insertmacro RequireClosed "resources\runtime\bin\zaiq-engine-stealth.exe"
  !insertmacro RequireClosed "resources\runtime\bin\xray.exe"
  !insertmacro RequireClosed "resources\tgws\TgWsProxy.exe"
!macroend

Section "PhantomZaiq" SecMain
  SectionIn RO
  !insertmacro CheckApplicationClosed

  ; Если файл драйвера всё ещё используется (например, зависший процесс),
  ; переименовываем его, а старую копию удаляем после перезагрузки.
  ClearErrors
  Rename "$INSTDIR\resources\runtime\bin\WinDivert64.sys" "$INSTDIR\resources\runtime\bin\WinDivert64.sys.old"
  Delete /REBOOTOK "$INSTDIR\resources\runtime\bin\WinDivert64.sys.old"
  ClearErrors
  Rename "$INSTDIR\resources\runtime\bin\WinDivert.dll" "$INSTDIR\resources\runtime\bin\WinDivert.dll.old"
  Delete /REBOOTOK "$INSTDIR\resources\runtime\bin\WinDivert.dll.old"
  ClearErrors
  Rename "$INSTDIR\resources\runtime\bin\WinDivert32.sys" "$INSTDIR\resources\runtime\bin\WinDivert32.sys.old"
  Delete /REBOOTOK "$INSTDIR\resources\runtime\bin\WinDivert32.sys.old"
  ClearErrors
  Rename "$INSTDIR\resources\runtime\bin\NetFltr01.dll" "$INSTDIR\resources\runtime\bin\NetFltr01.dll.old"
  Delete /REBOOTOK "$INSTDIR\resources\runtime\bin\NetFltr01.dll.old"
  ClearErrors
  Rename "$INSTDIR\resources\runtime\bin\NetFltr0164.sys" "$INSTDIR\resources\runtime\bin\NetFltr0164.sys.old"
  Delete /REBOOTOK "$INSTDIR\resources\runtime\bin\NetFltr0164.sys.old"
  ClearErrors
  Rename "$INSTDIR\resources\runtime\bin\zaiq-engine-stealth.exe" "$INSTDIR\resources\runtime\bin\zaiq-engine-stealth.exe.old"
  Delete /REBOOTOK "$INSTDIR\resources\runtime\bin\zaiq-engine-stealth.exe.old"

  SetOutPath "$INSTDIR"
  File /r "stage\app\*"

  ; Пользовательские данные: не перезаписываем при обновлении.
  SetOverwrite off
  SetOutPath "$INSTDIR\resources\core"
  File "stage\user\core\settings.json"
  File "stage\user\core\profiles.json"
  SetOutPath "$INSTDIR\resources\runtime\lists"
  File "stage\user\lists\list-auto.txt"
  File "stage\user\lists\list-main-user.txt"
  File "stage\user\lists\list-exclude-user.txt"
  File "stage\user\lists\ipset-exclude-user.txt"
  SetOverwrite on

  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall PhantomZaiq.exe"
  ${If} ${Errors}
    SetErrorLevel 14
    Abort
  ${EndIf}

  SetOutPath "$INSTDIR"
  ${If} $DesktopState == "1"
    CreateShortCut "$DESKTOP\PhantomZaiq.lnk" "$INSTDIR\PhantomZaiq.exe" "" "$INSTDIR\resources\assets\icon.ico" 0 SW_SHOWNORMAL "" "PhantomZaiq — авто-обход сайтов и игр (форк Zaiq, разработчик JarzyUndead)"
  ${EndIf}

  ${If} $StartMenuState == "1"
    CreateDirectory "$SMPROGRAMS\PhantomZaiq"
    CreateShortCut "$SMPROGRAMS\PhantomZaiq\PhantomZaiq.lnk" "$INSTDIR\PhantomZaiq.exe" "" "$INSTDIR\resources\assets\icon.ico" 0 SW_SHOWNORMAL "" "PhantomZaiq — авто-обход сайтов и игр"
    CreateShortCut "$SMPROGRAMS\PhantomZaiq\Удалить PhantomZaiq.lnk" "$INSTDIR\Uninstall PhantomZaiq.exe" "" "$INSTDIR\resources\assets\icon.ico" 0
  ${EndIf}

  ClearErrors
  WriteRegStr HKLM "Software\PhantomZaiq" "Install_Dir" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "DisplayName" "PhantomZaiq"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "Publisher" "JarzyUndead (форк Zaiq; оригинал — Andrey Morozov / andmz)"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "DisplayIcon" "$INSTDIR\PhantomZaiq.ico"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "UninstallString" '"$INSTDIR\Uninstall PhantomZaiq.exe"'
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "QuietUninstallString" '"$INSTDIR\Uninstall PhantomZaiq.exe" /S'
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "URLInfoAbout" "https://github.com/JarzyUndead"
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "NoModify" 1
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq" "NoRepair" 1
  ${If} ${Errors}
    SetErrorLevel 13
    Abort
  ${EndIf}
SectionEnd

Section "Uninstall"
  !insertmacro CheckApplicationClosed

  Delete "$DESKTOP\PhantomZaiq.lnk"
  Delete "$SMPROGRAMS\PhantomZaiq\PhantomZaiq.lnk"
  Delete "$SMPROGRAMS\PhantomZaiq\Удалить PhantomZaiq.lnk"
  RMDir "$SMPROGRAMS\PhantomZaiq"
  SetOutPath "$TEMP"
  !include "stage\uninstall-files.nsh"
  Delete "$INSTDIR\Uninstall PhantomZaiq.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq"
  DeleteRegKey HKLM "Software\PhantomZaiq"
SectionEnd
