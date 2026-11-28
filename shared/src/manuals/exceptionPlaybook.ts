export interface ConsignmentExceptionScenario {
  code: string;
  stage:
    | 'SOURCING_LEGAL'
    | 'INVENTORY_SYNC'
    | 'ORDER_DISPATCH'
    | 'SHIPPING_DELIVERY'
    | 'RETURN_EXCHANGE'
    | 'SETTLEMENT_DISPUTE';
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  title: string;
  realWorldCause: string;
  financialOrPenaltyRisk: string;
  automatedResponse: string;
  customerBurdenRule: string;
  supplierAccountabilityRule: string;
  enforcedByModule: string;
}

export const CONSIGNMENT_EXCEPTION_PLAYBOOK: readonly ConsignmentExceptionScenario[] = [
  {
    code: 'EX-01',
    stage: 'INVENTORY_SYNC',
    severity: 'CRITICAL',
    title: '업체측 유령재고·창고 재고오류 (PHANTOM_STOCKOUT)',
    realWorldCause:
      '온라인 API 재고는 정상이었으나 공급사 실제 물류창고 재고가 소진되어 발주가 거절되거나 결품이 발생함.',
    financialOrPenaltyRisk:
      '판매자 귀책 품절취소로 마켓 셀러점수 급락, 고객 불만 폭주, 출고지연 페널티 연쇄 발생.',
    automatedResponse:
      '발주 직전 라이브 재조회로 즉시 포착 → 7대 채널 0초 품절 전환 → 고객 0원 무료 전액 환불 → 사과 CS 자동 발송 → 공급사 유령재고 카운트 누적 및 반복 시 자동 격리.',
    customerBurdenRule: '고객 부담금 0원 (초도 배송비 포함 100% 무료 취소/무료 반품)',
    supplierAccountabilityRule: '유령재고 사고 이력 누적, 3회 초과 시 해당 공급사 자동 블랙리스트',
    enforcedByModule: 'AutopilotService.dispatchOrderToSupplier (P3/P12)',
  },
  {
    code: 'EX-02',
    stage: 'SHIPPING_DELIVERY',
    severity: 'CRITICAL',
    title: '가송장(허위 임시 송장) 입력 사고 원천 금지',
    realWorldCause:
      '출고 지연을 숨기려 임의 번호나 미집화 송장을 먼저 입력했다가 마켓 모니터링에 적발됨.',
    financialOrPenaltyRisk:
      '스토어 영구 정지, 상품 노출 전면 제한, 소비자원 민원 접수.',
    automatedResponse:
      '가송장 생성 기능을 코드 수준에서 원천 금지하고, 공급사 실제 택배사·송장 확보 전까지 발송처리 차단. 기한 초과 임박 시 정직한 지연 안내 CS 및 발송기한 연장 프로세스 자동 트리거.',
    customerBurdenRule: '지연 사유로 취소 요청 시 0원 무료 취소 보장',
    supplierAccountabilityRule: 'SLA 출고지연 건 자동 기록 및 공급사 출고 신뢰도 감점',
    enforcedByModule: 'AutopilotService.runTrackingAndFulfillmentSync (P4)',
  },
  {
    code: 'EX-03',
    stage: 'RETURN_EXCHANGE',
    severity: 'HIGH',
    title: '반품지 불일치·미아 반송 사고 방지',
    realWorldCause:
      '실제 출고 물류창고가 아닌 판매자 사무실이나 본사 주소로 반품되어 택배가 분실·지연됨.',
    financialOrPenaltyRisk:
      '반품 입고 미확인으로 환불 지연 제재, 이중 배송비 손실, 상품 분실.',
    automatedResponse:
      '상품 등록 시 공급사별 반품 수거지 코드(returnCenterCode)를 강제 검증(WING-NOTICE-001)하고, 반품 승인 시 해당 상품의 실제 공급사 반품지 주소를 자동 바인딩.',
    customerBurdenRule: '사전 지정 공급사 반품지로 자동 수거 지시',
    supplierAccountabilityRule: '공급사 반품지 변경 시 스키마·설정 동기화 경보 발생',
    enforcedByModule: 'auditItemAgainstChannelManual & submitCustomerClaim (P7)',
  },
  {
    code: 'EX-04',
    stage: 'SHIPPING_DELIVERY',
    severity: 'HIGH',
    title: '고객 수취거부·주소 오기입·연락두절 반송',
    realWorldCause:
      '고객 부재·오주소·단순 수취거부로 상품이 공급사 창고로 반송되었으나 주문자 식별이 안 됨.',
    financialOrPenaltyRisk:
      '왕복 배송비 판매자 전액 손실 및 미식별 반송품 장기 방치·폐기.',
    automatedResponse:
      '반송 감지 즉시 원송장번호·수령인·주문번호를 공급사 클레임 큐에 자동 통보하고, 단순변심 기준 왕복 배송비 차감 정산을 자동 계산.',
    customerBurdenRule: '고객 귀책 수취거부 시 왕복 배송비 차감 후 잔액 환불',
    supplierAccountabilityRule: '반송 입고 확인 후 공급가 환불 정산 연동',
    enforcedByModule: 'resolveClaimAutomatically (P7)',
  },
  {
    code: 'EX-05',
    stage: 'RETURN_EXCHANGE',
    severity: 'HIGH',
    title: '복수 주문 부분취소·부분반품 시 무료배송 조건 붕괴',
    realWorldCause:
      '5만원 이상 무료배송 주문 중 일부 품목만 취소·반품하여 잔여 결제액이 무료배송 기준 미만으로 하락함.',
    financialOrPenaltyRisk:
      '초도 배송비 3,000원이 미회수되어 건당 순이익이 적자로 전환됨.',
    automatedResponse:
      '부분취소/부분반품 정산 시 잔여 실결제액을 재계산해 무료배송 기준 미달 시 초도 배송비 자동 차감(단, 공급사 불량·재고오류 귀책이면 0원 면제).',
    customerBurdenRule: '단순변심으로 무료배송 기준 붕괴 시 초도 배송비 포함 차감, 공급사 귀책 시 0원',
    supplierAccountabilityRule: '이미 집화된 품목은 부분취소 대신 반품 절차로 자동 전환',
    enforcedByModule: 'resolveClaimAutomatically & OrderStateMachine (P6/P7)',
  },
  {
    code: 'EX-06',
    stage: 'ORDER_DISPATCH',
    severity: 'HIGH',
    title: '타 공급사 상품 장바구니 합배송 불가·배송비 역마진',
    realWorldCause:
      '서로 다른 도매처 상품을 고객이 한 번에 주문했으나 배송비를 1회만 받아 택배비 적자 발생.',
    financialOrPenaltyRisk:
      '공급사 수만큼 추가 택배비(건당 2,500~3,000원)가 판매자 마진에서 유출됨.',
    automatedResponse:
      '주문 생성 시 공급사 ID(`supplierId`)별로 실출고 배송비를 분리 합산해 마진을 검증하고, 묶음배송 불가 시 분리 발주 및 고객 분할배송 안내를 자동 생성.',
    customerBurdenRule: '상품 상세·결제창에 공급사별 개별 출고 안내 고지',
    supplierAccountabilityRule: '동일 공급사 묶음 가능(canMergeShipping=true) 건만 합포장 적용',
    enforcedByModule: 'AutopilotService.createOrderAndAutoDispatch (P3)',
  },
  {
    code: 'EX-07',
    stage: 'RETURN_EXCHANGE',
    severity: 'CRITICAL',
    title: '공급사 옵션 오출고·타인 상품 오배송',
    realWorldCause:
      '물류창고 피킹 실수로 주문한 색상·사이즈가 아닌 다른 상품이 고객에게 배송됨.',
    financialOrPenaltyRisk:
      '왕복 배송비 분쟁, 악성 1점 리뷰, 교환 지연으로 인한 환불 강제.',
    automatedResponse:
      '오배송(WRONG_ITEM) 접수 즉시 fault=SUPPLIER, 고객 부담금 0원 확정 → 공급사 귀책 클레임 번호 자동 발급 → 무료 맞교환 또는 전액 환불 및 원장 손실 자동 추적.',
    customerBurdenRule: '고객 부담금 0원 (완전 무료 반품·무료 맞교환)',
    supplierAccountabilityRule: '왕복 배송비 및 오출고 비용 공급사 청구, 공급사 반품률 패널티 반영',
    enforcedByModule: 'resolveClaimAutomatically & submitCustomerClaim (P7)',
  },
  {
    code: 'EX-08',
    stage: 'RETURN_EXCHANGE',
    severity: 'HIGH',
    title: '배송 중 택배 파손 및 제조 초기 불량',
    realWorldCause:
      '완충 포장 부실 또는 운송 충격으로 상품이 파손되어 도착함.',
    financialOrPenaltyRisk:
      '공급사·택배사 간 책임 떠넘기기로 처리 지연 및 판매자 사비 부담.',
    automatedResponse:
      '파손/불량(SHIPPING_DAMAGE/DEFECTIVE) 접수 시 고객에게 0원 선환불·교환을 우선 보장하고, 파손·박스 증빙 요청 CS와 공급사/택배사 보상 클레임을 동시 접수.',
    customerBurdenRule: '고객 부담금 0원 (무료 반품/교환/전액 환불)',
    supplierAccountabilityRule: '공급사 귀책 클레임 자동 생성 및 원장 claimLossKrw 집계',
    enforcedByModule: 'submitCustomerClaim & submitCsTicket (P7/P8)',
  },
  {
    code: 'EX-09',
    stage: 'INVENTORY_SYNC',
    severity: 'CRITICAL',
    title: '공급사 갑작스러운 폐업·연락두절·영구 단종',
    realWorldCause:
      '주력 판매 상품의 도매처가 예고 없이 폐업하거나 영구 품절로 거래를 중단함.',
    financialOrPenaltyRisk:
      '신규 주문 연속 품절취소, 기출고 주문 A/S 및 반품 회수 불가.',
    automatedResponse:
      '공급사 API 연속 실패 또는 유령재고 반복 감지 시 해당 공급사 소속 전 상품을 7대 판매 채널에서 일괄 긴급 판매중지(RETIRED/OUT_OF_STOCK)하고 대체 소싱처 매칭 큐 생성.',
    customerBurdenRule: '미출고 주문 전액 0원 즉시 환불',
    supplierAccountabilityRule: '공급사 전체 상품 자동 격리 및 재소싱 차단',
    enforcedByModule: 'AutopilotService.runCatalogPruning (P10)',
  },
  {
    code: 'EX-10',
    stage: 'RETURN_EXCHANGE',
    severity: 'MEDIUM',
    title: '반품 택배 회수 지연·기사 미방문·환불기한 임박',
    realWorldCause:
      '반품 접수 후 수거 택배사가 방문하지 않아 마켓 환불 처리 기한(3영업일)을 초과함.',
    financialOrPenaltyRisk:
      '오픈마켓 강제 직권환불 및 판매자 페널티 부여.',
    automatedResponse:
      'RETURN_COLLECTING 상태 장기 체류 건을 오토파일럿이 감지해 재수거 알림 및 편의점 반품 안내 CS를 자동 발송.',
    customerBurdenRule: '고객 불편 최소화를 위한 대체 수거 안내',
    supplierAccountabilityRule: '공급사 지정 택배사 수거 이행 추적',
    enforcedByModule: 'AutopilotService.runFullAutopilotCycle (P7/P8)',
  },
  {
    code: 'EX-11',
    stage: 'SOURCING_LEGAL',
    severity: 'CRITICAL',
    title: '화평법(생활화학제품)·식약처·의료기기법 무허가 판매 차단',
    realWorldCause:
      '방향제·탈취제·세제(환경부 승인 누락) 또는 체온계·혈압계·저주파마사지기 등 의료기기 오인 상품이 도매 DB에 섞여 등록됨.',
    financialOrPenaltyRisk:
      '의료기기법(5년 이하 징역/5천만원 이하 벌금), 화평법 과태료, 계정 영구 정지.',
    automatedResponse:
      'Gate 2 ComplianceScreener가 의료기기·화학·과대광고 금지어와 KC인증번호 형식을 사전 전수 검사해 100% 자동 탈락 처리.',
    customerBurdenRule: '불법·미인증 상품 스토어 노출 자체를 원천 차단',
    supplierAccountabilityRule: '미인증 공급 상품 REJECTED 감사 로그 영구 보존',
    enforcedByModule: 'ComplianceEngine.screenCompliance (Gate 2)',
  },
  {
    code: 'EX-12',
    stage: 'ORDER_DISPATCH',
    severity: 'HIGH',
    title: '쿠팡 아이템위너 악성 매칭·역마진 가격전쟁',
    realWorldCause:
      '경쟁 셀러가 동일 카탈로그에 1원 낮게 매칭해 위너를 탈취하거나 무리한 최저가 경쟁을 유도함.',
    financialOrPenaltyRisk:
      '자동 최저가 추종 시 역마진 출혈 판매 발생.',
    automatedResponse:
      'hardFloorMarginRate(18%) 및 hardFloorProfitKrw(3,000원) 미만으로는 절대 가격 인하 금지. 방어선 붕괴 시 자동 판매중지(PAUSED_MARGIN_BREACH)로 손실 원천 차단.',
    customerBurdenRule: '정상 마진 검증 상품만 노출',
    supplierAccountabilityRule: '공급가 인상 시 시장가 상한 내 재가격 또는 즉시 중지',
    enforcedByModule: 'AutopilotService.runRealTimeInventoryAndMarginSync (P2)',
  },
  {
    code: 'EX-13',
    stage: 'SOURCING_LEGAL',
    severity: 'CRITICAL',
    title: '지식재산권(상표권·저작권·디자인권) 침해 신고 및 내용증명 긴급 대응',
    realWorldCause:
      '타사 등록상표·캐릭터·촬영 이미지를 포함한 공급사 상품으로 권리자 신고 또는 내용증명이 접수됨.',
    financialOrPenaltyRisk:
      '합의금·손해배상 청구, 형사 고소, 마켓 연관계정 전체 정지.',
    automatedResponse:
      '사전 Gate 2 보호상표 차단 + 사후 긴급 킬스위치 API(`POST /api/admin/exceptions/ip-killswitch`)로 문제 키워드·공급사 상품을 7대 채널에서 1초 만에 일괄 내림 및 매입증빙 원장 보존.',
    customerBurdenRule: '기주문 건 정상 처리 또는 무료 취소',
    supplierAccountabilityRule: '문제 공급사 정품 소명서 요청 및 상품 영구 퇴출(RETIRED)',
    enforcedByModule: 'ComplianceEngine & IP Emergency Kill-Switch',
  },
  {
    code: 'EX-14',
    stage: 'SETTLEMENT_DISPUTE',
    severity: 'MEDIUM',
    title: '택배사 파업·천재지변·마켓 전산장애 및 악성 블랙컨슈머 분쟁',
    realWorldCause:
      '불가항력 물류 마비 또는 법적 위협(소비자원·고소·피해보상)이 포함된 고위험 클레임이 접수됨.',
    financialOrPenaltyRisk:
      '무대응 시 마켓 페널티 확정 또는 분쟁 확산.',
    automatedResponse:
      'CS 자동분류기가 법적 분쟁 키워드를 감지하면 24시간 SLA 준수 1차 접수 답변을 즉시 발송함과 동시에 ESCALATED 상태로 운영자 최우선 경보에 격상.',
    customerBurdenRule: '24시간 SLA 1차 접수 보장 및 증빙 기반 공정 처리',
    supplierAccountabilityRule: '출고·포장·송장 이력 전체 감사 로그 자동 보존',
    enforcedByModule: 'classifyAndDraftCsReply (P8)',
  },
];
