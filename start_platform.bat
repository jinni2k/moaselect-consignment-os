@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ====================================================================
echo  모아셀렉트 (MOASELECT) 자율 위탁판매 커머스 및 마진 관제센터 실행
echo ====================================================================

if not exist "node_modules" (
  echo [1/3] 의존성 패키지 설치 중...
  call npm install
  if errorlevel 1 (
    echo 패키지 설치에 실패했습니다. Node.js 22 이상이 설치되어 있는지 확인하세요.
    pause
    exit /b 1
  )
)

if not exist "dist\client\index.html" (
  echo [2/3] 프론트엔드 및 백엔드 TypeScript 프로덕션 빌드 중...
  call npm run build
  if errorlevel 1 (
    echo 빌드에 실패했습니다.
    pause
    exit /b 1
  )
)

echo [3/3] 자율 위탁판매 플랫폼 서버 기동 (http://localhost:4000, 기본 브라우저 ego lite)
set "EGO_EXE=C:\Program Files\Citro Labs\ego lite\Application\ego.exe"
if exist "%EGO_EXE%" (
  start "" "%EGO_EXE%" "http://localhost:4000" "http://localhost:4000/admin"
) else (
  start "" "http://localhost:4000"
  start "" "http://localhost:4000/admin"
)
node dist\server\server\src\index.js
endlocal
