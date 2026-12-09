@echo off
title Build Standalone PDF Studio.exe for Windows
cd /d "%~dp0"
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [!] Node.js is required to build the .exe: https://nodejs.org
    pause
    exit /b 1
)
if not exist "node_modules\electron-builder" (
    echo [*] Installing dependencies...
    call npm install
    if %ERRORLEVEL% NEQ 0 (
        pause
        exit /b 1
    )
)
echo [*] Building standalone portable Windows .exe in dist\ ...
call npm run build:win
if %ERRORLEVEL% EQU 0 (
    echo [OK] Build complete! Your standalone .exe is inside the "dist" folder.
    explorer "%~dp0dist"
) else (
    echo [!] Build failed. See errors above.
)
pause
