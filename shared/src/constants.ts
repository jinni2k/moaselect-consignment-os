import type {
  ChannelFeeProfile,
  MarginPolicy,
  SalesChannel,
  SupplierDirectoryEntry,
  WinningNichePreset,
} from './types.js';

export const DOMEGGOOK_EMONEY_CHARGE_URL =
  'https://www.domeggook.com/main/myPage/emoney/my_emoneyPanel.php?tar=EmoneyCharge';

export const DOMEGGOOK_EMONEY_LIST_URL =
  'https://www.domeggook.com/main/myPage/emoney/my_emoneyPanel.php?tar=EmoneyList';

export const WINNING_NICHE_PRESETS: readonly WinningNichePreset[] = [
  {
    id: 'desk-tech',
    label: '데스크테리어·거치대',
    categoryName: '디지털·PC주변',
    keywords: ['노트북거치대', '모니터받침대', '태블릿거치대'],
    targetMarginLabel: '30%+',
    returnRisk: 'LOW',
    rationale: '사이즈·유통기한 클레임이 없고 비파손 금속·ABS 소재 위주라 반품률이 매우 낮다.',
  },
  {
    id: 'kitchen-steel',
    label: '주방·스텐·실리콘',
    categoryName: '주방·생활용품',
    keywords: ['스텐텀블러', '실리콘조리도구', '주방선반'],
    targetMarginLabel: '28%+',
    returnRisk: 'LOW',
    rationale: '유리·도자기 대비 파손 위험이 낮고 반복 수요가 안정적인 고회전 리빙 카테고리다.',
  },
  {
    id: 'storage-gap',
    label: '틈새·수납정리',
    categoryName: '수납·정리',
    keywords: ['틈새수납장', '서랍정리함', '리빙박스'],
    targetMarginLabel: '30%+',
    returnRisk: 'LOW',
    rationale: '객단가 2만~5만원 스위트스팟 비중이 높고 비전기·비인증 안전 품목이다.',
  },
  {
    id: 'camping-gear',
    label: '캠핑·차박소품',
    categoryName: '캠핑·아웃도어',
    keywords: ['캠핑테이블', '캠핑폴딩박스', '캠핑랜턴걸이'],
    targetMarginLabel: '32%+',
    returnRisk: 'LOW',
    rationale: '취미·레저 지불 의향이 높아 마진 방어력이 뛰어나고 단가 형성이 유리하다.',
  },
  {
    id: 'car-organizer',
    label: '차량·정리용품',
    categoryName: '차량용품',
    keywords: ['차량용거치대', '트렁크정리함', '차량수납포켓'],
    targetMarginLabel: '30%+',
    returnRisk: 'LOW',
    rationale: '사계절 꾸준한 검색량과 높은 구매 전환율을 보이며 반품 사유가 적다.',
  },
  {
    id: 'bath-nodrill',
    label: '욕실·무타공수납',
    categoryName: '수납·정리',
    keywords: ['무타공욕실선반', '욕실정리대', '규조토발매트'],
    targetMarginLabel: '28%+',
    returnRisk: 'LOW',
    rationale: '1인 가구·전월세 수요가 탄탄하고 직관적인 문제 해결형 상품이라 전환율이 높다.',
  },
  {
    id: 'pet-care',
    label: '반려동물·위생',
    categoryName: '반려동물',
    keywords: ['강아지노즈워크', '고양이스크래쳐', '반려동물매트'],
    targetMarginLabel: '28%+',
    returnRisk: 'LOW',
    rationale: '충성도 높은 재구매 소비재와 소품 중심이며 사이즈 실패가 적은 품목만 선별한다.',
  },
  {
    id: 'home-fitness',
    label: '홈트·스트레칭',
    categoryName: '건강·피트니스',
    keywords: ['요가매트', '폼롤러', '푸쉬업바'],
    targetMarginLabel: '30%+',
    returnRisk: 'LOW',
    rationale: '비파손 EVA·고무·스틸 소재 중심이며 객단가와 마진율이 모두 안정적이다.',
  },
];

