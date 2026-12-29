Option Explicit
Dim shell, cmd, msg, title
Set shell = CreateObject("WScript.Shell")
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""$conns = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue; if ($conns) { $conns | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue } }"""
shell.Run cmd, 0, True
title = ChrW(26143) & ChrW(24149) & ChrW(24037) & ChrW(22346)
msg = title & ChrW(21518) & ChrW(21488) & ChrW(26381) & ChrW(21153) & ChrW(24050) & ChrW(23433) & ChrW(20840) & ChrW(20572) & ChrW(27490) & ChrW(12290)
MsgBox msg, 64, title
