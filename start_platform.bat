@echo off
setlocal
cd /d "%~dp0"

echo ====================================================================
echo  MOASELECT Autonomous Consignment Commerce OS (Local Launcher)
echo ====================================================================

if not exist "node_modules" (
  echo [1/3] Installing npm dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check Node.js 22+ installation.
    pause
    exit /b 1
  )
)

if not exist "dist\client\index.html" (
  echo [2/3] Building TypeScript frontend and backend...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

echo [3/3] Starting server on http://localhost:4000 with ego (lite)...
set "EGO_EXE=C:\Program Files\Citro Labs\ego lite\Application\ego.exe"
if exist "%EGO_EXE%" (
  start "" "%EGO_EXE%" --single-argument "http://localhost:4000"
  timeout /t 2 /nobreak >nul
  start "" "%EGO_EXE%" --single-argument "http://localhost:4000/admin"
) else (
  start "" "http://localhost:4000"
  start "" "http://localhost:4000/admin"
)
node dist\server\server\src\index.js
endlocal
