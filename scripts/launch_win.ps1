param(
  [string]$Root = (Split-Path -Parent $PSScriptRoot),
  [int]$Port = 8000,
  [string]$Version = "3.1.0"
)

$ErrorActionPreference = "SilentlyContinue"
Add-Type -AssemblyName PresentationFramework | Out-Null

function Show-Err([string]$Msg) {
  [System.Windows.MessageBox]::Show($Msg, "星幕工坊", [System.Windows.MessageBoxButton]::OK, [System.Windows.MessageBoxImage]::Warning) | Out-Null
}

function Test-Health([string]$BaseUrl) {
  try {
    $r = Invoke-WebRequest -Uri "$BaseUrl/api/health" -TimeoutSec 2 -UseBasicParsing
    return ($r.StatusCode -eq 200)
  } catch {
    return $false
  }
}

$url = "http://127.0.0.1:$Port"
$mainPy = Join-Path $Root "backend\app\main.py"
if (-not (Test-Path $mainPy)) {
  Show-Err "未找到主程序文件 backend\app\main.py。`n`n请先右键压缩包选择“全部解压缩”，再进入解压后的文件夹双击「启动星幕工坊.vbs」。"
  exit 1
}

$logDir = Join-Path $Root "backend\data\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$startupLog = Join-Path $logDir "startup.log"
$serverOutLog = Join-Path $logDir "server.out.log"
$serverErrLog = Join-Path $logDir "server.err.log"

if (-not (Test-Health $url)) {
  $venvDir = Join-Path $Root "backend\.venv"
  $py = Join-Path $venvDir "Scripts\python.exe"
  $pyw = Join-Path $venvDir "Scripts\pythonw.exe"
  $backendDir = Join-Path $Root "backend"
  $reqFile = Join-Path $backendDir "requirements.txt"

  $depsOk = $false
  if (Test-Path $py) {
    & $py -c "import fastapi, uvicorn, sqlalchemy, pydantic, multipart, httpx, PIL, docx, edge_tts, dotenv" *> $null
    if ($LASTEXITCODE -eq 0) { $depsOk = $true }
  }

  if (-not $depsOk) {
    $sysCandidates = @(
      "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe",
      "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe",
      "$env:LOCALAPPDATA\Programs\Python\Python310\python.exe",
      "C:\Python312\python.exe",
      "C:\Python311\python.exe",
      "C:\Python310\python.exe"
    )
    $sysPy = $null
    foreach ($c in $sysCandidates) {
      if (Test-Path $c) { $sysPy = $c; break }
    }
    if (-not $sysPy) {
      $found = (where.exe python 2>$null) | Where-Object { $_ -notmatch "WindowsApps" } | Select-Object -First 1
      if ($found) { $sysPy = $found }
    }
    if (-not $sysPy) {
      Show-Err "未检测到可用的 Python 3.10+ 环境。`n`n请先从 python.org 安装 Python（勾选 Add Python to PATH），再重新双击启动。"
      exit 1
    }

    if (-not (Test-Path $py)) {
      & $sysPy -m venv $venvDir *> $startupLog
      if (-not (Test-Path $py)) {
        Show-Err "初始化本地环境失败，请查看日志：$startupLog"
        exit 1
      }
    }
    & $py -m pip install -r $reqFile *>> $startupLog
    if ($LASTEXITCODE -ne 0) {
      Show-Err "安装依赖失败，请检查网络或查看日志：$startupLog"
      exit 1
    }
  }

  $runner = if (Test-Path $pyw) { $pyw } else { $py }
  Start-Process -FilePath $runner `
    -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$Port") `
    -WorkingDirectory $backendDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $serverOutLog `
    -RedirectStandardError $serverErrLog

  $ready = $false
  for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Health $url) { $ready = $true; break }
  }
  if (-not $ready) {
    Show-Err "星幕工坊后台启动超时，请查看日志：$serverErrLog"
    exit 1
  }
}

$profileDir = Join-Path $Root "backend\data\_client_profile"
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null
$appUrl = "$url/?v=$Version"

$browsers = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
)
$launched = $false
foreach ($b in $browsers) {
  if ($b -and (Test-Path $b)) {
    Start-Process -FilePath $b -ArgumentList @(
      "--user-data-dir=$profileDir",
      "--no-first-run",
      "--no-default-browser-check",
      "--start-maximized",
      "--app=$appUrl",
      "--new-window"
    )
    $launched = $true
    break
  }
}
if (-not $launched) {
  Start-Process $appUrl
}

# 强制为独立客户端窗口启用 Windows 原生沉浸深色标题栏，彻底消除刺眼白条
try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class XingMuDwm {
  [DllImport("dwmapi.dll")]
  public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
}
"@ -ErrorAction SilentlyContinue
  $dark = 1
  $captionColor = 0x0013100E # BGR 对应 #0E1013
  for ($w = 0; $w -lt 16; $w++) {
    Start-Sleep -Milliseconds 350
    $wins = Get-Process -Name msedge,chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*星幕工坊*" }
    if ($wins) {
      foreach ($win in $wins) {
        [XingMuDwm]::DwmSetWindowAttribute($win.MainWindowHandle, 20, [ref]$dark, 4) | Out-Null
        [XingMuDwm]::DwmSetWindowAttribute($win.MainWindowHandle, 35, [ref]$captionColor, 4) | Out-Null
      }
      break
    }
  }
} catch {}
