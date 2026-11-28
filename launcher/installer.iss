#ifndef MyAppVersion
  #define MyAppVersion "1.5.0"
#endif

[Setup]
AppId={{8AB5511F-65DF-4C6C-AFC0-DEEA584EAAE6}
AppName=AirportManager 机场聚合管家
AppVersion={#MyAppVersion}
AppPublisher=AirportManager Open Source
AppPublisherURL=https://github.com/daguov6-beep/AirportManager
DefaultDirName={localappdata}\AirportManager
DefaultGroupName=AirportManager
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist\installer
OutputBaseFilename=AirportManager-v{#MyAppVersion}-Setup
SetupIconFile=app.ico
UninstallDisplayIcon={app}\AirportManager.exe
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
CloseApplications=no
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a Desktop shortcut (创建桌面快捷方式)"; GroupDescription: "Additional options:"
Name: "autostart"; Description: "Start automatically when Windows starts (开机自动静默启动)"; GroupDescription: "Additional options:"; Flags: unchecked

[Files]
Source: "..\dist\portable\AirportManager\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\AirportManager"; Filename: "{app}\AirportManager.exe"
Name: "{autodesktop}\AirportManager"; Filename: "{app}\AirportManager.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "AirportManagerApp"; ValueData: """{app}\AirportManager.exe"" --silent"; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\AirportManager.exe"; Description: "Launch AirportManager now (立即启动机场管家)"; Flags: nowait postinstall skipifsilent

[Code]
procedure StopRunningAirportManager();
var
  ResultCode: Integer;
begin
  // 在覆盖文件前自动优雅停止旧版托盘程序和占用 25599 端口的 node.exe，彻底消除 "unable to close applications" 弹窗！
  Exec('taskkill.exe', '/F /IM AirportManager.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('cmd.exe', '/C for /f "tokens=5" %a in (''netstat -ano ^| findstr /C:":25599 " ^| findstr /C:"LISTENING"'') do taskkill /F /PID %a', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(400);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopRunningAirportManager();
  Result := '';
end;

function InitializeUninstall(): Boolean;
begin
  StopRunningAirportManager();
  Result := True;
end;
