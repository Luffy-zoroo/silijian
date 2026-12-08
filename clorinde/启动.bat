@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 克洛琳德 Bridge
echo.
echo   正在启动... 浏览器会自动打开
echo   关闭这个窗口即停止服务
echo.
python server.py
if errorlevel 1 (
  echo.
  echo [错误] 启动失败。请确认已安装 Python 并加入 PATH。
  pause
)
