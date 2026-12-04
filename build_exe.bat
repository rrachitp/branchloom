@echo off
rem Builds a release version: an installer in src-tauri\target\release\bundle\nsis
rem and the app itself at src-tauri\target\release\branchloom.exe
cd /d "%~dp0"
call npm run tauri build
if errorlevel 1 exit /b 1
echo.
echo Done. Installer: src-tauri\target\release\bundle\nsis\
explorer src-tauri\target\release\bundle\nsis
