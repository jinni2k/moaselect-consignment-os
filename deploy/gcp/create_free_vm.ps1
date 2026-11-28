param(
  [Parameter(Mandatory = $true)]
  [string]$ProjectId,

  [string]$InstanceName = "moaselect-free-vm",
  [ValidateSet("us-west1-b", "us-central1-a", "us-east1-b")]
  [string]$Zone = "us-west1-b",
  [string]$IpName = "moaselect-free-static-ip"
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
  Write-Error "gcloud CLI가 설치되어 있지 않습니다. https://cloud.google.com/sdk/docs/install 에서 설치 후 다시 실행하세요."
}

$Region = $Zone.Substring(0, $Zone.LastIndexOf("-"))

Write-Host "[1/4] Google Cloud 프로젝트 설정: $ProjectId ($Zone / Always Free 검증)" -ForegroundColor Cyan
gcloud config set project $ProjectId | Out-Null
if ($LASTEXITCODE -ne 0) { throw "gcloud config set project 실패" }

Write-Host "[2/4] 고정 외부 IPv4 예약 ($IpName in $Region)..." -ForegroundColor Cyan
$existingIp = gcloud compute addresses list --filter="name=$IpName" --regions=$Region --format="value(address)"
if (-not $existingIp) {
  gcloud compute addresses create $IpName --region=$Region --network-tier=STANDARD | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "고정 IPv4 생성 실패" }
  $existingIp = gcloud compute addresses describe $IpName --region=$Region --format="value(address)"
}
Write-Host " -> 예약된 고정 IPv4: $existingIp" -ForegroundColor Green

Write-Host "[3/4] Always Free 조건 강제 VM 생성 (e2-micro / pd-standard 25GB)..." -ForegroundColor Cyan
$existingVm = gcloud compute instances list --filter="name=$InstanceName" --zones=$Zone --format="value(name)"
if (-not $existingVm) {
  gcloud compute instances create $InstanceName `
    --zone=$Zone `
    --machine-type=e2-micro `
    --image-family=ubuntu-2404-lts-amd64 `
    --image-project=ubuntu-os-cloud `
    --boot-disk-type=pd-standard `
    --boot-disk-size=25GB `
    --network-tier=STANDARD `
    --address=$existingIp `
    '--tags=http-server,https-server' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "e2-micro VM 생성 실패" }
} else {
  Write-Host " -> 기존 VM($InstanceName)이 이미 존재합니다." -ForegroundColor Yellow
}

Write-Host "[4/4] HTTP(80) / HTTPS(443) 방화벽 규칙 확인..." -ForegroundColor Cyan
$hasHttp = gcloud compute firewall-rules list --filter="name=allow-moaselect-web" --format="value(name)"
if (-not $hasHttp) {
  gcloud compute firewall-rules create allow-moaselect-web `
    '--allow=tcp:80,tcp:443' `
    '--target-tags=http-server,https-server' `
    --description="Allow HTTPS/HTTP traffic for MoaSelect Nginx" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "방화벽 규칙 생성 실패" }
}

Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host " GCP Always Free e2-micro VM 준비 완료"
Write-Host " - 고정 IPv4 : $existingIp (도메인 A 레코드 및 네이버 커머스 API IP 등록용)"
Write-Host " - 리전/디스크: $Zone / pd-standard 25GB (평생 무료 구간)"
Write-Host "----------------------------------------------------------------------"
Write-Host " 다음 명령으로 VM에 접속해 원클릭 세팅을 실행하세요:"
Write-Host "   gcloud compute ssh $InstanceName --zone=$Zone"
Write-Host "   sudo bash deploy/gcp/setup_e2_micro.sh --domain api.yourdomain.com --email you@domain.com --mode pm2 --repo <YOUR_GIT_URL>"
Write-Host "======================================================================" -ForegroundColor Green
