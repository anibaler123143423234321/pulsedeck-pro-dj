@echo off
title PulseDeck Pro DJ
cd /d "%~dp0"

if exist "node_modules\electron" (
  echo Abriendo PulseDeck Pro (Electron)...
  call npm start
  exit /b 0
)

echo Iniciando PulseDeck Pro en ventana de escritorio...
start "" /b node server.js
timeout /t 1 /nobreak >nul

if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=http://127.0.0.1:48720 --window-size=1440,860
) else if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=http://127.0.0.1:48720 --window-size=1440,860
) else (
  start "" http://127.0.0.1:48720
)
