#ifndef MyAppVersion
  #define MyAppVersion "1.3.0"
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
CloseApplications=yes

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
