@echo off
chcp 65001 >nul
setlocal
set "EGO_EXE=C:\Program Files\Citro Labs\ego lite\Application\ego.exe"
set "STORE_URL=https://moaselect-consignment-os.pages.dev"
set "ADMIN_URL=https://moaselect-consignment-os.pages.dev/admin"

echo 모아셀렉트 온라인 운영 사이트를 ego (lite) 브라우저로 실행합니다.
if exist "%EGO_EXE%" (
  start "" "%EGO_EXE%" "%STORE_URL%" "%ADMIN_URL%"
) else (
  start "" "%STORE_URL%"
  start "" "%ADMIN_URL%"
)
endlocal
