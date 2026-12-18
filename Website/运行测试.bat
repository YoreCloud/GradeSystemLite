@echo off
rem 运行核心逻辑自动化测试（需要 Node.js；与 C 程序参考输出逐项对照）
where node >nul 2>nul
if errorlevel 1 (
  echo [x] 未找到 Node.js，请先安装：https://nodejs.org/
  pause
  exit /b 1
)
node "%~dp0tests\core.test.js"
echo.
pause