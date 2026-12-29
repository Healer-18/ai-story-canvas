@echo off
chcp 65001 >nul
setlocal
pushd "%~dp0" >nul 2>&1
set "ROOT=%CD%"

if not exist "%ROOT%\启动星幕工坊.vbs" (
    echo 未找到 启动星幕工坊.vbs，请先完整解压缩后再运行本脚本。
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $lnk = $ws.CreateShortcut((Join-Path $desk '星幕工坊.lnk')); $lnk.TargetPath = (Join-Path $env:WINDIR 'System32\wscript.exe'); $lnk.Arguments = '//nologo \"' + '%ROOT%\启动星幕工坊.vbs' + '\"'; $lnk.WorkingDirectory = '%ROOT%'; if (Test-Path '%ROOT%\星幕工坊.ico') { $lnk.IconLocation = '%ROOT%\星幕工坊.ico' }; $lnk.Description = '星幕工坊 · AI 短剧与双模画布创作工作台（无黑框静默启动）'; $lnk.Save()"

if errorlevel 1 (
    echo 创建桌面快捷方式失败。
) else (
    echo 已在桌面创建无黑框版「星幕工坊」快捷图标！以后双击即可静默打开客户端窗口。
)
echo.
pause
popd >nul 2>&1
exit /b 0
