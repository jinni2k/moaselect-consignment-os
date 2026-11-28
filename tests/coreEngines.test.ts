import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  SELLER_MANUAL_RULES,
  calculateMarginBreakdown,
  canTransitionOrder,
  classifyAndDraftCsReply,
  compareMultiChannelMargins,
  evaluateSupplierItem,
  resolveClaimAutomatically,
  sanitizeProductTitle,
  screenCompliance,
  solveBestShippingAndPrice,
  type OrderRecord,
  type SupplierItemRaw,
} from '../shared/src/index.js';

function makeValidItem(overrides: Partial<SupplierItemRaw> = {}): SupplierItemRaw {
  return {
    supplierItemNo: '39012841',
    market: 'supply',
    title: '[당일출고] 스텐 304 진공 보온 텀블러 900ml 손잡이형 ★특가★',
    categoryCode: '01_04_02_00_00',
    categoryName: '주방·생활용품',
    supplyPriceKrw: 9800,
    marketReferencePriceKrw: 24900,
    minOrderQty: 1,
    stockQty: 185,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: false,
    kcCertNumber: null,
    originCountry: '대한민국',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 2500,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 3500,
    returnShippingFeeKrw: 3000,
    supplierId: 'sup_kitchen_01',
    supplierName: '한빛리빙유통',
    supplierGrade: 'PLATINUM',
    avgDispatchDays: 1.1,
    supplierReturnRate: 0.018,
    demandScore: 88,
    thumbnailUrl: 'https://example.com/tumbler.png',
    imageUrls: ['https://example.com/tumbler.png'],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '이중 진공 스테인리스 304 구조로 보온과 보냉 성능이 우수합니다.',
    options: [
      { optionCode: 'OPT-BLK', optionName: '매트 블랙 900ml', priceDeltaKrw: 0, stockQty: 95, active: true },
      { optionCode: 'OPT-IVR', optionName: '웜 아이보리 900ml', priceDeltaKrw: 500, stockQty: 90, active: true },
    ],
    keywords: ['텀블러', '보온병', '스텐304'],
    sourceUrl: 'https://domeggook.com/39012841',
    fetchedAt: '2026-11-28T00:00:00.000Z',
    ...overrides,
  };
}

