@echo off
setlocal
title NVU - Windows Portatil
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-NVU.ps1"
if errorlevel 1 (
  echo.
  echo O NVU nao conseguiu iniciar.
  pause
)