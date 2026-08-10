@echo off
chcp 65001 >nul
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo 未检测到 Node.js / npm，请先安装 Node.js 20 或更高版本。
  echo 下载地址：https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo 首次运行，正在安装软件依赖，请稍候...
  call npm install
  if errorlevel 1 (
    echo 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

echo 正在启动自媒体账号管家...
call npm start
if errorlevel 1 (
  echo 软件启动失败，请保留本窗口中的错误信息。
  pause
  exit /b 1
)
