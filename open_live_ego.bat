@echo off
setlocal
set "EGO_EXE=C:\Program Files\Citro Labs\ego lite\Application\ego.exe"
set "STORE_URL=https://moaselect-consignment-os.pages.dev"
set "ADMIN_URL=https://moaselect-consignment-os.pages.dev/admin"

echo [MOASELECT] Opening live store and admin console in ego (lite)...
if exist "%EGO_EXE%" (
  start "" "%EGO_EXE%" --single-argument "%STORE_URL%"
  timeout /t 2 /nobreak >nul
  start "" "%EGO_EXE%" --single-argument "%ADMIN_URL%"
) else (
  start "" "%STORE_URL%"
  start "" "%ADMIN_URL%"
)
endlocal
