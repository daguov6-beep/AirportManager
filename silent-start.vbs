' Silent launcher for AirportManager (ASCII-only for Windows WSH compatibility)
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)

isRunning = WshShell.Run("cmd.exe /c netstat -ano | findstr /C"":25599 "" | findstr /C:""LISTENING""", 0, True)

If isRunning <> 0 Then
    WshShell.CurrentDirectory = scriptDir
    portableNode = scriptDir & "\runtime\node.exe"
    If fso.FileExists(portableNode) Then
        nodeExe = portableNode
    ElseIf fso.FileExists("D:\node.js\node.exe") Then
        nodeExe = "D:\node.js\node.exe"
    Else
        nodeExe = "node.exe"
    End If
    WshShell.Run """" & nodeExe & """ """ & scriptDir & "\server.mjs""", 0, False
End If
