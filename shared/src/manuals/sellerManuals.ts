import type {
  ManualRuleAuditItem,
  SalesChannel,
  SellerManualRule,
  SupplierItemRaw,
} from '../types.js';
import { COUPANG_DISPLAY_CATEGORY_CODES } from '../constants.js';

export const SELLER_MANUAL_RULES: readonly SellerManualRule[] = [
  {
    ruleId: 'WING-FEE-001',
    domain: 'COUPANG_WING',
    category: 'COMMISSION_AND_SETTLEMENT',
    severity: 'CRITICAL',
    title: '쿠팡 카테고리별 판매수수료(7.8%~10.8%) 및 유료배송비 수수료(3.3%) 반영',
    summary:
      '쿠팡 윙은 최종 결제금액에 카테고리 수수료를 부과하며, 유료배송 설정 시 배송비에도 3.3% 수수료를 별도 차감한다.',
    exactSpecification:
      '가전/디지털 7.8%, 뷰티 9.6%, 주방/생활 9.8%, 홈데코/수납/캠핑/차량/반려동물/패션 10.8% (VAT 별도 공시 기준 실효 VAT 포함 반영). 유료배송비 수수료 3.3% 별도 차감. 월 매출 100만원 초과 시 서버 이용료 월 55,000원(VAT 포함) 발생.',
    penaltyOnViolation:
      '배송비 수수료와 카테고리 요율 누락 시 겉보기 흑자·실질 역마진 판매가 누적된다.',
    automationEnforcement:
      'MarginEngine.calculateMarginBreakdown(COUPANG_WING)이 카테고리 요율 + 배송비 3.3% + 부가세를 자동 역산하여 목표 순마진 미달 상품은 쿠팡 채널 등록을 자동 차단한다.',
    apiReference: 'WING 정산 API 및 카테고리별 판매수수료율 테이블',
    checklistSteps: [
      '상품 카테고리별 쿠팡 displayCategoryCode 매핑 확인',
      '유료배송 vs 무료배송 전환 시 순이익 비교 후 유리한 배송 정책 자동 선택',
      '월 매출 100만원 돌파 시 55,000원 고정비 원장 반영',
    ],
  },
  {
    ruleId: 'WING-SETTLE-001',
    domain: 'COUPANG_WING',
    category: 'COMMISSION_AND_SETTLEMENT',
    severity: 'HIGH',
    title: '쿠팡 정산주기(구매확정 + 15영업일 70%/익익월 30%) 및 도매꾹 선결제 현금흐름 방어',
    summary:
      '도매꾹 발주는 즉시 e-money 차감(D+0)되지만 쿠팡 정산은 구매확정 후 15영업일~익익월로 지연되므로 운전자본 잠김을 상시 통제한다.',
    exactSpecification:
      '일반배송 배송완료 +7일(와우회원 +30일) 자동 구매확정. 주정산 기준 구매확정 주 종료 후 15영업일 뒤 70% 지급, 잔여 30% 익익월 정산. 월정산은 말일 +15영업일 100% 지급.',
    penaltyOnViolation:
      '예치금 고갈로 도매꾹 자동 발주가 실패하면 쿠팡 품절취소·출고지연 페널티가 연쇄 발생한다.',
    automationEnforcement:
      'P3 자동발주 엔진이 발주 전 e-money 잔액과 미정산 채권 잠김액을 실시간 감시하고, 안전잔고 미만 시 AWAITING_EMONEY 격리 및 즉시 충전 경보를 발령한다.',
    apiReference: 'WING 매출/지급내역 조회 API',
    checklistSteps: [
      '최소 도매꾹 e-money 안전잔고(기본 20만원 이상) 유지',
      '일평균 발주원가 x 25일치 운전자본 버퍼 상시 모니터링',
    ],
  },
  {
    ruleId: 'WING-IMG-001',
    domain: 'COUPANG_WING',
    category: 'IMAGE_AND_NOTICE',
    severity: 'HIGH',
    title: '쿠팡 대표이미지 규격 (1:1 정사각형, 1000px 이상, 순백색 배경, 워터마크 금지)',
    summary:
      '쿠팡 검색 노출과 아이템위너 선정을 위해 대표이미지는 흰 배경 정사각형 고해상도이며 텍스트/워터마크가 없어야 한다.',
    exactSpecification:
      '권장 해상도 1000x1000px 이상 (최소 500x500px), 비율 1:1, 배경 RGB(255,255,255), 홍보 문구·테두리·공급사 워터마크 배제.',
    penaltyOnViolation:
      '규정 위반 이미지는 쿠팡 모니터링에 의해 검색 노출 제한 또는 상품 승인 반려 처리된다.',
    automationEnforcement:
      'evaluateChannelManualCompliance()가 해상도·비율·배경·워터마크 속성을 자동 심사하여 부적합 시 쿠팡 자동등록을 보류하고 이미지 정제 큐로 보낸다.',
    apiReference: 'POST /v2/providers/seller_api/apis/v1/marketplace/products (images[].imageType=REPRESENTATION)',
    checklistSteps: [
      '공급사 canUseImage=true 사용권 확인',
      '대표이미지 1:1 비율 및 1000px 이상 검증',
      '워터마크·텍스트 배너 제거 확인',
    ],
  },
  {
    ruleId: 'WING-NOTICE-001',
    domain: 'COUPANG_WING',
    category: 'PRODUCT_REGISTRATION',
    severity: 'CRITICAL',
    title: '쿠팡 필수 등록 파라미터(출고지·반품지·전시카테고리·상품정보제공고시·vendorItemId)',
    summary:
      '쿠팡 상품 등록 API는 출고지 코드, 반품지 코드, 전시카테고리, 품목별 상품정보제공고시가 누락되면 즉시 실패하거나 제재된다.',
    exactSpecification:
      'outboundShippingPlaceCode, returnCenterCode, displayCategoryCode, notices(품명/모델명/KC인증/제조국/제조자/AS책임자), items[].vendorItemId 매핑 필수.',
    penaltyOnViolation:
      '고시정보 누락 또는 허위 기재 시 상품 노출 중단 및 판매자 제재가 발생한다.',
    automationEnforcement:
      'ComplianceScreener가 전자상거래법 고시정보를 자동 조립하고, CoupangWingAdapter가 출고지·반품지 코드 설정 여부를 등록 직전 강제 검증한다.',
    apiReference: 'POST /v2/providers/seller_api/apis/v1/marketplace/products',
    checklistSteps: [
      '쿠팡 윙에서 출고지/반품지 등록 후 코드 연동 설정에 입력',
      '카테고리별 displayCategoryCode 및 notices 필드 자동 매핑 검증',
      '옵션 단위 vendorItemId를 내부 productId+optionCode와 1:1 매핑',
    ],
  },
  {
    ruleId: 'WING-WINNER-001',
    domain: 'COUPANG_WING',
    category: 'ITEM_WINNER_AND_PRICING',
    severity: 'HIGH',
    title: '아이템위너 가격 경쟁력 확보 및 역마진 치킨게임 차단',
    summary:
      '아이템위너는 상품가+배송비 총액, 빠른 출고, 재고, 셀러점수로 결정되지만, 무리한 최저가 추종은 역마진을 초래한다.',
    exactSpecification:
      '시중 기준가 대비 1.08배 이하 유지 권장. 경쟁가 인하 대응 시에도 hardFloorMarginRate(18%) 및 hardFloorProfitKrw(3,000원) 미만으로는 절대 인하하지 않는다.',
    penaltyOnViolation:
      '가격 경쟁력 상실 시 노출 급감, 반대로 바닥 마진 무시 시 팔수록 손실이 누적된다.',
    automationEnforcement:
      'P2 마진 방어 엔진이 시중가 대비 비율을 계산해 SAFE/WATCH/UNCOMPETITIVE로 분류하고, 역마진 위험 시 자동 판매중지(PAUSED_MARGIN_BREACH)를 실행한다.',
    apiReference: 'PUT /v2/providers/seller_api/apis/v1/marketplace/vendor-items/{vendorItemId}/prices/{price}',
    checklistSteps: [
      '시중 기준가(lwp) 대비 총 결제액(상품가+배송비) 비율 108% 이내 검증',
      '최저가 방어 하한선(hardFloorMarginRate) 잠금',
    ],
  },
  {
    ruleId: 'WING-SLA-001',
    domain: 'COUPANG_WING',
    category: 'ORDER_AND_SLA',
    severity: 'CRITICAL',
    title: '쿠팡 판매자 점수 3대 지표 방어 (정시출고·주문이행·24시간 CS 응답)',
    summary:
      '정시출고완료(송장 입력 시점 기준), 판매자 귀책 품절취소 0건, 24시간 내 CS 응답률을 지켜야 판매정지와 페널티를 피한다.',
    exactSpecification:
      '출고예정일(2영업일) 이내 송장번호 입력 필수. 휴무일은 1일 전 배송달력 등록 필수. CS 문의는 영업일 기준 24시간 이내 답변 필수.',
    penaltyOnViolation:
      '판매자 점수 하락 시 아이템위너 박탈, 검색 노출 제한, 신규 상품 등록 정지 또는 계정 정지.',
    automationEnforcement:
      'P2 재고 동기화가 품절 즉시 판매중지하여 품절취소를 방지하고, P4 출고지연 감시기가 SLA 만료 전 경보를 발령하며, P8 CS 자동응답기가 1분 내 1차 답변을 자동 완료한다.',
    apiReference: 'WING 발주서 조회 / 상품준비중 / 송장업로드 / 고객문의 API',
    checklistSteps: [
      '결제 즉시 P3 자동발주 실행으로 리드타임 단축',
      '재고 20개 미만 공급 상품 사전 차단으로 품절취소 예방',
      '모든 고객 문의 P8 자동응답기로 24시간 SLA 내 처리',
    ],
  },
  {
    ruleId: 'WING-RETURN-001',
    domain: 'COUPANG_WING',
    category: 'CLAIMS_AND_RETURNS',
    severity: 'HIGH',
    title: '쿠팡 반품·교환 VOC 사유코드 귀책 판정 및 왕복배송비 정산',
    summary:
      '고객 단순변심과 공급사 불량·오배송을 정확히 구분하여 환불 차감액과 공급사 클레임을 자동 정산한다.',
    exactSpecification:
      '단순변심: 왕복배송비(초기배송비 + 공급사 반품배송비) 고객 차감 후 반품 승인. 불량·오배송·파손: 고객 부담 0원, 공급사 귀책 클레임 및 반품률 패널티 부여.',
    penaltyOnViolation:
      '귀책 오판 시 소비자 분쟁조정 또는 반품 배송비 전액 판매자 손실 발생.',
    automationEnforcement:
      'P7 클레임 자동 정산 엔진이 사유별 귀책을 자동 판정하고 원장(Ledger)에 손익 조정을 실시간 반영한다.',
    apiReference: 'WING 반품/취소 요청 조회 및 승인 API (VOC 사유코드)',
    checklistSteps: [
      '반품 신청 접수 시 사유코드별 귀책 자동 판정',
      '공급사 반품지 주소 연동 및 회수 송장 추적',
      '반품률 12% 초과 상품 P10 자동 도태',
    ],
  },
  {
    ruleId: 'WING-API-001',
    domain: 'COUPANG_WING',
    category: 'API_PROTOCOL',
    severity: 'MEDIUM',
    title: '쿠팡 Open API HMAC-SHA256 인증 서명 규격',
    summary:
      '모든 쿠팡 윙 API 요청은 Access Key와 Secret Key 기반 HMAC-SHA256 CEA 서명 헤더를 포함해야 한다.',
    exactSpecification:
      'Authorization: CEA algorithm=HmacSHA256, access-key={key}, signed-date={yyMMddTHHmmssZ}, signature={hex(hmac_sha256(secret, datetime + method + path + query))}',
    penaltyOnViolation:
      '서명 불일치 또는 UTC 타임스탬프 오차 시 401 Unauthorized로 전 채널 동기화가 중단된다.',
    automationEnforcement:
      'CoupangWingAdapter.buildAuthorizationHeader()가 매 요청마다 표준 CEA HMAC-SHA256 서명을 자동 생성한다.',
    apiReference: 'https://developers.coupang.com/hc/ko (HMAC Authentication)',
    checklistSteps: [
      'WING 판매자정보 > 추가판매정보 > OPEN API 키 발급',
      'Access Key, Secret Key, Vendor ID를 환경변수/설정 화면에 안전 등록',
    ],
  },
  {
    ruleId: 'NAVER-ORDER-001',
    domain: 'NAVER_SMARTSTORE',
    category: 'ORDER_AND_SLA',
    severity: 'HIGH',
    title: '스마트스토어 상품주문번호(productOrderId) 단위 발주확인(최대 30건) 및 발송처리',
    summary:
      '스마트스토어 커머스 API는 주문번호가 아닌 상품주문번호 단위로 발주확인·발송처리하며 분할발송을 지원하지 않는다.',
    exactSpecification:
      '발주확인 1회 최대 30건 배치. 중복 발주확인 시 오류코드 104443 발생. 발송 완료 후 취소 요청은 반드시 반품 절차로 전환해야 한다.',
    penaltyOnViolation:
      '중복 발주확인 오류 미처리 또는 발송 후 취소 오처리 시 주문 동기화 파이프라인이 중단된다.',
    automationEnforcement:
      'NaverSmartStoreAdapter가 30건 단위 청크 배치와 멱등 상태 점검을 수행하며, P6 취소 엔진이 SHIPPED 이후 취소 요청을 자동으로 RETURN_REQUESTED로 전환한다.',
    apiReference: '네이버 커머스 API (apicenter.commerce.naver.com)',
    checklistSteps: [
      '커머스 API 센터에서 애플리케이션 발급 및 호출 서버 IP 화이트리스트 등록',
      '발송 완료(SHIPPED) 상태 주문의 취소 요청은 자동 반품 전환',
    ],
  },
  {
    ruleId: '11ST-API-001',
    domain: 'ELEVEN_ST',
    category: 'COMMISSION_AND_SETTLEMENT',
    severity: 'HIGH',
    title: '11번가 카테고리 수수료(8~13%)·배송비 3.3%·익영업일 정산 및 Open API 규칙',
    summary:
      '11번가는 구매확정 후 익영업일 정산으로 현금흐름이 우수하며, 상품 등록 시 옵션 추가금 상한(기본가의 ±50% 이내) 규정을 준수해야 한다.',
    exactSpecification:
      '카테고리 수수료 8~13%(VAT 별도 공시) + 배송비 수수료 3.3%. 옵션 추가금액이 본품 판매가의 50%를 초과하면 등록 거부. 출고 지연 시 판매자 페널티 점수 누적.',
    penaltyOnViolation:
      '옵션 가격차 규정 위반 시 API 등록 거절, 페널티 누적 시 노출 순위 하락 및 등록 제한.',
    automationEnforcement:
      'auditItemAgainstChannelManual(ELEVEN_ST)이 모든 옵션 가격차를 본품 대비 50% 이내인지 사전 검증하고, 초과 옵션은 자동 분리/차단한다.',
    apiReference: '11번가 Open API (openapi.11st.co.kr)',
    checklistSteps: [
      '11번가 셀러오피스 Open API 키 발급',
      '옵션 추가금액이 본품 판매가의 50% 이내인지 검증',
      '정시 출고(2영업일 이내) 송장 자동 전송',
    ],
  },
  {
    ruleId: 'ESM-MULTI-001',
    domain: 'GMARKET_AUCTION',
    category: 'PRODUCT_REGISTRATION',
    severity: 'HIGH',
    title: 'G마켓·옥션 ESM Plus 2.0 동시 등록 및 옵션·카테고리 통합 관리 규격',
    summary:
      'ESM Plus 2.0 마스터 상품 1회 등록으로 G마켓과 옥션 양대 마켓에 동시 판매하며, 배송비 수수료(3.3%)와 도서산간 추가배송비를 별도 설정해야 한다.',
    exactSpecification:
      'ESM+ 카테고리 수수료 9~13% + 배송비 수수료 3.3%. 상품명 특수문자 금지, 도서산간 배송비 코드 필수 설정, 구매확정 +2영업일 정산.',
    penaltyOnViolation:
      '도서산간 배송비 미설정 시 제주·섬 지역 주문마다 3,500~5,000원 배송비 적자 발생.',
    automationEnforcement:
      'ESM+ 채널 플랜 생성 시 제주·도서산간 추가배송비 자동 매핑과 상품명 특수문자 정제를 강제 적용한다.',
    apiReference: 'G마켓·옥션 ESM Plus 2.0 Open API',
    checklistSteps: [
      'ESM+ 판매자 계정 연동 및 G마켓·옥션 동시 노출 활성화',
      '제주/도서산간 추가배송비 템플릿 자동 매핑 확인',
      '옵션 재고 0 시 양대 마켓 즉시 품절 동기화',
    ],
  },
  {
    ruleId: 'KAKAO-TALK-001',
    domain: 'KAKAO_TALKSTORE',
    category: 'ORDER_AND_SLA',
    severity: 'HIGH',
    title: '카카오톡 쇼핑하기(톡스토어) 톡딜·알림톡 연동 및 빠른 배송 SLA 규격',
    summary:
      '톡스토어는 카카오톡 알림톡으로 주문·배송·리뷰 전환율이 높으며, 3영업일 미출고 시 자동취소 및 스토어 제재 리스크가 크다.',
    exactSpecification:
      '수수료 8.8~11%(결제 포함 VAT 포함). 미출고 3영업일 경과 시 고객 자동취소 페널티. 상세페이지 모바일 최적화(가로 860px) 및 정품/KC 고시 필수.',
    penaltyOnViolation:
      '출고지연 누적 시 톡딜 참여 제한 및 검색 노출 제외.',
    automationEnforcement:
      '평균 출고 2일 이하 공급사 상품만 톡스토어 자동 등록을 허용하고, P4 출고지연 감시기가 36시간 내 미송장 건을 최우선 경보 처리한다.',
    apiReference: '카카오톡 스토어 Open API (store-api.kakao.com)',
    checklistSteps: [
      '카카오 비즈니스 채널 및 톡스토어 입점 승인',
      '평균 출고 2일 이내 공급사 상품만 자동 선별 연동',
      '송장 등록 즉시 톡스토어 발송 API 자동 전송',
    ],
  },
  {
    ruleId: 'LOTTE-ON-001',
    domain: 'LOTTE_ON',
    category: 'COMMISSION_AND_SETTLEMENT',
    severity: 'MEDIUM',
    title: '롯데온(Lotte ON) 리빙·생활 고단가 카테고리 수수료 및 안전재고 규격',
    summary:
      '롯데온은 생활·주방·홈데코 구매력 높은 고객층 비중이 높아 객단가와 마진 방어에 유리하며, JSON REST API로 상품·주문·송장을 완전 자동화한다.',
    exactSpecification:
      '카테고리 수수료 8~12% + 배송비 수수료 3.3%. 상품정보제공고시(품목코드) 및 원산지 코드 필수, 반품지 주소 사전 등록 필수.',
    penaltyOnViolation:
      '원산지·품목고시 불일치 시 상품 검수 반려 및 전시 중단.',
    automationEnforcement:
      'ComplianceScreener가 생성한 품목고시·원산지 데이터를 롯데온 표준 필드에 자동 바인딩한다.',
    apiReference: '롯데온 Open API (openapi.lotteon.com)',
    checklistSteps: [
      '롯데온 스토어센터 API Key 발급',
      '품목별 고시코드·원산지·반품지 코드 자동 매핑 검증',
    ],
  },
  {
    ruleId: 'DOME-API-001',
    domain: 'DOMEGGOOK',
    category: 'API_PROTOCOL',
    severity: 'CRITICAL',
    title: '도매꾹·도매매 위탁판매 전용 market=supply, 최소수량 1개, 이미지 허용, Private API 발주',
    summary:
      '무재고 낱개 위탁판매는 도매매(market=supply) 및 최소구매수량 1개, 이미지 사용허용, Private API 구매권한 승인이 필수다.',
    exactSpecification:
      'Endpoint: https://www.domeggook.com/ssl/api/ | 조회: getItemList(v4.1), getItemView(v4.6), getCategoryList | 로그인: setLogin(sId 발급) | 발주: setOrder(v4.3, e-money 결제) + setOrdChk.',
    penaltyOnViolation:
      'MOQ>1 사입전용 상품 등록 시 낱개 발주 불가, 이미지 미허용 상품 사용 시 저작권 분쟁 발생.',
    automationEnforcement:
      'Gate 1 적격성 심사기가 minOrderQty===1 및 canUseImage===true를 강제하고, DomeggookAdapter가 멱등 키 기반으로 중복 발주를 차단한다.',
    apiReference: 'https://www.domeggook.com/ssl/api/ (Open & Private API)',
    checklistSteps: [
      '도매꾹 Open API 키 발급 및 Private API(구매용) 권한 승인 완료',
      '도매꾹 e-money 예치금 상시 충전 유지',
      '낱개 위탁(market=supply) 및 이미지 사용허용 상품만 자동 선별',
    ],
  },
  {
    ruleId: 'DOME-TAX-001',
    domain: 'DOMEGGOOK',
    category: 'COMMISSION_AND_SETTLEMENT',
    severity: 'CRITICAL',
    title: '공급사 매입 세금계산서 발행 여부 검증 및 부가세 실납부액 정밀 반영',
    summary:
      '세금계산서를 발행하지 않는 공급사 상품은 매입세액 10% 공제가 불가하여 일반과세자의 실질 마진이 급락한다.',
    exactSpecification:
      '일반과세자 부가세 = 매출세액(총매출/11) - 매입세액((세금계산서 발행 매입원가 + PG/채널수수료 + 광고비)/11). 미발행 공급사는 Gate 1에서 즉시 탈락 처리.',
    penaltyOnViolation:
      '부가세 신고 시 매입세액 불공제로 순이익의 최대 9.1%가 세금으로 추가 유출된다.',
    automationEnforcement:
      'Gate 1에서 taxInvoiceAvailable=false 상품을 자동 차단하며, P9 원장 엔진이 모든 발주 건의 매입 세금계산서 수취 상태를 추적한다.',
    apiReference: '부가가치세법 제38조 (공제하는 매입세액)',
    checklistSteps: [
      '세금계산서 발행 가능 공급사 상품만 선정',
      '월별 정산 원장에서 매입 세금계산서 수취 누락 건 자동 점검 및 CSV 신고자료 추출',
    ],
  },
  {
    ruleId: 'KR-LAW-001',
    domain: 'KR_COMMERCE_LAW',
    category: 'LEGAL_AND_IP',
    severity: 'CRITICAL',
    title: '금지어·과대광고, 지식재산권(상표권/캐릭터), KC안전인증 자동 스크리닝',
    summary:
      '의료기기법·식품표시광고법 위반 표현, 유명 상표 무단 사용, KC인증 누락 상품은 형사처벌·계정정지 리스크가 크므로 등록 전 100% 차단한다.',
    exactSpecification:
      '치료/완치/특효/100%살균 등 금지어 탐지, 삼성/애플/나이키/다이슨/디즈니/산리오 등 보호상표 차단, 전기·어린이·생활화학 품목 KC인증번호 정규식 검증.',
    penaltyOnViolation:
      '상표권 침해 내용증명/합의금, 제품안전관리법 위반 과태료·형사처벌, 마켓 영구정지.',
    automationEnforcement:
      'Gate 2 ComplianceScreener가 전 상품 소싱 단계에서 금지어·상표권·KC인증을 자동 심사하고 위반 시 즉시 REJECTED 처리한다.',
    apiReference: '전자상거래법, 제품안전관리법, 상표법, 식품표시광고법',
    checklistSteps: [
      '금지어 및 보호 상표 사전 상시 최신화',
      '전기·어린이 품목 KC인증번호 미기재 시 자동 탈락',
      '상품명 스팸 문구 자동 정제 후 전자상거래법 고시정보 자동 부착',
    ],
  },
  {
    ruleId: 'INV-STOCK-001',
    domain: 'DOMEGGOOK',
    category: 'CLAIMS_AND_RETURNS',
    severity: 'CRITICAL',
    title: '실시간 다중 소싱처 재고 동기화 및 업체측 재고오류 시 0원 무료반품·전액환불 강제',
    summary:
      '위탁판매 CS의 70% 이상은 품절·유령재고에서 발생하므로 실시간 재고 동기화를 최우선으로 가동하며, 업체측 재고관리 오류 발생 시 고객에게 반품·취소 비용을 0원으로 완전 무료 보장한다.',
    exactSpecification:
      '5대 소싱처(도매꾹·오너클랜·온채널·도매토피아·젠트레이드) 주기적 실시간 재고 폴링 + 발주 직전 라이브 재확인. 온라인상 재고가 있었으나 공급사 창고 오류(PHANTOM_STOCKOUT)로 출고 불가·오배송·부분누락 시 fault=SUPPLIER, deductedShippingFeeKrw=0, refundAmountKrw=100% 강제 집행.',
    penaltyOnViolation:
      '업체 재고 오류를 고객에게 전가하거나 지연 방치 시 마켓 판매자 점수 급락, 품절취소 페널티, 소비자 분쟁으로 이어진다.',
    automationEnforcement:
      'P2 실시간 재고 가드가 품절 즉시 7대 채널 판매중지하고, P3 발주 직전 유령재고 감지 및 P7 SUPPLIER_STOCKOUT_ERROR 클레임 엔진이 0원 무료반품·전액환불·사과 CS·공급사 페널티를 무인 자동 집행한다.',
    apiReference: '실시간 재고 동기화 엔진 + P7/P12 유령재고 무료반품 자동복구 프로토콜',
    checklistSteps: [
      '안전재고 20개 미만 상품 소싱 차단 및 0개 도달 즉시 7대 채널 동시 품절 처리',
      '발주 직전 공급사 라이브 재고 재검증으로 유령재고 조기 포착',
      '업체측 재고 오류 발생 시 고객 부담 0원 무료취소/무료반품 및 공급사 페널티 자동 기록',
    ],
  },
];