describe('MarginEngine - Korean Consignment Tax & Multi-Channel Precision', () => {
  it('solves optimal selling price satisfying both target margin rate and minimum profit with END_900 rounding', () => {
    const solved = solveBestShippingAndPrice({
      supplyPriceKrw: 9800,
      supplierShippingFeeKrw: 2500,
      marketReferencePriceKrw: 24900,
      taxInvoiceAvailable: true,
      categoryName: '주방·생활용품',
      salesChannel: 'OWN_MALL',
      policy: DEFAULT_MARGIN_POLICY,
    });

    expect(solved.sellingPriceKrw % 1000).toBe(900);
    expect(solved.margin.netMarginRate).toBeGreaterThanOrEqual(DEFAULT_MARGIN_POLICY.targetNetMarginRate);
    expect(solved.margin.netProfitKrw).toBeGreaterThanOrEqual(DEFAULT_MARGIN_POLICY.minNetProfitKrw);
    expect(solved.margin.isMarginSafe).toBe(true);
    expect(solved.margin.vatOutputKrw).toBeGreaterThan(solved.margin.vatInputKrw);
  });

  it('penalizes non-tax-invoice suppliers under GENERAL tax regime and marks margin unsafe', () => {
    const withInvoice = calculateMarginBreakdown({
      sellingPriceKrw: 22900,
      customerShippingFeeKrw: 3000,
      supplyPriceKrw: 9800,
      supplierShippingFeeKrw: 2500,
      marketReferencePriceKrw: 24900,
      taxInvoiceAvailable: true,
      categoryName: '주방·생활용품',
      salesChannel: 'OWN_MALL',
      policy: DEFAULT_MARGIN_POLICY,
    });

    const withoutInvoice = calculateMarginBreakdown({
      sellingPriceKrw: 22900,
      customerShippingFeeKrw: 3000,
      supplyPriceKrw: 9800,
      supplierShippingFeeKrw: 2500,
      marketReferencePriceKrw: 24900,
      taxInvoiceAvailable: false,
      categoryName: '주방·생활용품',
      salesChannel: 'OWN_MALL',
      policy: DEFAULT_MARGIN_POLICY,
    });

    expect(withoutInvoice.vatPayableKrw).toBeGreaterThan(withInvoice.vatPayableKrw + 900);
    expect(withoutInvoice.netProfitKrw).toBeLessThan(withInvoice.netProfitKrw);
    expect(withoutInvoice.isMarginSafe).toBe(false);
    expect(withoutInvoice.breachReason).toContain('세금계산서');
  });

  it('calculates lower VAT burden under SIMPLIFIED tax regime than GENERAL regime', () => {
    const general = calculateMarginBreakdown({
      sellingPriceKrw: 24900,
      customerShippingFeeKrw: 3000,
      supplyPriceKrw: 10000,
      supplierShippingFeeKrw: 2500,
      marketReferencePriceKrw: 26000,
      taxInvoiceAvailable: true,
      salesChannel: 'OWN_MALL',
      policy: { ...DEFAULT_MARGIN_POLICY, taxRegime: 'GENERAL' },
    });

    const simplified = calculateMarginBreakdown({
      sellingPriceKrw: 24900,
      customerShippingFeeKrw: 3000,
      supplyPriceKrw: 10000,
      supplierShippingFeeKrw: 2500,
      marketReferencePriceKrw: 26000,
      taxInvoiceAvailable: true,
      salesChannel: 'OWN_MALL',
      policy: { ...DEFAULT_MARGIN_POLICY, taxRegime: 'SIMPLIFIED' },
    });

    expect(simplified.vatPayableKrw).toBeLessThan(general.vatPayableKrw);
    expect(simplified.netProfitKrw).toBeGreaterThan(general.netProfitKrw);
  });

  it('prices Coupang Wing higher than Own Mall to absorb category commission + 3.3% shipping commission', () => {
    const multi = compareMultiChannelMargins({
      supplyPriceKrw: 9800,
      supplierShippingFeeKrw: 2500,
      marketReferencePriceKrw: 28000,
      taxInvoiceAvailable: true,
      categoryName: '캠핑·아웃도어',
      policy: DEFAULT_MARGIN_POLICY,
    });

    expect(multi.COUPANG_WING.sellingPriceKrw).toBeGreaterThan(multi.OWN_MALL.sellingPriceKrw);
    expect(multi.COUPANG_WING.margin.channelFeeKrw).toBeGreaterThan(0);
    expect(multi.COUPANG_WING.margin.shippingCommissionFeeKrw).toBe(99); // 3,000 * 3.3% = 99 KRW
    expect(multi.COUPANG_WING.margin.settlementLockupDays).toBeGreaterThan(
      multi.NAVER_SMARTSTORE.margin.settlementLockupDays,
    );
  });
});

describe('ComplianceEngine & Executable Seller Manual Engine', () => {
  it('sanitizes wholesale spam tokens from titles', () => {
    const clean = sanitizeProductTitle('[당일출고] ★초특가★ 스텐 텀블러 (위탁)!!');
    expect(clean).toBe('스텐 텀블러');
  });

  it('blocks protected brands, prohibited medical claims, and missing KC certification', () => {
    const badBrand = screenCompliance(makeValidItem({ title: '호환 다이슨 스타일 헤어드라이기' }));
    expect(badBrand.passed).toBe(false);
    expect(badBrand.issues.some((i) => i.ruleCode === 'IP_BRAND_RISK')).toBe(true);

    const badAd = screenCompliance(
      makeValidItem({ detailDescription: '아토피 치료 및 100% 살균 효과가 입증되었습니다.' }),
    );
    expect(badAd.passed).toBe(false);
    expect(badAd.issues.some((i) => i.ruleCode === 'PROHIBITED_CLAIM_WORD')).toBe(true);

    const badKc = screenCompliance(
      makeValidItem({ kcCertRequired: true, kcCertNumber: null }),
    );
    expect(badKc.passed).toBe(false);
    expect(badKc.issues.some((i) => i.ruleCode === 'KC_CERT_MISSING')).toBe(true);
  });

  it('publishes high-margin compliant items and evaluates Coupang Wing manual rules', () => {
    const evalPass = evaluateSupplierItem(makeValidItem(), DEFAULT_MARGIN_POLICY, {
      coupangOutboundCode: 'OUT-001',
      coupangReturnCenterCode: 'RET-001',
    });

    expect(evalPass.verdict).toBe('PUBLISHED');
    expect(evalPass.totalScore).toBeGreaterThanOrEqual(70);
    expect(evalPass.channelPlans.length).toBe(7);

    const wingPlan = evalPass.channelPlans.find((p) => p.channel === 'COUPANG_WING');
    expect(wingPlan).toBeDefined();
    expect(wingPlan?.manualChecks.every((c) => c.passed)).toBe(true);
    expect(SELLER_MANUAL_RULES.length).toBeGreaterThanOrEqual(16);
  });

  it('blocks Coupang Wing listing when image has watermark even if Own Mall passes', () => {
    const evalWatermark = evaluateSupplierItem(
      makeValidItem({ hasImageWatermark: true }),
      DEFAULT_MARGIN_POLICY,
      { coupangOutboundCode: 'OUT-001', coupangReturnCenterCode: 'RET-001' },
    );

    const wingPlan = evalWatermark.channelPlans.find((p) => p.channel === 'COUPANG_WING');
    expect(wingPlan?.status).toBe('BLOCKED_MANUAL_RULE');
    expect(wingPlan?.manualChecks.some((c) => c.ruleId === 'WING-IMG-001' && !c.passed)).toBe(true);
  });
});

