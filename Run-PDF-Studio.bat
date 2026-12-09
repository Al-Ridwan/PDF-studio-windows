@echo off
title PDF Studio - Offline Windows Desktop App
cd /d "%~dp0"
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [!] Node.js is required for first-time setup: https://nodejs.org
    pause
    exit /b 1
)
if not exist "node_modules\electron" (
    echo [*] Installing local offline PDF engine...
    call npm install
)
call npm start