export const HIGH_FRAGILITY_KEYWORDS: readonly string[] = [
  '유리컵',
  '유리병',
  '유리잔',
  '와인잔',
  '도자기',
  '세라믹',
  '전신거울',
  '탁상거울',
  '크리스탈',
  '유리액자',
  '도기화분',
];

export const HIGH_SIZE_RETURN_KEYWORDS: readonly string[] = [
  '원피스',
  '청바지',
  '슬랙스',
  '자켓',
  '코트',
  '패딩',
  '운동화',
  '구두',
  '부츠',
  '샌들',
  '속옷',
  '브라',
  '맨투맨',
  '후드티',
];

export const HIGH_CERT_RISK_KEYWORDS: readonly string[] = [
  '디퓨저',
  '방향제',
  '향초',
  '캔들',
  '탈취제',
  '세제',
  '젖병',
  '이유식',
  '보조배터리',
  '리튬배터리',
  '멀티탭',
  '전기장판',
];

export const IMPORTED_FOOD_CONTACT_KEYWORDS: readonly string[] = [
  '텀블러',
  '보온병',
  '보냉병',
  '머그컵',
  '물병',
  '도마',
  '식기',
  '도시락통',
  '밀폐용기',
];

export const KC_EMC_RISK_KEYWORDS: readonly string[] = [
  '쿨러',
  'usb',
  'led',
  '전동',
  '무선충전',
  '블루투스',
];