describe('OrderStateMachine, Claims & Autonomous CS Responder', () => {
  const sampleOrder: OrderRecord = {
    id: 'ord-1',
    orderNumber: 'MS-20261128-0001',
    salesChannel: 'OWN_MALL',
    idempotencyKey: 'idem-12345678',
    status: 'SHIPPED',
    customerName: '김민수',
    customerPhone: '010-1234-5678',
    customerEmail: 'minsu@example.com',
    postalCode: '06236',
    address: '서울특별시 강남구 테헤란로 123',
    addressDetail: '101호',
    deliveryMemo: '문 앞',
    isRemoteArea: false,
    itemsSubtotalKrw: 22900,
    customerShippingFeeKrw: 3000,
    remoteAreaSurchargeKrw: 0,
    totalPaidKrw: 25900,
    supplySubtotalKrw: 9800,
    supplierShippingFeeKrw: 2500,
    estimatedPgFeeKrw: 940,
    estimatedChannelFeeKrw: 0,
    estimatedVatPayableKrw: 1080,
    estimatedNetProfitKrw: 9500,
    estimatedNetMarginRate: 0.36,
    supplierOrderNo: 'DG-ORD-99102',
    externalChannelOrderNo: null,
    courierName: 'CJ대한통운',
    trackingNumber: '651029384712',
    slaDispatchDeadlineAt: '2026-11-30T09:00:00.000Z',
    dispatchedAt: '2026-11-28T01:00:00.000Z',
    shippedAt: '2026-11-28T04:00:00.000Z',
    deliveredAt: null,
    confirmedAt: null,
    delayAlertSent: false,
    notes: '',
    items: [],
    createdAt: '2026-11-28T00:00:00.000Z',
    updatedAt: '2026-11-28T04:00:00.000Z',
  };

  it('enforces valid FSM order transitions', () => {
    expect(canTransitionOrder('PAID', 'SUPPLIER_ORDERED')).toBe(true);
    expect(canTransitionOrder('REFUNDED', 'SHIPPED')).toBe(false);
  });

  it('converts SHIPPED cancel request to RETURN and deducts round-trip shipping on customer change of mind', () => {
    const res = resolveClaimAutomatically({
      order: sampleOrder,
      requestedType: 'CANCEL',
      reason: 'CHANGE_OF_MIND',
      roundTripReturnShippingKrw: 6000,
    });
    expect(res.effectiveType).toBe('RETURN');
    expect(res.fault).toBe('CUSTOMER');
    expect(res.deductedShippingFeeKrw).toBe(6000);
    expect(res.refundAmountKrw).toBe(19900);
    expect(res.nextOrderStatus).toBe('RETURN_COLLECTING');
  });

  it('assigns zero customer deduction on supplier defective claim', () => {
    const res = resolveClaimAutomatically({
      order: sampleOrder,
      requestedType: 'RETURN',
      reason: 'DEFECTIVE',
      roundTripReturnShippingKrw: 6000,
    });
    expect(res.fault).toBe('SUPPLIER');
    expect(res.deductedShippingFeeKrw).toBe(0);
    expect(res.refundAmountKrw).toBe(25900);
    expect(res.supplierLossKrw).toBeGreaterThan(0);
  });

  it('auto-answers shipping CS with live tracking info and escalates legal disputes', () => {
    const shipReply = classifyAndDraftCsReply({
      subject: '송장번호 확인 부탁드립니다',
      message: '언제 배송 시작되나요?',
      order: sampleOrder,
    });
    expect(shipReply.category).toBe('SHIPPING');
    expect(shipReply.shouldEscalate).toBe(false);
    expect(shipReply.replyText).toContain('651029384712');

    const disputeReply = classifyAndDraftCsReply({
      subject: '소비자원 신고하겠습니다',
      message: '피해보상 요청합니다',
      order: sampleOrder,
    });
    expect(disputeReply.shouldEscalate).toBe(true);
  });
});
