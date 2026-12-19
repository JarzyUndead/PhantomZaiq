; PhantomZaiq installer (NSIS 3 / MUI2), фиолетовый стиль

Unicode true
ManifestDPIAware true
RequestExecutionLevel admin
SetCompressor /SOLID lzma
Name "PhantomZaiq"
OutFile "..\dist\PhantomZaiq-Setup-${APP_VERSION}.exe"
InstallDir "$PROGRAMFILES64\PhantomZaiq"
InstallDirRegKey HKLM "Software\PhantomZaiq" "Install_Dir"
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
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!define MUI_ICON "..\resources\assets\icon.ico"
!define MUI_UNICON "..\resources\assets\icon.ico"
!define MUI_ABORTWARNING
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_WELCOMEFINISHPAGE_BITMAP "welcome.bmp"

!define MUI_WELCOMEPAGE_TITLE "Установка PhantomZaiq"
!define MUI_WELCOMEPAGE_TEXT "PhantomZaiq — форк Zaiq с авто-обходом сайтов и игр, встроенным Telegram-прокси (TgWsProxy) и управлением обходом на роутере по SSH.$\r$\n$\r$\nРазработчик форка: JarzyUndead (github.com/JarzyUndead)$\r$\nОригинал: Zaiq — Andrey Morozov (andmz)$\r$\n$\r$\nНажмите «Далее», чтобы продолжить установку."

!define MUI_LICENSEPAGE_TEXT_TOP "Условия использования PhantomZaiq. Оригинальная лицензия Zaiq сохранена."
!define MUI_LICENSEPAGE_TEXT_BOTTOM "Для продолжения установки примите условия лицензии."
!define MUI_LICENSEPAGE_CHECKBOX
!define MUI_LICENSEPAGE_CHECKBOX_TEXT "Я принимаю условия лицензии"

!define MUI_DIRECTORYPAGE_TEXT_TOP "Выберите папку для установки PhantomZaiq. Рекомендуется оставить путь по умолчанию."
!define MUI_FINISHPAGE_TITLE "PhantomZaiq установлен"
!define MUI_FINISHPAGE_TEXT "PhantomZaiq готов к работе.$\r$\n$\r$\nЗапускайте приложение от имени администратора.$\r$\nВстроенный Telegram-прокси запускается вместе с приложением — для подключения Telegram нажмите 🔗 рядом с кнопкой Telegram.$\r$\n$\r$\nРазработчик форка: JarzyUndead — github.com/JarzyUndead$\r$\nОригинал: Zaiq — Andrey Morozov (andmz)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\PhantomZaiq.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить PhantomZaiq"
!define MUI_FINISHPAGE_LINK "GitHub разработчика форка"
!define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/JarzyUndead"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "license.rtf"
Page custom OptionsPage OptionsPageLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Russian"

Var DesktopCheck
Var StartMenuCheck
Var DesktopState
Var StartMenuState

Function OptionsPage
  !insertmacro MUI_HEADER_TEXT "Дополнительные параметры" "Ярлыки и состав установки"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 16u "Выберите, какие ярлыки создать для PhantomZaiq."
  Pop $0

  ${NSD_CreateCheckbox} 0 24u 100% 12u "Создать ярлык на рабочем столе"
  Pop $DesktopCheck
  ${NSD_SetState} $DesktopCheck ${BST_CHECKED}

  ${NSD_CreateCheckbox} 0 42u 100% 12u "Создать ярлык в меню «Пуск»"
  Pop $StartMenuCheck
  ${NSD_SetState} $StartMenuCheck ${BST_CHECKED}

  ${NSD_CreateLabel} 0 70u 100% 54u "В состав PhantomZaiq входят:$\r$\n• сетевой движок zapret2 v1.0.9 (WinDivert) для авто-обхода DPI;$\r$\n• Telegram-прокси TgWsProxy v1.12.0 от Flowseal (MIT) для работы Telegram Desktop;$\r$\n• помощник zaiq-router для управления обходом на роутере по SSH.$\r$\n$\r$\nУстановка не удаляет другие копии приложения и пользовательские списки."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function OptionsPageLeave
  ${NSD_GetState} $DesktopCheck $DesktopState
  ${NSD_GetState} $StartMenuCheck $StartMenuState
FunctionEnd

Section "PhantomZaiq" SecMain
  SectionIn RO

  ; Закрываем приложение, движок и TgWsProxy, затем останавливаем драйвер WinDivert,
  ; чтобы файлы WinDivert64.sys / WinDivert.dll не были заняты при обновлении.
  nsExec::ExecToLog 'taskkill /IM PhantomZaiq.exe /F /T'
  nsExec::ExecToLog 'taskkill /IM zaiq-engine.exe /F /T'
  nsExec::ExecToLog 'taskkill /IM zaiq-engine-stealth.exe /F /T'
  nsExec::ExecToLog 'taskkill /IM TgWsProxy.exe /F /T'
  nsExec::ExecToLog 'sc stop WinDivert'
  nsExec::ExecToLog 'sc stop WinDivert1.4'
  nsExec::ExecToLog 'sc stop WinDivert2'
  nsExec::ExecToLog 'sc stop NetFltr01'
  Sleep 1500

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

  WriteUninstaller "$INSTDIR\Uninstall PhantomZaiq.exe"

  ${If} $DesktopState == ${BST_CHECKED}
    CreateShortCut "$DESKTOP\PhantomZaiq.lnk" "$INSTDIR\PhantomZaiq.exe" "" "$INSTDIR\resources\assets\icon.ico" 0 SW_SHOWNORMAL "" "PhantomZaiq — авто-обход сайтов и игр (форк Zaiq, разработчик JarzyUndead)"
  ${EndIf}

  ${If} $StartMenuState == ${BST_CHECKED}
    CreateDirectory "$SMPROGRAMS\PhantomZaiq"
    CreateShortCut "$SMPROGRAMS\PhantomZaiq\PhantomZaiq.lnk" "$INSTDIR\PhantomZaiq.exe" "" "$INSTDIR\resources\assets\icon.ico" 0 SW_SHOWNORMAL "" "PhantomZaiq — авто-обход сайтов и игр"
    CreateShortCut "$SMPROGRAMS\PhantomZaiq\Удалить PhantomZaiq.lnk" "$INSTDIR\Uninstall PhantomZaiq.exe" "" "$INSTDIR\resources\assets\icon.ico" 0
  ${EndIf}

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
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /IM PhantomZaiq.exe /F /T'
  nsExec::ExecToLog 'taskkill /IM zaiq-engine.exe /F /T'
  nsExec::ExecToLog 'taskkill /IM zaiq-engine-stealth.exe /F /T'
  nsExec::ExecToLog 'taskkill /IM TgWsProxy.exe /F /T'
  nsExec::ExecToLog 'sc stop WinDivert'
  nsExec::ExecToLog 'sc stop NetFltr01'
  Sleep 1000

  Delete "$DESKTOP\PhantomZaiq.lnk"
  Delete "$SMPROGRAMS\PhantomZaiq\PhantomZaiq.lnk"
  Delete "$SMPROGRAMS\PhantomZaiq\Удалить PhantomZaiq.lnk"
  RMDir "$SMPROGRAMS\PhantomZaiq"
  RMDir /r "$INSTDIR"

  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PhantomZaiq"
  DeleteRegKey HKLM "Software\PhantomZaiq"
SectionEnd
