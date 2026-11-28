import type {
  ClaimFault,
  ClaimReason,
  ClaimType,
  CsCategory,
  OrderRecord,
  OrderStatus,
} from '../types.js';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PAID: ['SUPPLIER_ORDERED', 'MARGIN_HOLD', 'AWAITING_EMONEY', 'CANCELLED', 'REFUNDED'],
  MARGIN_HOLD: ['SUPPLIER_ORDERED', 'CANCELLED', 'REFUNDED'],
  AWAITING_EMONEY: ['SUPPLIER_ORDERED', 'CANCELLED', 'REFUNDED'],
  SUPPLIER_ORDERED: ['SHIPPED', 'CANCELLED', 'REFUNDED'],
  SHIPPED: ['DELIVERED', 'RETURN_REQUESTED', 'EXCHANGE_IN_PROGRESS'],
  DELIVERED: ['PURCHASE_CONFIRMED', 'RETURN_REQUESTED', 'EXCHANGE_IN_PROGRESS'],
  PURCHASE_CONFIRMED: ['RETURN_REQUESTED'],
  CANCELLED: ['REFUNDED'],
  RETURN_REQUESTED: ['RETURN_COLLECTING', 'REFUNDED'],
  RETURN_COLLECTING: ['REFUNDED'],
  REFUNDED: [],
  EXCHANGE_IN_PROGRESS: ['SUPPLIER_ORDERED', 'DELIVERED', 'REFUNDED'],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

export function determineClaimFault(reason: ClaimReason): ClaimFault {
  switch (reason) {
    case 'CHANGE_OF_MIND':
      return 'CUSTOMER';
    case 'DEFECTIVE':
    case 'WRONG_ITEM':
    case 'SHIPPING_DAMAGE':
    case 'DELAYED_SHIPPING':
    case 'SUPPLIER_STOCKOUT_ERROR':
      return 'SUPPLIER';
  }
}

export interface ClaimFinancialResolution {
  effectiveType: ClaimType;
  fault: ClaimFault;
  deductedShippingFeeKrw: number;
  refundAmountKrw: number;
  supplierLossKrw: number;
  nextOrderStatus: OrderStatus;
  autoActionSummary: string;
}

export function resolveClaimAutomatically(params: {
  order: OrderRecord;
  requestedType: ClaimType;
  reason: ClaimReason;
  roundTripReturnShippingKrw: number;
}): ClaimFinancialResolution {
  const { order, requestedType, reason, roundTripReturnShippingKrw } = params;
  const fault = determineClaimFault(reason);

  // Rule NAVER-ORDER-001 / WING-RETURN-001: Cancellation after SHIPPED converts automatically to RETURN
  const isAlreadyShipped =
    order.status === 'SHIPPED' ||
    order.status === 'DELIVERED' ||
    order.status === 'PURCHASE_CONFIRMED';

  if (requestedType === 'CANCEL' && !isAlreadyShipped) {
    return {
      effectiveType: 'CANCEL',
      fault,
      deductedShippingFeeKrw: 0,
      refundAmountKrw: order.totalPaidKrw,
      supplierLossKrw: 0,
      nextOrderStatus: 'REFUNDED',
      autoActionSummary:
        order.status === 'SUPPLIER_ORDERED'
          ? '공급사 출고 전 발주 자동 취소 및 고객 결제액 100% 즉시 환불 완료'
          : '발주 대기 주문 자동 취소 및 고객 결제액 100% 즉시 환불 완료',
    };
  }

  const effectiveType: ClaimType =
    requestedType === 'CANCEL' && isAlreadyShipped ? 'RETURN' : requestedType;

  if (effectiveType === 'EXCHANGE') {
    const deducted = fault === 'CUSTOMER' ? roundTripReturnShippingKrw : 0;
    return {
      effectiveType: 'EXCHANGE',
      fault,
      deductedShippingFeeKrw: deducted,
      refundAmountKrw: 0,
      supplierLossKrw: fault === 'SUPPLIER' ? roundTripReturnShippingKrw : 0,
      nextOrderStatus: 'EXCHANGE_IN_PROGRESS',
      autoActionSummary:
        fault === 'SUPPLIER'
          ? '공급사 귀책(불량·오배송·파손) 자동 판정: 고객 부담 0원, 공급사 클레임 접수 및 교환 재발주 자동 진행'
          : `단순변심 교환 자동 접수: 왕복 배송비 ${deducted.toLocaleString()}원 안내 및 회수 지시`,
    };
  }

  // RETURN path
  const deductedShippingFeeKrw =
    fault === 'CUSTOMER'
      ? Math.min(order.totalPaidKrw, roundTripReturnShippingKrw)
      : 0;
  const refundAmountKrw = Math.max(0, order.totalPaidKrw - deductedShippingFeeKrw);
  const supplierLossKrw =
    fault === 'SUPPLIER'
      ? order.supplierShippingFeeKrw + Math.round(roundTripReturnShippingKrw / 2)
      : 0;

  return {
    effectiveType: 'RETURN',
    fault,
    deductedShippingFeeKrw,
    refundAmountKrw,
    supplierLossKrw,
    nextOrderStatus: 'RETURN_COLLECTING',
    autoActionSummary:
      fault === 'CUSTOMER'
        ? `단순변심 반품 자동 승인: 왕복 반품배송비 ${deductedShippingFeeKrw.toLocaleString()}원 차감 후 ${refundAmountKrw.toLocaleString()}원 환불 예정 (공급사 반품지 자동 회수 접수)`
        : `공급사 귀책(${reason}) 자동 판정: 고객 부담금 0원, 전액 ${refundAmountKrw.toLocaleString()}원 환불 및 공급사 반품 클레임·신뢰도 페널티 자동 반영`,
  };
}