export const SUPPLIER_DIRECTORY: readonly SupplierDirectoryEntry[] = [
  {
    source: 'DOMEGGOOK',
    name: '도매꾹·도매매 (Domeggook / Domeme)',
    url: 'https://www.domeggook.com/sc/',
    apiPortalUrl: 'https://openapi.domeggook.com/main/index',
    apiProtocol: 'REST HTTPS Open/Private API (getItemList v4.1, getItemView v4.6, setOrder v4.3)',
    stockSyncSupport: 'REALTIME_API',
    strengths: '국내 최대 B2B 위탁 상품 DB, 낱개 위탁(market=supply) 및 e-money 자동발주 지원',
    stockoutRiskNote: '중소 공급사 혼재로 재고 20개 미만 안전버퍼와 발주 직전 실시간 재조회 필수',
    defaultShippingFeeKrw: 2500,
    taxInvoiceSupported: true,
    connected: false,
    connectionState: 'NOT_CONNECTED',
    connectionMessage: 'Open API 키 및 Private API 승인 상태 확인 전',
    requiredCredentialFields: ['Open/Private API Key (aid)', '도매꾹 회원 ID', '도매꾹 비밀번호'],
    phantomStockoutIncidents: 0,
  },
  {
    source: 'OWNERCLAN',
    name: '오너클랜 (Ownerclan)',
    url: 'https://ownerclan.com/',
    apiPortalUrl: 'https://ownerclan.com/V2/service/api-center-main.php',
    apiProtocol: 'GraphQL B2B API (api.ownerclan.com/v1/graphql - allItems, item, createOrder)',
    stockSyncSupport: 'WEBHOOK_AND_API',
    strengths: '위탁판매 전용 플랫폼, 100% 낱개 발송, 실시간 품절/옵션 변경 웹훅 지원',
    stockoutRiskNote: '공급사 자체 창고 재고 오차 발생 시 즉시 무료반품 전환 및 공급사 페널티 적용',
    defaultShippingFeeKrw: 2500,
    taxInvoiceSupported: true,
    connected: false,
    connectionState: 'NOT_CONNECTED',
    connectionMessage: 'API 계정·토큰 미등록 (API 통합 설정 탭에서 등록 가능)',
    requiredCredentialFields: ['오너클랜 판매자 ID', 'GraphQL JWT / API 토큰'],
    phantomStockoutIncidents: 0,
  },
  {
    source: 'ONCHANNEL',
    name: '온채널 (Onchannel)',
    url: 'https://www.onch3.co.kr/',
    apiPortalUrl: 'https://api.onch3.co.kr/openapi',
    apiProtocol: 'REST Open API v0.1 (api.onch3.co.kr/openapi - Bearer JWT, 상품·판매신청·재고·발주·송장)',
    stockSyncSupport: 'REALTIME_API',
    strengths: '제조사·브랜드 직공급 비중이 높아 마진 방어와 품질·KC인증 신뢰도 우수',
    stockoutRiskNote: '상품상태(1~5)·옵션상태(1~3) 실시간 조회로 품절·단종 즉시 차단 및 재입고 자동 복구 (단일 고정 IP 35.212.218.148 화이트리스트 필요, CIDR 불가)',
    defaultShippingFeeKrw: 3000,
    taxInvoiceSupported: true,
    connected: false,
    connectionState: 'NOT_CONNECTED',
    connectionMessage: 'Open API Bearer JWT 미등록 (마이페이지 > 온채널 API 관리 승인 후 발급)',
    requiredCredentialFields: ['온채널 회원 ID', '온채널 Open API Bearer JWT'],
    phantomStockoutIncidents: 0,
  },
  {
    source: 'DOMETOPIA',
    name: '도매토피아 (Dometopia)',
    url: 'https://www.dometopia.com/',
    apiPortalUrl: 'https://www.dometopia.com/',
    apiProtocol: 'B2B 상품 DB API 및 자동발주 연동',
    stockSyncSupport: 'POLLING_API',
    strengths: '주방·생활·문구·수납 초저가 소싱 강점, 묶음배송·높은 원가 마진율',
    stockoutRiskNote: '저단가 인기품목 회전이 빨라 고빈도 재고 폴링 필수',
    defaultShippingFeeKrw: 2500,
    taxInvoiceSupported: true,
    connected: false,
    connectionState: 'NOT_CONNECTED',
    connectionMessage: 'API 계정·키 미등록 (API 통합 설정 탭에서 등록 가능)',
    requiredCredentialFields: ['도매토피아 회원 ID', '도매 DB API Key'],
    phantomStockoutIncidents: 0,
  },
  {
    source: 'ZENTRADE',
    name: '젠트레이드 (Zentrade)',
    url: 'https://www.zentrade.co.kr/',
    apiPortalUrl: 'https://www.zentrade.co.kr/',
    apiProtocol: 'XML/JSON 상품·재고·주문 연동 API',
    stockSyncSupport: 'POLLING_API',
    strengths: '리빙·홈데코·캠핑·반려동물 특화 낱개 위탁 공급사',
    stockoutRiskNote: '옵션별 재고 불일치 방지 위해 발주 직전 옵션단위 라이브 재고 재확인 필수',
    defaultShippingFeeKrw: 3000,
    taxInvoiceSupported: true,
    connected: false,
    connectionState: 'NOT_CONNECTED',
    connectionMessage: 'API 계정·키 미등록 (API 통합 설정 탭에서 등록 가능)',
    requiredCredentialFields: ['젠트레이드 회원 ID', '젠트레이드 XML/JSON API Key'],
    phantomStockoutIncidents: 0,
  },
];

export const DEFAULT_MARGIN_POLICY: MarginPolicy = {
  taxRegime: 'GENERAL',
  targetNetMarginRate: 0.28,
  minNetMarginRate: 0.22,
  hardFloorMarginRate: 0.18,
  minNetProfitKrw: 4500,
  hardFloorProfitKrw: 3000,
  pgFeeRate: 0.033,
  channelFeeRate: 0.0,
  returnReserveRate: 0.025,
  marketingAllowanceRate: 0.03,
  customerShippingFeeKrw: 3000,
  freeShippingThresholdKrw: 50000,
  remoteAreaSurchargeKrw: 3500,
  maxMarketPriceRatio: 1.08,
  psychologicalEnding: 'END_900',
  minStockThreshold: 20,
  maxSupplierLeadDays: 2.5,
  maxReturnRateThreshold: 0.12,
  minEmoneyBalanceKrw: 200000,
  autoRepriceEnabled: true,
  autoPauseOnMarginBreach: true,
  autoPublishPassingItems: true,
  autoDispatchOrders: true,
  autoHandleClaims: true,
  autoRespondCs: true,
  autoPruneLowPerformers: true,
};

