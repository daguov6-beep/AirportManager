@echo off
chcp 65001 >nul
echo 正在停止后台运行的 AirportManager (端口 25599)...
set "FOUND=0"
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /C:":25599 " ^| findstr /C:"LISTENING"') do (
    taskkill /F /PID %%a >nul 2>&1
    set "FOUND=1"
)
if "%FOUND%"=="1" (
    echo [完成] 已安全停止 AirportManager。
) else (
    echo [提示] 当前没有正在运行的 AirportManager 服务。
)
timeout /t 2 /nobreak >nul
