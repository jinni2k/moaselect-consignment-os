param(
  [ValidateSet("cloudflare", "firebase", "both")]
  [string]$Target = "cloudflare",

  [string]$ApiBaseUrl = "",
  [string]$CloudflareProjectName = "moaselect-consignment-os",
  [string]$FirebaseProjectId = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $RepoRoot

if ($ApiBaseUrl) {
  $env:VITE_API_BASE_URL = $ApiBaseUrl.TrimEnd("/")
  Write-Host "[1/2] 프론트엔드 빌드 (연결 백엔드 API: $($env:VITE_API_BASE_URL))" -ForegroundColor Cyan
} else {
  Remove-Item Env:VITE_API_BASE_URL -ErrorAction SilentlyContinue
  Write-Host "[1/2] 프론트엔드 빌드 (단독 정적 호스팅 모드 / Standalone Engine 활성)" -ForegroundColor Cyan
}

npm run build:client
if ($LASTEXITCODE -ne 0) {
  Write-Error "프론트엔드 빌드에 실패했습니다."
}

if ($Target -eq "cloudflare" -or $Target -eq "both") {
  Write-Host "[2/2] Cloudflare Pages 배포 ($CloudflareProjectName)..." -ForegroundColor Cyan
  npx --yes wrangler pages deploy dist/client --project-name=$CloudflareProjectName
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Cloudflare Pages 배포에 실패했습니다. 'npx wrangler login' 인증 상태를 확인하세요."
  }
}

if ($Target -eq "firebase" -or $Target -eq "both") {
  Write-Host "[2/2] Firebase Hosting 배포..." -ForegroundColor Cyan
  $fbArgs = @("--yes", "firebase-tools", "deploy", "--only", "hosting")
  if ($FirebaseProjectId) {
    $fbArgs += @("--project", $FirebaseProjectId)
  }
  npx @fbArgs
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Firebase Hosting 배포에 실패했습니다. 'npx firebase-tools login' 및 프로젝트 ID를 확인하세요."
  }
}

Write-Host "배포 절차가 정상 완료되었습니다." -ForegroundColor Green
