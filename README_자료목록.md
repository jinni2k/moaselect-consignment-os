# 모아셀렉트 (MOASELECT) 자율 위탁판매 플랫폼 자료 목록

## 1. 프로젝트 개요

도매꾹·도매매, 오너클랜, 온채널, 도매토피아, 젠트레이드 5대 국내 위탁 소싱처와 자사몰·쿠팡 윙·네이버 스마트스토어·11번가·G마켓/옥션(ESM+)·카카오톡 쇼핑하기·롯데온 7대 판매채널을 연결하여 마진 최우선 상품 자동 선별, 실시간 재고 감시, 자동 발주, 송장 추적, 업체 재고오류 0원 무료반품, 24시간 자동 CS, 부가세 원장 집계를 무인 자동화하는 TypeScript 풀스택 온라인 플랫폼이다.

## 2. 디렉토리 및 산출물 구성

| 경로 | 구분 | 설명 |
| :--- | :--- | :--- |
| `01_문서_보고서/01_시스템_아키텍처_및_자동화_설계서.md` | 설계 문서 | 전체 아키텍처, 한국형 부가세·수수료 마진 공식, 6단계 심사 및 10대 절차 설계서 |
| `01_문서_보고서/02_판매채널_매뉴얼_및_예외대응_운영가이드.md` | 운영 매뉴얼 | 7대 판매채널 수수료·정산 규칙, 5대 소싱처 연동 기준, 14대 실전 예외 플레이북 |
| `01_문서_보고서/03_클라우드플레어_온라인_배포_및_API연동_가이드.md` | 배포 가이드 | GitHub → Cloudflare Pages(`*.pages.dev`) 배포 및 도매꾹·쿠팡윙·스마트스토어 LIVE API 연동 안내 |
| `01_문서_보고서/04_보안_감사_리포트.md` | 보안 감사 | 인증, 시크릿 격리, SQL 파라미터화, 멱등성, XSS 방어 감사 결과 |
| `01_문서_보고서/05_오픈전_종합_테스트_계획서.md` | QA 계획서 | 8대 도메인(정적·보안·비즈니스·3대 API·인프라·브라우저 E2E) 오픈 전 종합 테스트 계획서 |
| `01_문서_보고서/06_오픈전_종합_QA_검증_및_결함수정_결과보고서.md` | QA 결과서 | 발견 결함 15건 근본 원인 조치, 양대 운영 서버 재배포 및 사후 재검증 실측 결과 보고서 |
| `01_문서_보고서/07_프로_위탁상품_선정_기준서_및_스코어링_명세.md` | 상품 선정 명세서 | 프로 MD v2 6단계 선별, 8대 황금 니치, 파손·사이즈·인증·옵션차 리스크 감점, S~D 등급표 및 도매꾹 `getMyAsset` 실잔액 연동 기준서 |
| `shared/src/` | 공유 도메인 코어 | 정밀 마진·역산 가격 엔진, 법규/지재권/KC/주문제작 스크리너, 프로 MD v2 6단계 스코어링·등급 엔진, 도매꾹 `getMyAsset` 파서, 17대 실행형 판매자 매뉴얼, 14대 예외 플레이북, 주문 FSM, CSV 보안 유틸리티 |
| `server/src/` | 백엔드 API & 데몬 | 도매꾹 Open/Private API 어댑터(`getMyAsset` 실잔액 조회 포함), 쿠팡 윙 HMAC-SHA256 & 스마트스토어 OAuth2 어댑터, 스키마 드리프트 변경대응 레지스트리, SQLite 저장소, 자율 운영 엔진, Express REST/SSE 서버 |
| `client/src/` | 프론트엔드 SPA | 고객용 위탁 스토어프론트(`/`) 및 코드 분할된 운영자 관제센터(`/admin`, 8대 니치 프리셋·MD S~D 등급 필터·도매꾹 충전 바로가기·`getMyAsset` 실잔액 동기화·API 통합 설정 전용 탭 포함) |
| `tests/` | 자동 검증 스위트 | Vitest 단위·API 어댑터·전 절차 통합·QA·MD v2·`getMyAsset` 회귀 테스트 6개 스위트 |
| `worker/src/` & `client/public/data/manuals-bundle.json` | Cloudflare Pages Edge 런타임 | Cloudflare Pages `_worker.js` + D1(`moaselect-db`) + 30분 주기 Cron Worker(`moaselect-stock-cron`) 실배포 소스 및 정적 매뉴얼 번들 |
| `wrangler.toml`, `firebase.json`, `.firebaserc.example` | 프론트 온라인 배포 설정 | Cloudflare Pages(`https://moaselect-consignment-os.pages.dev`) 및 Firebase Hosting(`*.web.app`) SPA·캐시·보안 헤더 설정 |
| `Dockerfile`, `docker-compose.yml`, `ecosystem.config.cjs` | 백엔드 프로덕션 런타임 | Google Cloud `e2-micro`(1GB RAM) 최적화 Docker 멀티스테이지 이미지 및 PM2 프로세스 관리 설정 |
| `deploy/gcp/` (`create_free_vm.ps1`, `setup_e2_micro.sh`, `nginx-moaselect.conf.template`) | GCP 무료 VM 원클릭 배포 | Always Free 조건 강제 VM 생성, 2GB Swap, PM2/Docker, Nginx SSE 리버스 프록시, Certbot HTTPS 자동인증, 일일 DB 백업 |
| `deploy/frontend/deploy_frontend.ps1` | 프론트 원클릭 배포기 | Windows PowerShell에서 Cloudflare Pages / Firebase Hosting 단독 또는 동시 배포 실행 |
| `deploy/ci-templates/` (`ci-deploy-pages.yml`, `deploy-firebase.yml`) | CI/CD 템플릿 | GitHub Actions용 타입체크·테스트·빌드 및 Cloudflare Pages / Firebase Hosting 배포 템플릿 |
| `start_platform.bat`, `open_live_ego.bat`, `GEMINI.md` | ego (lite) 기본 브라우저 런처·규칙 | `ego (lite)` 기본 브라우저로 로컬 서버(`localhost:4000`) 및 라이브 프로덕션(`https://moaselect-consignment-os.pages.dev`) 원클릭 실행 |

## 3. 온라인 라이브 운영 주소 및 실행 명령어

- 온라인 고객 스토어프론트 (Cloudflare Pages): https://moaselect-consignment-os.pages.dev
- 온라인 운영 관제센터 (Cloudflare Pages): https://moaselect-consignment-os.pages.dev/admin
- 24시간 고정 IP API·릴레이 서버 (GCP Always Free): https://35-212-218-148.sslip.io (`35.212.218.148`)
- 원클릭 온라인 열기(`ego lite` 기본 브라우저): `open_live_ego.bat`
- 개발 모드 실행: `npm run dev`
- 전체 타입체크: `npm run typecheck`
- 전체 자동 테스트: `npm test`
- 프로덕션 빌드: `npm run build`
- 프로덕션 로컬 서버 기동(`ego lite` 자동 오픈): `start_platform.bat` 또는 `npm start`
