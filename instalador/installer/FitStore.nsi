Unicode true
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetDatablockOptimize on

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"
!include "WinVer.nsh"

!ifndef VERSION
  !define VERSION "0.1.0-dev"
!endif
!ifndef PRODUCT_VERSION
  !define PRODUCT_VERSION "0.1.0.0"
!endif
!ifndef POSTGRES_MAJOR
  !define POSTGRES_MAJOR "18"
!endif
!ifndef PAYLOAD_DIR
  !error "Falta PAYLOAD_DIR. Usa instalador/build.ps1."
!endif
!ifndef OUTPUT_DIR
  !define OUTPUT_DIR "."
!endif

!define PRODUCT_NAME "Nexora POS"
!define PRODUCT_PUBLISHER "Grupo Macgen"
!define PRODUCT_KEY "Software\FitStore POS"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FitStorePOS"

Name "${PRODUCT_NAME}"
Caption "Instalar ${PRODUCT_NAME}"
OutFile "${OUTPUT_DIR}\Norexos-Setup-${VERSION}.exe"
InstallDir "$PROGRAMFILES64\FitStore POS"
InstallDirRegKey HKLM "${PRODUCT_KEY}" "InstallLocation"
BrandingText "Norexos"
Icon "${PAYLOAD_DIR}\assets\fitstore.ico"
UninstallIcon "${PAYLOAD_DIR}\assets\fitstore.ico"
VIProductVersion "${PRODUCT_VERSION}"
VIAddVersionKey /LANG=1034 "ProductName" "Norexos"
VIAddVersionKey /LANG=1034 "CompanyName" "Grupo Macgen"
VIAddVersionKey /LANG=1034 "FileDescription" "Instalador de Norexos"
VIAddVersionKey /LANG=1034 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1034 "LegalCopyright" "Copyright Grupo Macgen"

Var UpdateMode
Var OwnerDialog
Var OwnerNameField
Var OwnerEmailField
Var OwnerPasswordField
Var OwnerConfirmField
Var OwnerPinField
Var OwnerName
Var OwnerEmail
Var OwnerPassword
Var OwnerConfirm
Var OwnerPin
Var BackupDialog
Var BackupPath
Var AnswerFile
Var AnswerGiven
Var PurgeData
Var ProgramDataDir
Var PowerShellExe
Var RollbackAttempted
Var UpdatePrepared
Var RollbackResult
Var InstallerMutex
Var InstallerOwnsMutex
Var InstallerSession

!define MUI_ABORTWARNING
!define MUI_CUSTOMFUNCTION_ABORT TryRollbackUpdate
!define MUI_ICON "${PAYLOAD_DIR}\assets\fitstore.ico"
!define MUI_UNICON "${PAYLOAD_DIR}\assets\fitstore.ico"
!define MUI_FINISHPAGE_RUN "$WINDIR\explorer.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS "https://localhost:4173"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir Norexos"

!insertmacro MUI_PAGE_WELCOME
Page custom OwnerPageCreate OwnerPageLeave
Page custom BackupPageCreate
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Spanish"

