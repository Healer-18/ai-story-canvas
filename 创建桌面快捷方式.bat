@echo off
chcp 65001 >nul
setlocal
pushd "%~dp0" >nul 2>&1
set "ROOT=%CD%"

if not exist "%ROOT%\双击启动.bat" (
    echo 未找到 双击启动.bat，请先完整解压缩后再运行本脚本。
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $lnk = $ws.CreateShortcut((Join-Path $desk '星幕工坊.lnk')); $lnk.TargetPath = '%ROOT%\双击启动.bat'; $lnk.WorkingDirectory = '%ROOT%'; if (Test-Path '%ROOT%\星幕工坊.ico') { $lnk.IconLocation = '%ROOT%\星幕工坊.ico' }; $lnk.Description = '星幕工坊 · AI 短剧与节点画布创作工作台'; $lnk.Save()"

if errorlevel 1 (
    echo 创建桌面快捷方式失败，请手动右键“双击启动.bat”选择“发送到 -> 桌面快捷方式”。
) else (
    echo 已在桌面创建「星幕工坊」快捷图标！以后直接双击桌面图标即可启动客户端。
)
echo.
pause
popd >nul 2>&1
exit /b 0
