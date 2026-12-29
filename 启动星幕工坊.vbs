Option Explicit
Dim fso, shell, root, psScript, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = root & "\scripts\launch_win.ps1"
If Not fso.FileExists(psScript) Then
  MsgBox "Missing scripts\launch_win.ps1. Please unzip all files first.", 48, "XingMu Studio"
  WScript.Quit 1
End If
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psScript & """ -Root """ & root & """"
shell.Run cmd, 0, False
