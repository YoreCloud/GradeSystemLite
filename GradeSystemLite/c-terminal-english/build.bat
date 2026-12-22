@echo off
rem ===========================================================================
rem  build.bat  --  build GradeSystemLite with MSVC (Windows)
rem
rem  Usage:
rem    build.bat          build bin\GradeSystemLite.exe        (full source)
rem    build.bat slim     build bin\GradeSystemLite-slim.exe   (slim source)
rem
rem  The English source is pure ASCII, so NO /utf-8 flag is needed.
rem  Requires Visual Studio 2019+ with the C++ desktop workload.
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
echo [*] Source : !SRCFILE!  (ASCII, no /utf-8)

cd /d "%ROOT%"
if not exist bin        mkdir bin
if not exist "!OBJDIR!" mkdir "!OBJDIR!"

echo [*] Compiling ...
cl /nologo /W3 /O2 /MT /Fo!OBJDIR!\ !SRCFILE! /Fe:!OUTEXE! /link /SUBSYSTEM:CONSOLE

if errorlevel 1 (
  echo [x] Build FAILED
  exit /b 1
)
echo [ok] !OUTEXE! built successfully.
endlocal