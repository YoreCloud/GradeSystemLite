@echo off
chcp 936 >nul
cd /d "%~dp0"

echo Building Student Score Management System...
gcc -std=c11 -O2 -Wall -Wextra -Wpedantic -Werror ^
    -static -s -finput-charset=GBK -fexec-charset=GBK ^
    src\main.c src\data.c -o 学生成绩管理系统.exe

if errorlevel 1 (
    echo.
    echo Build failed.
    pause
    exit /b 1
)

echo.
echo Build succeeded: 学生成绩管理系统.exe
pause
