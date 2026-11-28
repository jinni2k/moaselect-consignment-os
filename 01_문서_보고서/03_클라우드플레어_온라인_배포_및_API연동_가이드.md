# Google Cloud e2-micro(무료) + Firebase Hosting · Cloudflare Pages 온라인 배포 및 API 연동 가이드

## 1. 권장 무료 온라인 아키텍처 (월 $0 유지 구성)

실전 위탁판매의 24시간 실시간 재고 감시, 자동 발주, SQLite 원장 영속성, 네이버 스마트스토어 고정 IP 등록을 모두 무료로 운영하기 위해 백엔드와 프론트엔드를 아래 구조로 배치한다.

1. **24시간 백엔드 API 및 자율 운영 데몬**: Google Cloud Always Free `e2-micro` VM (`us-west1-b`, `pd-standard 25GB`, 연결된 고정 IPv4 1개, 2GB 스왑 메모리, PM2 또는 Docker + Nginx HTTPS 자동인증)
2. **프론트엔드 SPA 호스팅**: Cloudflare Pages (`*.pages.dev`, 대역폭 무제한 무료) 또는 Firebase Hosting (`*.web.app`, 월 10GB 무료)에 `dist/client` 배포 후 `VITE_API_BASE_URL=https://api.yourdomain.com` 연결

## 2. 1단계: Google Cloud Always Free e2-micro VM 생성 (Windows PowerShell)

프로젝트 루트에서 `gcloud` 로그인 후 아래 원클릭 스크립트를 실행하면 평생 무료 조건(`e2-micro`, `us-west1-b`, `pd-standard 25GB`, 연결된 고정 IPv4, 80/443 방화벽)이 자동 강제된다.

```powershell
.\deploy\gcp\create_free_vm.ps1 -ProjectId "내-GCP-프로젝트-ID"
```

실행 결과에 출력되는 **고정 IPv4 주소**를:
1. 도메인 DNS의 `A` 레코드(`api.yourdomain.com` → 고정 IPv4)에 등록한다.
2. 네이버 커머스 API 센터의 **허용 IP 화이트리스트**에 등록한다.

## 3. 2단계: VM 내부 원클릭 세팅 (PM2 또는 Docker + Nginx + Let's Encrypt HTTPS)

VM에 SSH 접속 후 아래 명령 1줄로 **2GB Swap 확보, 방화벽, 런타임 설치, 보안 ADMIN_API_KEY 자동 생성, 빌드, Nginx SSE 리버스 프록시, Let's Encrypt HTTPS 자동 인증, 일일 SQLite 자동 백업**이 모두 완료된다.

```bash
# PM2 네이티브 모드 (e2-micro 1GB RAM에 가장 경량·권장)
sudo bash deploy/gcp/setup_e2_micro.sh \
  --mode pm2 \
  --domain api.yourdomain.com \
  --email admin@yourdomain.com \
  --cors "https://moaselect-consignment-os.pages.dev,https://moaselect-consignment-os.web.app" \
  --repo https://github.com/YOUR_ID/YOUR_REPO.git

# Docker Compose 모드 선택 시
sudo bash deploy/gcp/setup_e2_micro.sh \
  --mode docker \
  --domain api.yourdomain.com \
  --email admin@yourdomain.com \
  --cors "https://moaselect-consignment-os.pages.dev,https://moaselect-consignment-os.web.app" \
  --repo https://github.com/YOUR_ID/YOUR_REPO.git
```

## 4. 3단계: 프론트엔드 배포 (Cloudflare Pages / Firebase Hosting)

### 4.1 Windows 원클릭 CLI 배포
```powershell
# Cloudflare Pages 배포 (GCP 백엔드 연결)
.\deploy\frontend\deploy_frontend.ps1 -Target cloudflare -ApiBaseUrl "https://api.yourdomain.com"

# Firebase Hosting 배포 (최초 1회 .firebaserc.example을 .firebaserc로 복사해 프로젝트 ID 입력)
.\deploy\frontend\deploy_frontend.ps1 -Target firebase -FirebaseProjectId "your-firebase-project-id" -ApiBaseUrl "https://api.yourdomain.com"

# Cloudflare Pages + Firebase Hosting 동시 배포
.\deploy\frontend\deploy_frontend.ps1 -Target both -FirebaseProjectId "your-firebase-project-id" -ApiBaseUrl "https://api.yourdomain.com"
```

### 4.2 GitHub Actions 자동 배포 연동
GitHub 저장소의 **Settings > Secrets and variables > Actions**에 아래 시크릿을 등록하면 푸시할 때마다 자동 빌드·배포된다.
- 공통: `VITE_API_BASE_URL` (예: `https://api.yourdomain.com`)
- Cloudflare Pages ([ci-deploy-pages.yml](file:///d:/Project/위탁판매/.github/workflows/ci-deploy-pages.yml)): `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- Firebase Hosting ([deploy-firebase.yml](file:///d:/Project/위탁판매/.github/workflows/deploy-firebase.yml)): `FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_PROJECT_ID`

## 5. 실전 LIVE API 키 전환 절차

1. **도매꾹·도매매**: `https://mobile.domeggook.com/APIs/gate`에서 Open API 키 발급 및 Private API(구매용 권한) 승인 후 e-money를 충전한다.
2. **쿠팡 윙**: 판매자정보 > 추가판매정보에서 `Access Key`, `Secret Key`, `Vendor ID`, 출고지·반품지 코드를 확인한다.
3. **네이버 스마트스토어**: 커머스 API 센터에서 애플리케이션 발급 후 위 1단계에서 발급받은 GCP 고정 IP를 등록한다.
4. 관제센터(`/admin`)의 **내장매뉴얼 · 14예외 · 변경대응 > 실전 LIVE API 연동 설정**에서 모드를 `LIVE`로 전환하고 키를 저장한다.
