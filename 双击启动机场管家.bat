@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   AirportManager 正在后台静默启动...
echo   首次启动约需 1-2 秒，浏览器将自动打开面板
echo ============================================

wscript.exe //B "%~dp0silent-start.vbs"

set /a tries=0
:wait_loop
netstat -ano | findstr /C:":25599 " | findstr /C:"LISTENING" >nul 2>&1
if %errorlevel%==0 goto open_ui
set /a tries+=1
if %tries% GEQ 12 goto open_ui
timeout /t 1 /nobreak >nul
goto wait_loop

:open_ui
start "" "http://127.0.0.1:25599"
exit /b 0
