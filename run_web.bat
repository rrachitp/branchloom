@echo off
rem Runs Branchloom in your browser (no Rust needed). Stories are kept in the browser's storage.
cd /d "%~dp0"
if not exist node_modules (
  echo Run setup.bat first.
  exit /b 1
)
start "" http://localhost:1420
call npm run dev
