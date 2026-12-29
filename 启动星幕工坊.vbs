Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = root & "\scripts\launch_win.ps1"
If Not fso.FileExists(psScript) Then
  MsgBox "未找到启动脚本 scripts\launch_win.ps1，请确认已完整解压缩。", 48, "星幕工坊"
  WScript.Quit 1
End If
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psScript & """ -Root """ & root & """"
shell.Run cmd, 0, False