Function .onInit
  StrCpy $InstallerOwnsMutex "0"
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Global\FitStorePOSInstaller") p .r9 ?e'
  Pop $0
  StrCpy $InstallerMutex $9
  ${If} $InstallerMutex == 0
    MessageBox MB_ICONSTOP "Windows no pudo crear el bloqueo exclusivo del instalador de Norexos. No se modificó la aplicación." /SD IDOK
    SetErrorLevel 3
    Abort
  ${ElseIf} $0 == 183
    MessageBox MB_ICONSTOP "Ya hay otra instalación, actualización o desinstalación de Norexos en curso. Espera a que termine antes de volver a intentarlo." /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
  StrCpy $InstallerOwnsMutex "1"
  Call CreateInstallerSession
  SetRegView 64
  SetShellVarContext all
  ReadEnvStr $ProgramDataDir "ProgramData"
  StrCpy $PowerShellExe "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  ${GetParameters} $0
  StrCpy $AnswerGiven "0"
  ${GetOptions} $0 "/ANSWER=" $1
  ${If} $1 != ""
    StrCpy $AnswerGiven "1"
    ${IfNot} ${FileExists} "$1"
      SetErrorLevel 2
      Abort
    ${EndIf}
    ReadINIStr $OwnerName $1 "Setup" "OwnerName"
    ReadINIStr $OwnerEmail $1 "Setup" "OwnerEmail"
    ReadINIStr $OwnerPassword $1 "Setup" "OwnerPassword"
    ReadINIStr $OwnerConfirm $1 "Setup" "OwnerPasswordConfirm"
    ReadINIStr $OwnerPin $1 "Setup" "OwnerPin"
    ReadINIStr $BackupPath $1 "Setup" "BackupPath"
    StrCpy $1 ""
  ${EndIf}
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Norexos requiere Windows de 64 bits." /SD IDOK
    Abort
  ${EndIf}
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Norexos requiere Windows 10 o Windows 11. Se recomienda Windows 11." /SD IDOK
    Abort
  ${EndIf}
  StrCpy $UpdateMode "nuevo"
  StrCpy $RollbackAttempted "0"
  StrCpy $UpdatePrepared "0"
  StrCpy $RollbackResult "no-aplica"
  ReadRegStr $0 HKLM "${PRODUCT_KEY}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
    StrCpy $UpdateMode "actualizar"
  ${ElseIf} ${FileExists} "$ProgramDataDir\FitStore POS\DESINSTALADO_LEEME.txt"
    StrCpy $UpdateMode "reinstalar"
  ${EndIf}
  ; Instalacion silenciosa: validar /ANSWER ahora, antes de copiar archivos o
  ; instalar PostgreSQL. En modo interactivo la pagina del dueno valida igual que antes.
  ${If} ${Silent}
  ${AndIf} $UpdateMode != "actualizar"
    Call ValidateSilentAnswer
  ${EndIf}
FunctionEnd

Function SilentAnswerFail
  ; Entrada: $R9 = mensaje. No escribe nada de la aplicacion; solo un aviso en %TEMP% sin credenciales.
  FileOpen $R8 "$TEMP\Norexos-Setup-error.txt" w
  ${If} $R8 != ""
    FileWrite $R8 "$R9$\r$\n"
    FileClose $R8
  ${EndIf}
  MessageBox MB_ICONSTOP "$R9 No se instaló nada." /SD IDOK
  SetErrorLevel $R7
  Abort
FunctionEnd

Function ValidateSilentAnswer
  ; Mismas reglas que Assert-OwnerInput en scripts\Install-FitStore.ps1.
  StrCpy $R7 "4"
  ${If} $AnswerGiven != "1"
    StrCpy $R7 "2"
    StrCpy $R9 "Instalación silenciosa (/S) sin /ANSWER: falta el archivo de respuesta con los datos del usuario dueño."
    Call SilentAnswerFail
  ${EndIf}
  ; Nombre: 2 a 100 caracteres.
  StrLen $R0 $OwnerName
  ${If} $R0 < 2
  ${OrIf} $R0 > 100
    StrCpy $R9 "El nombre del usuario dueño (OwnerName) no es válido: debe tener entre 2 y 100 caracteres."
    Call SilentAnswerFail
  ${EndIf}
  ; Correo: un solo @, con texto antes y despues, sin espacios.
  StrLen $R0 $OwnerEmail
  StrCpy $R1 0
  StrCpy $R2 0
  StrCpy $R3 -1
  ${DoWhile} $R1 < $R0
    StrCpy $R4 $OwnerEmail 1 $R1
    ${If} $R4 == "@"
      IntOp $R2 $R2 + 1
      StrCpy $R3 $R1
    ${ElseIf} $R4 == " "
      StrCpy $R2 99
    ${EndIf}
    IntOp $R1 $R1 + 1
  ${Loop}
  IntOp $R5 $R0 - 1
  ${If} $R2 != 1
  ${OrIf} $R3 < 1
  ${OrIf} $R3 >= $R5
    StrCpy $R9 "El correo del usuario dueño (OwnerEmail) no es válido."
    Call SilentAnswerFail
  ${EndIf}
  ; Contraseña: 12 a 128 caracteres y maximo 72 bytes UTF-8 (la llamada cuenta el nulo final).
  StrLen $R0 $OwnerPassword
  StrCpy $0 $OwnerPassword
  System::Call 'kernel32::WideCharToMultiByte(i 65001, i 0, w r0, i -1, p 0, i 0, p 0, p 0) i .r1'
  IntOp $R5 $1 - 1
  StrCpy $0 ""
  ${If} $R0 < 12
  ${OrIf} $R0 > 128
  ${OrIf} $R5 > 72
    StrCpy $R9 "La contraseña del usuario dueño (OwnerPassword) debe tener entre 12 y 128 caracteres y no más de 72 bytes UTF-8."
    Call SilentAnswerFail
  ${EndIf}
  ${If} $OwnerPassword S!= $OwnerConfirm
    StrCpy $R9 "Las contraseñas del usuario dueño no coinciden (OwnerPassword y OwnerPasswordConfirm)."
    Call SilentAnswerFail
  ${EndIf}
  ; PIN: exactamente 6 digitos.
  StrLen $R0 $OwnerPin
  StrCpy $R6 "ok"
  ${If} $R0 != 6
    StrCpy $R6 "mal"
  ${Else}
    StrCpy $R1 0
    ${DoWhile} $R1 < 6
      StrCpy $R4 $OwnerPin 1 $R1
      StrCpy $R5 0
      StrCpy $R2 "mal"
      ${DoWhile} $R5 < 10
        StrCpy $R3 "0123456789" 1 $R5
        ${If} $R3 == $R4
          StrCpy $R2 "ok"
        ${EndIf}
        IntOp $R5 $R5 + 1
      ${Loop}
      ${If} $R2 != "ok"
        StrCpy $R6 "mal"
      ${EndIf}
      IntOp $R1 $R1 + 1
    ${Loop}
  ${EndIf}
  ${If} $R6 != "ok"
    StrCpy $R9 "El PIN del usuario dueño (OwnerPin) debe tener 6 dígitos."
    Call SilentAnswerFail
  ${EndIf}