export const ALL_SALES_CHANNELS: readonly SalesChannel[] = [
  'OWN_MALL',
  'COUPANG_WING',
  'NAVER_SMARTSTORE',
  'ELEVEN_ST',
  'GMARKET_AUCTION',
  'KAKAO_TALKSTORE',
  'LOTTE_ON',
];

export const CHANNEL_FEE_PROFILES: Record<SalesChannel, ChannelFeeProfile> = {
  OWN_MALL: {
    channel: 'OWN_MALL',
    label: '모아셀렉트 공식몰',
    baseCommissionRate: 0.0,
    shippingCommissionRate: 0.0,
    pgFeeIncludedInChannelFee: false,
    monthlyFixedFeeKrw: 0,
    monthlyFixedFeeSalesThresholdKrw: 0,
    settlementDaysAfterConfirm: 5,
    autoConfirmDaysAfterDelivery: 7,
    csResponseSlaHours: 24,
    dispatchSlaBusinessDays: 2,
    categoryRates: {},
  },
  COUPANG_WING: {
    channel: 'COUPANG_WING',
    label: '쿠팡 윙 (WING)',
    baseCommissionRate: 0.108,
    shippingCommissionRate: 0.033,
    pgFeeIncludedInChannelFee: true,
    monthlyFixedFeeKrw: 55000,
    monthlyFixedFeeSalesThresholdKrw: 1000000,
    settlementDaysAfterConfirm: 21,
    autoConfirmDaysAfterDelivery: 7,
    csResponseSlaHours: 24,
    dispatchSlaBusinessDays: 2,
    categoryRates: {
      '디지털·PC주변': 0.078,
      '주방·생활용품': 0.098,
      '수납·정리': 0.108,
      '홈데코·조명': 0.108,
      '캠핑·아웃도어': 0.108,
      '차량용품': 0.108,
      '반려동물': 0.108,
      '패션·잡화': 0.108,
      '뷰티·퍼스널케어': 0.096,
      '건강·피트니스': 0.108,
    },
  },
  NAVER_SMARTSTORE: {
    channel: 'NAVER_SMARTSTORE',
    label: '네이버 스마트스토어',
    baseCommissionRate: 0.0563,
    shippingCommissionRate: 0.0363,
    pgFeeIncludedInChannelFee: true,
    monthlyFixedFeeKrw: 0,
    monthlyFixedFeeSalesThresholdKrw: 0,
    settlementDaysAfterConfirm: 2,
    autoConfirmDaysAfterDelivery: 8,
    csResponseSlaHours: 24,
    dispatchSlaBusinessDays: 2,
    categoryRates: {
      '디지털·PC주변': 0.0563,
      '주방·생활용품': 0.0563,
      '수납·정리': 0.0563,
      '홈데코·조명': 0.0563,
      '캠핑·아웃도어': 0.0563,
      '차량용품': 0.0563,
      '반려동물': 0.0563,
      '패션·잡화': 0.0563,
      '뷰티·퍼스널케어': 0.0563,
      '건강·피트니스': 0.0563,
    },
  },
  ELEVEN_ST: {
    channel: 'ELEVEN_ST',
    label: '11번가',
    baseCommissionRate: 0.11,
    shippingCommissionRate: 0.033,
    pgFeeIncludedInChannelFee: true,
    monthlyFixedFeeKrw: 0,
    monthlyFixedFeeSalesThresholdKrw: 0,
    settlementDaysAfterConfirm: 2,
    autoConfirmDaysAfterDelivery: 7,
    csResponseSlaHours: 24,
    dispatchSlaBusinessDays: 2,
    categoryRates: {
      '디지털·PC주변': 0.08,
      '주방·생활용품': 0.11,
      '수납·정리': 0.11,
      '홈데코·조명': 0.12,
      '캠핑·아웃도어': 0.11,
      '차량용품': 0.11,
      '반려동물': 0.11,
      '패션·잡화': 0.13,
      '뷰티·퍼스널케어': 0.11,
      '건강·피트니스': 0.11,
    },
  },
  GMARKET_AUCTION: {
    channel: 'GMARKET_AUCTION',
    label: 'G마켓·옥션 (ESM+)',
    baseCommissionRate: 0.11,
    shippingCommissionRate: 0.033,
    pgFeeIncludedInChannelFee: true,
    monthlyFixedFeeKrw: 0,
    monthlyFixedFeeSalesThresholdKrw: 0,
    settlementDaysAfterConfirm: 2,
    autoConfirmDaysAfterDelivery: 7,
    csResponseSlaHours: 24,
    dispatchSlaBusinessDays: 2,
    categoryRates: {
      '디지털·PC주변': 0.09,
      '주방·생활용품': 0.11,
      '수납·정리': 0.11,
      '홈데코·조명': 0.12,
      '캠핑·아웃도어': 0.11,
      '차량용품': 0.11,
      '반려동물': 0.11,
      '패션·잡화': 0.13,
      '뷰티·퍼스널케어': 0.11,
      '건강·피트니스': 0.11,
    },
  },
  KAKAO_TALKSTORE: {
    channel: 'KAKAO_TALKSTORE',
    label: '카카오톡 쇼핑하기 (톡스토어)',
    baseCommissionRate: 0.088,
    shippingCommissionRate: 0.033,
    pgFeeIncludedInChannelFee: true,
    monthlyFixedFeeKrw: 0,
    monthlyFixedFeeSalesThresholdKrw: 0,
    settlementDaysAfterConfirm: 4,
    autoConfirmDaysAfterDelivery: 7,
    csResponseSlaHours: 24,
    dispatchSlaBusinessDays: 2,
    categoryRates: {
      '디지털·PC주변': 0.088,
      '주방·생활용품': 0.099,
      '수납·정리': 0.099,
      '홈데코·조명': 0.099,
      '캠핑·아웃도어': 0.099,
      '차량용품': 0.099,
      '반려동물': 0.099,
      '패션·잡화': 0.11,
      '뷰티·퍼스널케어': 0.099,
      '건강·피트니스': 0.099,
    },
  },
  LOTTE_ON: {
    channel: 'LOTTE_ON',
    label: '롯데온 (Lotte ON)',
    baseCommissionRate: 0.10,
    shippingCommissionRate: 0.033,
    pgFeeIncludedInChannelFee: true,
    monthlyFixedFeeKrw: 0,
    monthlyFixedFeeSalesThresholdKrw: 0,
    settlementDaysAfterConfirm: 5,
    autoConfirmDaysAfterDelivery: 7,
    csResponseSlaHours: 24,
    dispatchSlaBusinessDays: 2,
    categoryRates: {
      '디지털·PC주변': 0.08,
      '주방·생활용품': 0.10,
      '수납·정리': 0.10,
      '홈데코·조명': 0.11,
      '캠핑·아웃도어': 0.11,
      '차량용품': 0.10,
      '반려동물': 0.10,
      '패션·잡화': 0.12,
      '뷰티·퍼스널케어': 0.10,
      '건강·피트니스': 0.10,
    },
  },
};

