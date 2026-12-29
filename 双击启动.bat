@echo off
chcp 65001 >nul
setlocal

pushd "%~dp0" >nul 2>&1
set "ROOT=%CD%"
set "PORT=8000"
set "URL=http://127.0.0.1:%PORT%"

if not exist "backend\app\main.py" goto notunzipped

:: 若服务已在运行，直接打开桌面窗口
curl -fsS -o nul "%URL%/api/health" >nul 2>&1 && goto open

:: 优先使用项目自带虚拟环境
set "PY=%ROOT%\backend\.venv\Scripts\python.exe"
if exist "%PY%" (
    "%PY%" -c "import fastapi, uvicorn, sqlalchemy, pydantic, multipart, httpx, PIL, docx, edge_tts, dotenv" >nul 2>&1 && goto run
)

:: 探测系统可用 Python（避开 Windows 应用商店空占位符）
set "SYS_PY="
for %%P in (
    "%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
    "%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
    "%LOCALAPPDATA%\Programs\Python\Python310\python.exe"
    "C:\Python312\python.exe"
    "C:\Python311\python.exe"
    "C:\Python310\python.exe"
) do (
    if not defined SYS_PY if exist "%%~P" set "SYS_PY=%%~P"
)
if not defined SYS_PY (
    for /f "delims=" %%I in ('where python 2^>nul') do (
        echo "%%I" | findstr /i "WindowsApps" >nul || (
            if not defined SYS_PY set "SYS_PY=%%I"
        )
    )
)
if not defined SYS_PY goto nopython

echo 首次启动或依赖未完整安装，正在准备 Python 虚拟环境，请稍候...
if not exist "%PY%" (
    "%SYS_PY%" -m venv "%ROOT%\backend\.venv" || goto fail
)
"%PY%" -m pip install -r "%ROOT%\backend\requirements.txt" || goto fail

:run
echo 正在启动星幕工坊（端口 %PORT%）...
start "星幕工坊服务" /min /d "%ROOT%\backend" cmd /k ""%PY%" -m uvicorn app.main:app --host 127.0.0.1 --port %PORT%"

set /a N=0
:wait
curl -fsS -o nul "%URL%/api/health" >nul 2>&1 && goto open
set /a N+=1
if %N% GEQ 60 goto fail
timeout /t 1 /nobreak >nul
goto wait

:open
set "APP_PROFILE=%ROOT%\backend\data\_client_profile"
if not exist "%APP_PROFILE%" mkdir "%APP_PROFILE%" >nul 2>&1
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --user-data-dir="%APP_PROFILE%" --app="%URL%/?v=2.3.0" --new-window >nul 2>&1
) else if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --user-data-dir="%APP_PROFILE%" --app="%URL%/?v=2.3.0" --new-window >nul 2>&1
) else (
    start "" msedge --user-data-dir="%APP_PROFILE%" --app="%URL%/?v=2.3.0" --new-window >nul 2>&1 || start "" "%URL%/?v=2.3.0"
)
popd >nul 2>&1
exit /b 0

:notunzipped
echo 未在当前目录找到程序主文件 backend\app\main.py
echo 当前运行目录：%CD%
echo.
echo 请确认：
echo 1. 先右键压缩包选择“全部解压缩”，不要在压缩包预览窗口中直接双击；
echo 2. 不要把“双击启动.bat”单独拖到桌面，需与 backend / frontend 文件夹放在同一目录内。
echo.
pause
popd >nul 2>&1
exit /b 1

:nopython
echo 未检测到可用的 Python 3.10+ 环境，请先从官网安装 Python（勾选 Add Python to PATH）后再试。
pause
popd >nul 2>&1
exit /b 1

:fail
echo 启动失败，请查看任务栏中“星幕工坊服务”窗口内的具体报错信息。
pause
popd >nul 2>&1
exit /b 1