FunctionEnd

Function CreateInstallerSession
  System::Call 'ole32::CoCreateGuid(g .r0) i .r1'
  ${If} $1 != 0
  ${OrIf} $0 == ""
    SetErrorLevel 3
    Abort
  ${EndIf}
  StrCpy $InstallerSession $0
FunctionEnd

Function TryRollbackUpdate
  ${If} $InstallerOwnsMutex == "1"
  ${AndIf} $UpdateMode == "actualizar"
  ${AndIf} $RollbackAttempted != "1"
  ${AndIf} $UpdatePrepared == "1"
    StrCpy $RollbackAttempted "1"
    ${If} ${FileExists} "$PLUGINSDIR\Rollback-FitStoreUpdate.ps1"
      nsExec::ExecToLog '"$PowerShellExe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\Rollback-FitStoreUpdate.ps1" -InstallDir "$INSTDIR" -InstallerSession "$InstallerSession"'
      Pop $0
      ${If} $0 == 0
        StrCpy $RollbackResult "correcto"
      ${Else}
        StrCpy $RollbackResult "fallido"
      ${EndIf}
    ${Else}
      StrCpy $RollbackResult "no-disponible"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInstFailed
  Call TryRollbackUpdate
FunctionEnd

Function OwnerPageCreate
  ${If} $UpdateMode != "nuevo"
    Abort
  ${EndIf}
  nsDialogs::Create 1018
  Pop $OwnerDialog
  ${If} $OwnerDialog == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 26u "Crea el usuario dueño. No hay contraseña de demostración: elige credenciales reales y guárdalas en un lugar seguro."
  ${NSD_CreateLabel} 0 35u 31% 12u "Nombre completo"
  ${NSD_CreateText} 33% 32u 67% 13u ""
  Pop $OwnerNameField
  ${NSD_CreateLabel} 0 57u 31% 12u "Correo"
  ${NSD_CreateText} 33% 54u 67% 13u ""
  Pop $OwnerEmailField
  ${NSD_CreateLabel} 0 79u 31% 12u "Contraseña"
  ${NSD_CreatePassword} 33% 76u 67% 13u ""
  Pop $OwnerPasswordField
  ${NSD_CreateLabel} 0 101u 31% 12u "Repetir contraseña"
  ${NSD_CreatePassword} 33% 98u 67% 13u ""
  Pop $OwnerConfirmField
  ${NSD_CreateLabel} 0 123u 31% 12u "PIN (6 dígitos)"
  ${NSD_CreatePassword} 33% 120u 35% 13u ""
  Pop $OwnerPinField
  ${NSD_AddStyle} $OwnerPinField ${ES_NUMBER}
  ${NSD_CreateLabel} 0 145u 100% 22u "La contraseña debe tener al menos 12 caracteres. El PIN se usa para autorizaciones rápidas en caja."
  nsDialogs::Show
FunctionEnd