export interface CsAutoReplyResult {
  category: CsCategory;
  confidenceScore: number;
  shouldEscalate: boolean;
  replyText: string;
}

export function classifyAndDraftCsReply(params: {
  subject: string;
  message: string;
  order?: OrderRecord | null;
}): CsAutoReplyResult {
  const combined = `${params.subject} ${params.message}`.toLowerCase();
  const order = params.order ?? null;

  let category: CsCategory = 'OTHER';
  if (/(배송|송장|언제|출고|택배|도착|추적)/.test(combined)) {
    category = 'SHIPPING';
  } else if (/(취소|반품|환불|교환|불량|파손|오배송|변심)/.test(combined)) {
    category = 'CANCEL_RETURN';
  } else if (/(영수증|세금계산서|현금영수증|증빙|카드전표)/.test(combined)) {
    category = 'TAX_RECEIPT';
  } else if (/(재고|옵션|사이즈|색상|입고|구성|kc|인증)/.test(combined)) {
    category = 'PRODUCT_OPTION';
  }

  // Detect high-risk legal or dispute language -> escalate while still sending SLA-compliant first response
  const hasDisputeSignal = /(소비자원|고소|신고|내용증명|변호사|사기|피해보상)/.test(combined);
  if (hasDisputeSignal) {
    return {
      category,
      confidenceScore: 0.45,
      shouldEscalate: true,
      replyText:
        '안녕하세요. 모아셀렉트 고객센터입니다. 접수해주신 사안은 전담 책임자 긴급 확인 대상으로 즉시 배정되었습니다. 관련 주문 및 공급사 출고 이력을 정밀 확인한 뒤 영업시간 기준 최우선으로 안내드리겠습니다.',
    };
  }

  if (category === 'SHIPPING') {
    if (order) {
      if (order.trackingNumber && order.courierName) {
        return {
          category,
          confidenceScore: 0.96,
          shouldEscalate: false,
          replyText: `안녕하세요. 주문번호 ${order.orderNumber} 상품은 ${order.courierName} (운송장번호: ${order.trackingNumber})으로 정상 출고되었습니다. 현재 상태는 [${order.status}]이며, 스토어 상단 '주문·배송 조회' 메뉴에서 실시간 배송 흐름을 확인하실 수 있습니다.`,
        };
      }
      return {
        category,
        confidenceScore: 0.91,
        shouldEscalate: false,
        replyText: `안녕하세요. 주문번호 ${order.orderNumber} 건은 현재 [${order.status}] 단계로 공급사 자동 발주가 진행 중입니다. 출고 예정 마감(${new Date(order.slaDispatchDeadlineAt).toLocaleDateString('ko-KR')}) 이내에 송장번호가 자동 등록되며 등록 즉시 안내드리겠습니다.`,
      };
    }
    return {
      category,
      confidenceScore: 0.84,
      shouldEscalate: false,
      replyText:
        '안녕하세요. 모아셀렉트 결제 완료 주문은 영업일 기준 1~2일 이내 자동 출고됩니다. 주문번호를 함께 남겨주시면 실시간 송장번호와 출고 단계를 즉시 조회해 안내드립니다.',
    };
  }

  if (category === 'CANCEL_RETURN') {
    const orderHint = order
      ? `주문번호 ${order.orderNumber} (현재 상태: ${order.status}) 기준으로 `
      : '';
    return {
      category,
      confidenceScore: 0.92,
      shouldEscalate: false,
      replyText: `안녕하세요. ${orderHint}취소·반품·교환은 '주문·배송 조회' 페이지에서 즉시 원클릭 접수하실 수 있습니다. 송장 등록 전 취소는 100% 즉시 환불되며, 출고 이후 단순 변심은 왕복 배송비 차감 후 환불, 상품 불량·오배송·파손은 고객 부담금 0원으로 전액 환불 또는 교환이 자동 처리됩니다.`,
    };
  }

  if (category === 'TAX_RECEIPT') {
    return {
      category,
      confidenceScore: 0.95,
      shouldEscalate: false,
      replyText:
        '안녕하세요. 모아셀렉트 모든 결제 건은 신용카드 매출전표 및 현금영수증이 자동 발급되며, 사업자 지출증빙 또는 세금계산서 발급도 국세청 연동 원장을 통해 정상 처리됩니다. 사업자등록번호와 이메일을 회신해주시면 추가 발행 내역을 바로 발송해드립니다.',
    };
  }

  if (category === 'PRODUCT_OPTION') {
    return {
      category,
      confidenceScore: 0.86,
      shouldEscalate: false,
      replyText:
        '안녕하세요. 모아셀렉트 스토어에 노출되는 모든 옵션과 재고는 공급사 실시간 연동으로 매 주기 자동 동기화됩니다. 선택 가능한 옵션은 현재 즉시 출고 가능한 재고가 확보된 상품이며, 품절 옵션은 재입고 시 자동 복구됩니다.',
    };
  }

  return {
    category,
    confidenceScore: 0.68,
    shouldEscalate: true,
    replyText:
      '안녕하세요. 모아셀렉트 고객센터입니다. 문의 내용이 정상 접수되었습니다. 담당 운영자가 내용을 확인하여 24시간 SLA 이내에 정확한 답변을 드리겠습니다.',
  };
}
