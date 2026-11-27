' Launch FlClash + Silent AirportManager background daemon (ASCII-only)
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)

WshShell.Run "wscript.exe //B """ & scriptDir & "\silent-start.vbs""", 0, False

flclashPath = "D:\FlClash\FlClash.exe"
If fso.FileExists(flclashPath) Then
    WshShell.Run """" & flclashPath & """", 1, False
End If