Function OwnerPageLeave
  ${If} $UpdateMode != "nuevo"
    Return
  ${EndIf}
  ${NSD_GetText} $OwnerNameField $OwnerName
  ${NSD_GetText} $OwnerEmailField $OwnerEmail
  ${NSD_GetText} $OwnerPasswordField $OwnerPassword
  ${NSD_GetText} $OwnerConfirmField $OwnerConfirm
  ${NSD_GetText} $OwnerPinField $OwnerPin
  StrLen $0 $OwnerName
  ${If} $0 < 2
    MessageBox MB_ICONEXCLAMATION "Escribe el nombre completo."
    Abort
  ${EndIf}
  StrLen $0 $OwnerEmail
  ${If} $0 < 5
    MessageBox MB_ICONEXCLAMATION "Escribe un correo válido."
    Abort
  ${EndIf}
  StrLen $0 $OwnerPassword
  ${If} $0 < 12
    MessageBox MB_ICONEXCLAMATION "La contraseña debe tener al menos 12 caracteres."
    Abort
  ${EndIf}
  ${If} $OwnerPassword != $OwnerConfirm
    MessageBox MB_ICONEXCLAMATION "Las contraseñas no coinciden."
    Abort
  ${EndIf}
  StrLen $0 $OwnerPin
  ${If} $0 != 6
    MessageBox MB_ICONEXCLAMATION "El PIN debe tener 6 dígitos."
    Abort
  ${EndIf}
FunctionEnd

Function BackupPageCreate
  nsDialogs::Create 1018
  Pop $BackupDialog
  ${If} $BackupDialog == error
    Abort
  ${EndIf}
  ; El respaldo diario siempre queda en ProgramData (privado); no hay selector de destino.
  StrCpy $BackupPath ""
  ${NSD_CreateLabel} 0 0 100% 40u "El respaldo diario se guarda en esta PC, en $ProgramDataDir\FitStore POS\Backups. Se conservarán 30 días."
  ${NSD_CreateLabel} 0 48u 100% 40u "Esta copia NO sale de la laptop. Para tener una copia fuera (OneDrive o USB), configúrala aparte siguiendo la guía del instalador (sección «Respaldos automáticos»)."
  nsDialogs::Show
FunctionEnd