export const COUPANG_DISPLAY_CATEGORY_CODES: Record<string, string> = {
  '주방·생활용품': '77832',
  '수납·정리': '78415',
  '디지털·PC주변': '62895',
  '홈데코·조명': '77421',
  '캠핑·아웃도어': '79204',
  '차량용품': '79611',
  '반려동물': '80123',
  '패션·잡화': '69182',
  '뷰티·퍼스널케어': '56137',
  '건강·피트니스': '79388',
};

// Verified live against Naver Commerce API (/external/v1/categories?last=true)
export const NAVER_LEAF_CATEGORY_IDS: Record<string, string> = {
  '주방·생활용품': '50004540',
  '디지털·PC주변': '50001581',
  '수납·정리': '50002467',
  '홈데코·조명': '50003332',
  '캠핑·아웃도어': '50009361',
  '차량용품': '50004113',
  '반려동물': '50006674',
  '건강·피트니스': '50001527',
  '패션·잡화': '50015340',
  '뷰티·퍼스널케어': '50004379',
};

export const CATEGORY_RETURN_RESERVE_RATES: Record<string, number> = {
  '주방·생활용품': 0.02,
  '수납·정리': 0.02,
  '디지털·PC주변': 0.03,
  '홈데코·조명': 0.025,
  '캠핑·아웃도어': 0.028,
  '차량용품': 0.025,
  '반려동물': 0.022,
  '패션·잡화': 0.045,
  '뷰티·퍼스널케어': 0.03,
  '건강·피트니스': 0.028,
};

