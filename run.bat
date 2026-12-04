@echo off
rem Opens the Branchloom desktop app in development mode.
rem The first start compiles the Rust shell; later starts are fast.
cd /d "%~dp0"
if not exist node_modules (
  echo Run setup.bat first.
  exit /b 1
)
where cargo >nul 2>nul
if errorlevel 1 (
  echo Rust is not installed, so the desktop app cannot start. Opening the browser version instead.
  call run_web.bat
  exit /b
)
call npm run tauri dev