Section "Norexos" SecMain
  SetRegView 64
  SetShellVarContext all
  InitPluginsDir

  ${If} $UpdateMode == "actualizar"
    SetOutPath "$PLUGINSDIR"
    File /oname=FitStore.Common.ps1 "${PAYLOAD_DIR}\scripts\FitStore.Common.ps1"
    File /oname=Preflight-FitStore.ps1 "${PAYLOAD_DIR}\scripts\Preflight-FitStore.ps1"
    File /oname=Rollback-FitStoreUpdate.ps1 "${PAYLOAD_DIR}\scripts\Rollback-FitStoreUpdate.ps1"
    ; Rollback carga las definiciones de recuperacion desde su propio directorio.
    File /oname=Recover-FitStoreUpdate.ps1 "${PAYLOAD_DIR}\scripts\Recover-FitStoreUpdate.ps1"
    ; Preflight puede detener servicios o escribir el marcador antes de fallar.
    ; El rollback valida la sesion: habilitarlo ahora no autoriza marcadores viejos.
    StrCpy $UpdatePrepared "1"
    nsExec::ExecToLog '"$PowerShellExe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\Preflight-FitStore.ps1" -ExistingInstallDir "$INSTDIR" -ExpectedPostgresMajor "${POSTGRES_MAJOR}" -InstallerSession "$InstallerSession"'
    Pop $0
    ${If} $0 != 0
    MessageBox MB_ICONSTOP "No se pudo completar la preparación de la actualización. Se intentará recuperar la instalación anterior si existe una transacción válida de esta ejecución. Revisa el registro de FitStore." /SD IDOK
      SetErrorLevel 1
      Abort
    ${EndIf}
  ${EndIf}

  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD_DIR}\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  StrCpy $AnswerFile "$PLUGINSDIR\fitstore-respuesta.ini"
  FileOpen $0 $AnswerFile w
  FileClose $0
  nsExec::ExecToStack '"$SYSDIR\icacls.exe" "$AnswerFile" /inheritance:r /grant:r "*S-1-5-18:(F)" "*S-1-5-32-544:(F)"'
  Pop $1
  Pop $2
  ${If} $1 != 0
    MessageBox MB_ICONSTOP "No se pudo proteger el archivo temporal de credenciales. La instalación se canceló." /SD IDOK
    Delete $AnswerFile
    SetErrorLevel 1
    Abort
  ${EndIf}
  WriteINIStr $AnswerFile "Setup" "Mode" "$UpdateMode"
  WriteINIStr $AnswerFile "Setup" "OwnerName" "$OwnerName"
  WriteINIStr $AnswerFile "Setup" "OwnerEmail" "$OwnerEmail"
  WriteINIStr $AnswerFile "Setup" "OwnerPassword" "$OwnerPassword"
  WriteINIStr $AnswerFile "Setup" "OwnerPasswordConfirm" "$OwnerConfirm"
  WriteINIStr $AnswerFile "Setup" "OwnerPin" "$OwnerPin"
  WriteINIStr $AnswerFile "Setup" "BackupPath" "$BackupPath"

  nsExec::ExecToLog '"$PowerShellExe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\scripts\Install-FitStore.ps1" -InstallDir "$INSTDIR" -RespuestaPath "$AnswerFile" -Version "${VERSION}"'
  Pop $0
  Delete $AnswerFile
  StrCpy $OwnerPassword ""
  StrCpy $OwnerConfirm ""
  StrCpy $OwnerPin ""
  ${If} $0 != 0
    Call TryRollbackUpdate
    ${If} $RollbackResult == "correcto"
      MessageBox MB_ICONSTOP "La actualización no terminó. Se restauró y verificó automáticamente la versión anterior. Revisa: $ProgramDataDir\FitStore POS\logs\instalador.log" /SD IDOK
    ${ElseIf} $UpdateMode == "actualizar"
      MessageBox MB_ICONSTOP "La actualización no terminó y el rollback automático necesita revisión. No continúes usando la aplicación hasta revisar: $ProgramDataDir\FitStore POS\logs\instalador.log" /SD IDOK
    ${Else}
      MessageBox MB_ICONSTOP "La configuración de Norexos no terminó. Los datos existentes no se borraron. Revisa: $ProgramDataDir\FitStore POS\logs\instalador.log" /SD IDOK
    ${EndIf}
    SetErrorLevel 1
    Abort
  ${EndIf}

  WriteRegStr HKLM "${PRODUCT_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${PRODUCT_KEY}" "Version" "${VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\assets\fitstore.ico"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Function un.onInit
  StrCpy $InstallerOwnsMutex "0"
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Global\FitStorePOSInstaller") p .r9 ?e'
  Pop $0
  StrCpy $InstallerMutex $9
  ${If} $InstallerMutex == 0
    MessageBox MB_ICONSTOP "Windows no pudo crear el bloqueo exclusivo del desinstalador. No se modificó FitStore POS." /SD IDOK
    SetErrorLevel 3
    Abort
  ${ElseIf} $0 == 183
    MessageBox MB_ICONSTOP "Ya hay otra instalación, actualización o desinstalación de FitStore POS en curso. Espera a que termine antes de volver a intentarlo." /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
  StrCpy $InstallerOwnsMutex "1"
  SetRegView 64
  SetShellVarContext all
  ReadEnvStr $ProgramDataDir "ProgramData"
  StrCpy $PowerShellExe "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  StrCpy $PurgeData "0"
FunctionEnd

Section "Uninstall"
  ${If} $INSTDIR != "$PROGRAMFILES64\FitStore POS"
    MessageBox MB_ICONSTOP "La ruta de instalación no pasó la comprobación de seguridad. No se eliminó nada." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "Por seguridad, la base y los respaldos se conservarán. ¿Quieres solicitar también el borrado permanente de los datos locales? Los respaldos externos nunca se borran." /SD IDNO IDNO KeepData
  MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONEXCLAMATION "CONFIRMACIÓN FINAL: ¿borrar permanentemente la base local, configuración, certificados y respaldos guardados dentro de esta PC?" /SD IDNO IDNO KeepData
  StrCpy $PurgeData "1"
KeepData:
  ${If} $PurgeData == "1"
    nsExec::ExecToLog '"$PowerShellExe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\scripts\Uninstall-FitStore.ps1" -InstallDir "$INSTDIR" -PurgeData'
  ${Else}
    nsExec::ExecToLog '"$PowerShellExe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\scripts\Uninstall-FitStore.ps1" -InstallDir "$INSTDIR"'
  ${EndIf}
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "La desinstalación segura no terminó. No se eliminaron los archivos del programa." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
  DeleteRegKey HKLM "${PRODUCT_KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR"
SectionEnd