export function auditItemAgainstChannelManual(
  item: SupplierItemRaw,
  channel: SalesChannel,
  config: {
    coupangOutboundCode?: string;
    coupangReturnCenterCode?: string;
  } = {},
): ManualRuleAuditItem[] {
  const checks: ManualRuleAuditItem[] = [];

  if (channel === 'COUPANG_WING') {
    const imgWidth = item.imageWidthPx ?? 1000;
    const imgHeight = item.imageHeightPx ?? 1000;
    const isSquare = Math.abs(imgWidth - imgHeight) <= 10;
    const imgOk =
      item.canUseImage &&
      imgWidth >= 500 &&
      imgHeight >= 500 &&
      isSquare &&
      item.hasWhiteBackground !== false &&
      item.hasImageWatermark !== true;

    checks.push({
      ruleId: 'WING-IMG-001',
      domain: 'COUPANG_WING',
      title: '대표이미지 규격(1:1·흰배경·워터마크 금지)',
      passed: imgOk,
      severity: 'HIGH',
      detail: imgOk
        ? `${imgWidth}x${imgHeight}px 정사각형 및 이미지 사용권 적합`
        : `이미지 규격 미달(${imgWidth}x${imgHeight}px, 흰배경=${String(item.hasWhiteBackground ?? true)}, 워터마크=${String(item.hasImageWatermark ?? false)})`,
      autoFixAction: imgOk ? null : '대표이미지 1000x1000 순백색 배경 자동 리사이징·배경정제 큐 등록',
    });

    const displayCat = COUPANG_DISPLAY_CATEGORY_CODES[item.categoryName];
    const hasShipCodes =
      Boolean(config.coupangOutboundCode?.trim()) && Boolean(config.coupangReturnCenterCode?.trim());
    const noticeOk = Boolean(displayCat) && Boolean(item.originCountry) && (!item.kcCertRequired || Boolean(item.kcCertNumber));

    checks.push({
      ruleId: 'WING-NOTICE-001',
      domain: 'COUPANG_WING',
      title: '전시카테고리·고시정보·출고지/반품지 코드 완비',
      passed: noticeOk && hasShipCodes,
      severity: 'CRITICAL',
      detail:
        noticeOk && hasShipCodes
          ? `카테고리(${displayCat}), 고시정보, 출고지/반품지 코드 충족`
          : !hasShipCodes
            ? '쿠팡 출고지/반품지 코드 미설정(설정 화면 입력 필요)'
            : '전시카테고리 또는 필수 고시정보(제조국/KC인증) 누락',
      autoFixAction: hasShipCodes ? null : '연동 설정에서 쿠팡 기본 출고지/반품지 코드 자동 매핑',
    });

    const slaOk = item.avgDispatchDays <= 2.0 && item.stockQty >= 20;
    checks.push({
      ruleId: 'WING-SLA-001',
      domain: 'COUPANG_WING',
      title: '쿠팡 정시출고(2영업일 이내)·품절취소 방어 재고(20개+)',
      passed: slaOk,
      severity: 'CRITICAL',
      detail: slaOk
        ? `평균 출고 ${item.avgDispatchDays}일, 재고 ${item.stockQty}개`
        : `출고 지연 또는 품절취소 위험(평균 ${item.avgDispatchDays}일, 재고 ${item.stockQty}개)`,
      autoFixAction: slaOk ? null : '쿠팡 채널 자동등록 제외(자사몰 단독 검토)',
    });
  }

  if (channel === 'NAVER_SMARTSTORE') {
    const naverOk = item.canUseImage && item.stockQty >= 15 && item.minOrderQty === 1;
    checks.push({
      ruleId: 'NAVER-ORDER-001',
      domain: 'NAVER_SMARTSTORE',
      title: '스마트스토어 낱개 발송·안전재고·이미지 사용권 충족',
      passed: naverOk,
      severity: 'HIGH',
      detail: naverOk
        ? `낱개 위탁 가능, 재고 ${item.stockQty}개`
        : `재고 또는 위탁 조건 미달(MOQ=${item.minOrderQty}, 재고=${item.stockQty})`,
      autoFixAction: naverOk ? null : '안전재고 확보 시까지 스마트스토어 연동 보류',
    });
  }

  if (channel === 'ELEVEN_ST') {
    const maxDelta = item.options.reduce((max, o) => Math.max(max, Math.abs(o.priceDeltaKrw)), 0);
    const optionRatioOk = item.supplyPriceKrw > 0 ? maxDelta / item.supplyPriceKrw <= 0.5 : true;
    checks.push({
      ruleId: '11ST-API-001',
      domain: 'ELEVEN_ST',
      title: '11번가 옵션 가격차 50% 이내·정시출고 규격',
      passed: optionRatioOk && item.avgDispatchDays <= 2.5,
      severity: 'HIGH',
      detail: optionRatioOk
        ? `최대 옵션차 ${maxDelta.toLocaleString()}원(50% 이내), 평균 출고 ${item.avgDispatchDays}일`
        : `옵션 추가금(${maxDelta.toLocaleString()}원)이 본품가 대비 50% 초과`,
      autoFixAction: optionRatioOk ? null : '초과 옵션을 별도 단품 상품으로 자동 분리 등록',
    });
  }

  if (channel === 'GMARKET_AUCTION') {
    const esmOk = item.remoteAreaShippingFeeKrw > 0 && item.stockQty >= 15;
    checks.push({
      ruleId: 'ESM-MULTI-001',
      domain: 'GMARKET_AUCTION',
      title: 'G마켓·옥션 ESM+ 도서산간 배송비 및 동시노출 규격',
      passed: esmOk,
      severity: 'HIGH',
      detail: esmOk
        ? `도서산간 추가배송비 ${item.remoteAreaShippingFeeKrw.toLocaleString()}원 매핑, 재고 ${item.stockQty}개`
        : '도서산간 배송비 미설정 또는 재고 부족',
      autoFixAction: esmOk ? null : '기본 도서산간 배송비 템플릿 자동 적용',
    });
  }

  if (channel === 'KAKAO_TALKSTORE') {
    const kakaoOk = item.avgDispatchDays <= 2.0 && item.stockQty >= 20;
    checks.push({
      ruleId: 'KAKAO-TALK-001',
      domain: 'KAKAO_TALKSTORE',
      title: '톡스토어 빠른 출고(2일 이내)·자동취소 방어 재고',
      passed: kakaoOk,
      severity: 'HIGH',
      detail: kakaoOk
        ? `평균 출고 ${item.avgDispatchDays}일, 안전재고 ${item.stockQty}개`
        : `출고 지연 위험(${item.avgDispatchDays}일) 또는 재고 부족(${item.stockQty}개)`,
      autoFixAction: kakaoOk ? null : '빠른 출고 공급사 전환 시까지 톡스토어 연동 보류',
    });
  }

  if (channel === 'LOTTE_ON') {
    const lotteOk = Boolean(item.originCountry) && (!item.kcCertRequired || Boolean(item.kcCertNumber));
    checks.push({
      ruleId: 'LOTTE-ON-001',
      domain: 'LOTTE_ON',
      title: '롯데온 원산지·품목고시·KC인증 필수 필드 완비',
      passed: lotteOk,
      severity: 'MEDIUM',
      detail: lotteOk
        ? `원산지(${item.originCountry}) 및 고시정보 완비`
        : '원산지 또는 필수 KC인증 누락',
      autoFixAction: lotteOk ? null : '누락 고시정보 보완 전 등록 보류',
    });
  }

  checks.push({
    ruleId: 'DOME-TAX-001',
    domain: 'DOMEGGOOK',
    title: '도매꾹 매입 세금계산서 발행 가능 여부',
    passed: item.taxInvoiceAvailable,
    severity: 'CRITICAL',
    detail: item.taxInvoiceAvailable
      ? '매입 세금계산서 발행 가능(부가세 매입세액 공제 적용)'
      : '세금계산서 미발행 공급사(부가세 불공제 역마진 위험)',
    autoFixAction: item.taxInvoiceAvailable ? null : '자동 탈락 처리',
  });

  return checks;
}
