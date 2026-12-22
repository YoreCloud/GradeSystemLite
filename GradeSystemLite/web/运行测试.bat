@echo off
chcp 65001 >nul
setlocal
where node >nul 2>nul
if errorlevel 1 (
  echo [x] Node.js not found. Please install from https://nodejs.org/ first.
  pause
  exit /b 1
)
echo === 1/3  Core regression tests (C v1.1 reference parity) ===
node "%~dp0tests\core.test.js"
if errorlevel 1 goto fail
echo.
echo === 2/3  v0.0.2 new core tests ===
node "%~dp0tests\v002.test.js"
if errorlevel 1 goto fail
echo.
echo === 3/3  UI smoke tests (optional, needs jsdom; skipped if not installed) ===
node "%~dp0tests\ui.test.js"
if errorlevel 1 goto fail
echo.
echo All test suites finished.
pause
exit /b 0
:fail
echo.
echo [!] Some tests failed. See details above.
pause
exit /b 1
