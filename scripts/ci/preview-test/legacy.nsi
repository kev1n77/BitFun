; A fork-only adapter for the 1.x supervisor's /S /UPDATE /D=... protocol.
; The original supervisor waits for exit, elevates as needed and relaunches.
Unicode true
Name "OpenBitFun 1.0.13 to Preview test"
OutFile "OpenBitFun-Desktop-2.0.0-preview-windows-x64-from-v1.exe"
RequestExecutionLevel user
SilentInstall silent
SetCompress off
!include "FileFunc.nsh"
!include "LogicLib.nsh"
Section
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} "$0" "/UPDATE" $1
  IfErrors invalid
  IfFileExists "$INSTDIR\openbitfun-desktop.exe" 0 invalid
  GetDLLVersion "$INSTDIR\openbitfun-desktop.exe" $2 $3
  IfErrors invalid
  IntOp $2 $2 >> 16
  IntCmp $2 1 install invalid invalid
  install:
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=preview.exe "OpenBitFun-Desktop-2.0.0-preview-windows-x64.exe"
  ClearErrors
  ExecWait '"$PLUGINSDIR\preview.exe" /SP- /CURRENTUSER /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR="$INSTDIR"' $4
  IfErrors invalid
  IntCmp $4 0 verify failed failed
  verify:
  IfFileExists "$INSTDIR\openbitfun-desktop.exe" 0 invalid
  IfFileExists "$INSTDIR\openbitfun-package.json" 0 invalid
  IfFileExists "$INSTDIR\nsh\bundle.nshc" 0 invalid
  IfFileExists "$INSTDIR\unins*.dat" 0 invalid
  SetErrorLevel 0
  Quit
  failed:
  SetErrorLevel $4
  Quit
  invalid:
  SetErrorLevel 87
  Quit
SectionEnd
