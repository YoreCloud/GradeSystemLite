@echo off
rem ===========================================================================
rem  build.bat  --  GradeSystemLite (Chinese original, freshman edition)
rem
rem  Usage:
rem    build.bat          build bin\GradeSystemLite.exe        (full source)
rem    build.bat slim     build bin\GradeSystemLite-slim.exe   (slim source)
rem
rem  IMPORTANT: the source files are saved in GBK.
rem    * MSVC: do NOT add /utf-8, or every Chinese string literal
rem            turns into mojibake at compile time.
rem    * gcc : always pass -finput-charset=GBK -fexec-charset=GBK.
rem
rem  Toolchain: prefers MSVC (Visual Studio 2019+ / Build Tools);
rem             falls back to gcc (MinGW-w64) when MSVC is absent.
rem ===========================================================================
setlocal enabledelayedexpansion
set "ROOT=%~dp0"

set "SRCFILE=src\GradeSystemLite.c"
set "OUTEXE=bin\GradeSystemLite.exe"
set "OBJDIR=build\lite"
if /i "%~1"=="slim" (
  set "SRCFILE=src\GradeSystemLite-slim.c"
  set "OUTEXE=bin\GradeSystemLite-slim.exe"
  set "OBJDIR=build\slim"
)

cd /d "%ROOT%"
if not exist bin mkdir bin

rem ---- try MSVC first ----
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" set "VSWHERE=%ProgramFiles%\Microsoft Visual Studio\Installer\vswhere.exe"
set "VSHOME="
if exist "%VSWHERE%" (
  for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSHOME=%%i"
)

if defined VSHOME (
  set "MSVC="
  for /d %%i in ("!VSHOME!\VC\Tools\MSVC\*") do set "MSVC=%%i"
  set "SDKROOT="
  for %%r in ("%ProgramFiles(x86)%\Windows Kits\10" "%ProgramFiles%\Windows Kits\10" "D:\Windows Kits\10" "C:\Windows Kits\10") do (
    if exist "%%~r\Include" if not defined SDKROOT set "SDKROOT=%%~r"
  )
  if defined MSVC if defined SDKROOT (
    set "SDKVER="
    for /d %%i in ("!SDKROOT!\Include\*") do set "SDKVER=%%~nxi"
    set "PATH=!MSVC!\bin\Hostx64\x64;%PATH%"
    set "INCLUDE=!MSVC!\include;!SDKROOT!\Include\!SDKVER!\ucrt;!SDKROOT!\Include\!SDKVER!\shared;!SDKROOT!\Include\!SDKVER!\um;!SDKROOT!\Include\!SDKVER!\winrt"
    set "LIB=!MSVC!\lib\x64;!SDKROOT!\Lib\!SDKVER!\ucrt\x64;!SDKROOT!\Lib\!SDKVER!\um\x64"
    echo [*] MSVC   : !MSVC!
    echo [*] SDK    : !SDKROOT!\!SDKVER!
    echo [*] Source : !SRCFILE!  (GBK, no /utf-8^)
    if not exist "!OBJDIR!" mkdir "!OBJDIR!"
    echo [*] Compiling ...
    cl /nologo /W3 /O2 /MT /Fo!OBJDIR!\ !SRCFILE! /Fe:!OUTEXE! /link /SUBSYSTEM:CONSOLE
    if errorlevel 1 (
      echo [x] Build FAILED
      exit /b 1
    )
    echo [ok] !OUTEXE! built successfully.
    endlocal
    exit /b 0
  )
)

rem ---- fall back to gcc ----
where gcc >nul 2>nul
if errorlevel 1 (
  echo [x] Neither MSVC nor gcc found.
  echo     Install Visual Studio C++ Build Tools, or MinGW-w64 gcc.
  exit /b 1
)
echo [*] gcc    : using MinGW-w64 (MSVC not found^)
echo [*] Source : !SRCFILE!  (GBK charset flags^)
echo [*] Compiling ...
gcc -O2 -finput-charset=GBK -fexec-charset=GBK -o !OUTEXE! !SRCFILE! -lm
if errorlevel 1 (
  echo [x] Build FAILED
  exit /b 1
)
echo [ok] !OUTEXE! built successfully.
endlocal