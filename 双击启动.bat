@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
if exist "%ROOT%启动星幕工坊.vbs" (
    start "" wscript.exe //nologo "%ROOT%启动星幕工坊.vbs"
    exit /b 0
)
echo 未找到 启动星幕工坊.vbs，请确认已右键压缩包选择“全部解压缩”后再双击运行。
pause
exit /b 1
