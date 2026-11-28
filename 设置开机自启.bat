@echo off
chcp 65001 >nul
set "REG_KEY=HKCU\Software\Microsoft\Windows\CurrentVersion\Run"
set "REG_NAME=AirportManagerAutoStart"
set "VBS_PATH=%~dp0silent-start.vbs"

reg query "%REG_KEY%" /v "%REG_NAME%" >nul 2>&1
if %errorlevel%==0 (
    echo 当前状态：已开启开机静默自启
    echo.
    choice /c YN /m "是否要【取消】开机自启？(Y=取消 / N=保持开启)"
    if errorlevel 2 goto end_keep
    reg delete "%REG_KEY%" /v "%REG_NAME%" /f >nul
    echo [完成] 已取消开机自启。
    goto done
) else (
    reg add "%REG_KEY%" /v "%REG_NAME%" /t REG_SZ /d "wscript.exe //B \"%VBS_PATH%\"" /f >nul
    echo [完成] 已设置开机静默自启！
    echo 下次电脑开机后会自动在后台运行，客户端永不断链。
    goto done
)

:end_keep
echo [提示] 保持开机自启不变。

:done
echo.
pause
