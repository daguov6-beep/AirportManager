@echo off
chcp 65001 >nul
cd /d "%~dp0"
wscript.exe //B "%~dp0silent-start.vbs"
timeout /t 1 /nobreak >nul
start "" "http://127.0.0.1:25599"
