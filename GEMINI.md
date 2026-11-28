# 프로젝트 규칙 (모아셀렉트 자율 위탁판매 커머스 OS)

## 1. 기본 브라우저 지정
- 본 프로젝트의 로컬 실행, 온라인 운영 URL 열기, 사용자 브라우저 안내 시 **ego (lite)** 브라우저를 기본 브라우저로 사용한다.
- 설치 경로: `C:\Program Files\Citro Labs\ego lite\Application\ego.exe`
- 로컬 런처(`start_platform.bat`) 및 온라인 런처(`open_live_ego.bat`)는 `ego.exe`를 우선 실행하며, 미설치 환경에서만 OS 기본 브라우저로 폴백한다.

## 2. 핵심 도메인 운영 원칙
- 도매 공급처는 도매꾹·도매매를 핵심 축으로 하되 오너클랜·온채널·도매토피아·젠트레이드 등 멀티 소싱처를 확장 지원한다.
- 마진 최우선 원칙(부가세·PG·7대 채널 수수료·배송비 수수료·반품/마케팅 충당금 반영)을 적용하고 역마진 상품은 자동 차단한다.
- 실시간 재고 관리를 최우선으로 운영하며, 업체측 재고 오류(`SUPPLIER_STOCKOUT_ERROR`) 발생 시 고객 부담 0원 즉시 무료취소·전액환불을 강제한다.

## 3. 배포 및 보안 원칙
- 프로덕션 배포 대상은 Cloudflare Pages (`https://moaselect-consignment-os.pages.dev`) + Cloudflare D1 (`moaselect-db`) + 30분 주기 Cron Worker (`moaselect-stock-cron`)이다.
- `.env` 및 모든 비밀번호·API 키·업로드 토큰은 절대 Git 커밋하거나 로그·문서에 평문 노출하지 않는다.
