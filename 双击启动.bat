@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

set "ROOT=%~dp0"
set "PORT=8000"
set "URL=http://127.0.0.1:%PORT%"

if not exist "%ROOT%backend\app\main.py" goto notunzipped

:: 若服务已在运行，直接打开窗口
curl -fsS -o nul "%URL%/api/health" >nul 2>&1 && goto open

:: 优先使用项目自带虚拟环境
set "PY=%ROOT%backend\.venv\Scripts\python.exe"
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
    if not defined SYS_PY if exist %%~P set "SYS_PY=%%~P"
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
    "%SYS_PY%" -m venv "%ROOT%backend\.venv" || goto fail
)
"%PY%" -m pip install -r "%ROOT%backend\requirements.txt" || goto fail

:run
echo 正在启动 AI 独立画布工作台（端口 %PORT%）...
start "AI独立画布服务" /min /d "%ROOT%backend" cmd /k ""%PY%" -m uvicorn app.main:app --host 127.0.0.1 --port %PORT%"

set /a N=0
:wait
curl -fsS -o nul "%URL%/api/health" >nul 2>&1 && goto open
set /a N+=1
if %N% GEQ 60 goto fail
timeout /t 1 /nobreak >nul
goto wait

:open
start "" msedge --app=%URL% >nul 2>&1 || start "" %URL%
exit /b 0

:notunzipped
echo 请先右键压缩包选择“全部解压缩”，再进入解压后的文件夹双击本文件。
pause
exit /b 1

:nopython
echo 未检测到可用的 Python 3.10+ 环境，请先从官网安装 Python（勾选 Add Python to PATH）后再试。
pause
exit /b 1

:fail
echo 启动失败，请查看任务栏中“AI独立画布服务”窗口内的具体报错信息。
pause
exit /b 1
