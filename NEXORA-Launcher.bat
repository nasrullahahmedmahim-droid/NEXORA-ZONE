@echo off
setlocal
cd /d "%~dp0"
start "NEXORA Launcher" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-NEXORA.ps1"
endlocal
