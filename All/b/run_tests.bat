@echo off
chcp 936 >nul
cd /d "%~dp0"

gcc -std=c11 -O2 -Wall -Wextra -Wpedantic -Werror ^
    -finput-charset=GBK -fexec-charset=GBK ^
    tests\test_data.c src\data.c -o tests\test_data.exe

if errorlevel 1 (
    echo Test build failed.
    pause
    exit /b 1
)

cd tests
test_data.exe
cd ..
pause
