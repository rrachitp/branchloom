@echo off
setlocal
rem ---------------------------------------------------------------------------
rem  Branchloom - one-time setup. Installs everything needed to run the app.
rem  Needs: Node.js 20.19+ and Rust (with the MSVC C++ build tools).
rem ---------------------------------------------------------------------------
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [X] Node.js was not found.
  echo     Install it with:  winget install OpenJS.NodeJS.LTS
  echo     then close and reopen this window and run setup.bat again.
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do set NODEV=%%v
node -e "const [a,b]=process.versions.node.split('.').map(Number);const c=+process.versions.node.split('.')[2];process.exit(a>24||(a===24&&b>=15)||(a===22&&(b>22||(b===22&&c>=2)))?0:1)"
if errorlevel 1 (
  echo [X] Node.js %NODEV% is too old. Branchloom needs Node.js 22.22.2+ or 24.15+ (LTS).
  echo     Update it with:  winget upgrade OpenJS.NodeJS.LTS
  exit /b 1
)
echo [OK] Node.js %NODEV%

where cargo >nul 2>nul
if errorlevel 1 (
  echo [!] Rust was not found. The desktop app needs it; the browser version does not.
  echo     Install Rust:            winget install Rustlang.Rustup
  echo     Install C++ build tools: winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  echo     Then reopen this window and run setup.bat again.
  echo     Meanwhile you can use run_web.bat to try Branchloom in your browser.
  set NORUST=1
) else (
  for /f "delims=" %%v in ('cargo --version') do echo [OK] %%v
)

echo.
echo Installing JavaScript packages (npm ci)...
call npm ci
if errorlevel 1 (
  echo [X] npm ci failed. Check your internet connection and try again.
  exit /b 1
)

if not defined NORUST (
  echo.
  echo Downloading Rust packages ^(first time only, a few minutes^)...
  pushd src-tauri
  cargo fetch
  if errorlevel 1 (
    popd
    echo [X] cargo fetch failed.
    exit /b 1
  )
  popd
)

echo.
echo Setup complete.
echo   run.bat        opens the desktop app (the first start compiles it, which takes a few minutes)
echo   run_web.bat    opens the browser version
echo   build_exe.bat  builds a Windows installer
endlocal