export const PROHIBITED_ADVERTISING_TERMS: readonly string[] = [
  '완치',
  '치료효과',
  '암예방',
  '암 예방',
  '아토피 치료',
  '100% 살균',
  '의료기기 인증없이',
  '특효',
  '질병예방',
  '면역력 치료',
  '의약품 수준',
  '기적의',
  '혈압강하',
  '당뇨 개선',
  '무허가 의료기기',
  '체온 측정 치료',
  '혈압 측정기',
  '저주파 치료기',
  '생활화학 미인증',
];

export const PROTECTED_BRAND_TERMS: readonly string[] = [
  '삼성',
  'samsung',
  '갤럭시',
  'galaxy',
  '애플',
  'apple',
  '에어팟',
  '아이폰',
  '맥북',
  'macbook',
  '아이패드',
  'ipad',
  '나이키',
  'nike',
  '아디다스',
  'adidas',
  '다이슨',
  'dyson',
  '샤넬',
  'chanel',
  '구찌',
  'gucci',
  '루이비통',
  '디즈니',
  'disney',
  '산리오',
  'sanrio',
  '포켓몬',
  'pokemon',
  '레고',
  'lego',
  '스타벅스',
  'starbucks',
  '카카오프렌즈',
];

export const RESTRICTED_CATEGORY_KEYWORDS: readonly string[] = [
  '성인용품',
  '담배',
  '전자담배',
  '의약품',
  '전문의약품',
  '총포',
  '도검',
  '화약',
  '마약',
  '가품',
  '레플리카',
  '이미테이션',
];

export const CUSTOM_B2B_KEYWORDS: readonly string[] = [
  '주문제작',
  '레이저 각인',
  '인쇄 제작',
  '로고 인쇄',
  '판촉물',
  '기념품 제작',
  '답례품 제작',
  '맞춤제작',
  '단체인쇄',
  '인쇄제작',
];

export const TITLE_SPAM_PATTERNS: readonly RegExp[] = [
  /\[[^\]]*(무료배송|당일출고|특가|최저가|도매|공급|할인|이벤트|사은품|인기|강력추천)[^\]]*\]/gi,
  /\([^)]*(도매가|위탁|배송대행|최저가|초특가|한정수량)[^)]*\)/gi,
  /(★+|☆+|♥+|♡+|◆+|◇+|■+|●+|!{2,}|\?{2,})/g,
  /(무조건|초특가|폭탄세일|대박|강추|최저가보장|도매꾹|도매매)/gi,
];

export const JEJU_POSTAL_PREFIXES: readonly string[] = [
  '630',
  '631',
  '632',
  '633',
  '634',
  '635',
  '636',
];

export const REMOTE_ISLAND_POSTAL_PREFIXES: readonly string[] = [
  '231', // 인천 옹진군
  '402', // 울릉군
  '530', // 경남 통영 도서
  '588', // 전남 신안군
  '591', // 전남 완도 도서
];

export const REMOTE_POSTAL_PREFIXES: readonly string[] = [
  ...JEJU_POSTAL_PREFIXES,
  ...REMOTE_ISLAND_POSTAL_PREFIXES,
];

export function isJejuPostalCode(postalCode: string): boolean {
  const normalized = postalCode.trim();
  return JEJU_POSTAL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function isRemoteIslandPostalCode(postalCode: string): boolean {
  const normalized = postalCode.trim();
  return REMOTE_ISLAND_POSTAL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function isRemotePostalCode(postalCode: string): boolean {
  const normalized = postalCode.trim();
  return REMOTE_POSTAL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function getChannelCommissionRate(channel: SalesChannel, categoryName?: string): number {
  const profile = CHANNEL_FEE_PROFILES[channel];
  if (categoryName && categoryName in profile.categoryRates) {
    return profile.categoryRates[categoryName] ?? profile.baseCommissionRate;
  }
  return profile.baseCommissionRate;
}
