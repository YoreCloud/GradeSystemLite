@echo off
rem ===========================================================================
rem  build_slim.bat  --  build the freshman-version single-file program
rem
rem  IMPORTANT: GradeSystemLite.c is saved in GBK.
rem             Do NOT add /utf-8 here, or every Chinese string literal
rem             turns into mojibake at compile time.
rem ===========================================================================
setlocal enabledelayedexpansion
set "ROOT=%~dp0"

set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" set "VSWHERE=%ProgramFiles%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" (
  echo [x] vswhere.exe not found. Please install Visual Studio C++ Build Tools.
  exit /b 1
)

set "VSHOME="
for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSHOME=%%i"
if not defined VSHOME (
  echo [x] MSVC toolchain not found.
  exit /b 1
)

set "MSVC="
for /d %%i in ("!VSHOME!\VC\Tools\MSVC\*") do set "MSVC=%%i"
if not defined MSVC (
  echo [x] MSVC directory not found.
  exit /b 1
)

rem ---- locate Windows 10/11 SDK ----
set "SDKROOT="
for %%r in ("%ProgramFiles(x86)%\Windows Kits\10" "%ProgramFiles%\Windows Kits\10" "D:\Windows Kits\10" "C:\Windows Kits\10") do (
  if exist "%%~r\Include" if not defined SDKROOT set "SDKROOT=%%~r"
)
if not defined SDKROOT (
  echo [x] Windows SDK not found.
  exit /b 1
)
set "SDKVER="
for /d %%i in ("!SDKROOT!\Include\*") do set "SDKVER=%%~nxi"

set "PATH=!MSVC!\bin\Hostx64\x64;%PATH%"
set "INCLUDE=!MSVC!\include;!SDKROOT!\Include\!SDKVER!\ucrt;!SDKROOT!\Include\!SDKVER!\shared;!SDKROOT!\Include\!SDKVER!\um;!SDKROOT!\Include\!SDKVER!\winrt"
set "LIB=!MSVC!\lib\x64;!SDKROOT!\Lib\!SDKVER!\ucrt\x64;!SDKROOT!\Lib\!SDKVER!\um\x64"

echo [*] MSVC   : !MSVC!
echo [*] SDK    : !SDKROOT!\!SDKVER!
echo [*] Source : src-lite\GradeSystemLite-slim.c  (GBK, no /utf-8)

cd /d "%ROOT%"
if not exist bin       mkdir bin
if not exist build     mkdir build
if not exist build\slim mkdir build\slim

echo [*] Compiling ...
cl /nologo /W3 /O2 /MT /Fobuild\slim\ src-lite\GradeSystemLite-slim.c /Fe:bin\GradeSystemLite-slim.exe /link /SUBSYSTEM:CONSOLE

if errorlevel 1 (
  echo [x] Build FAILED
  exit /b 1
)
echo [ok] bin\GradeSystemLite-slim.exe built successfully.
endlocal
