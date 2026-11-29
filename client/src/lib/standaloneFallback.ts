import {
  CHANNEL_FEE_PROFILES,
  CONSIGNMENT_EXCEPTION_PLAYBOOK,
  DEFAULT_MARGIN_POLICY,
  SELLER_MANUAL_RULES,
  SUPPLIER_DIRECTORY,
  calculateMarginBreakdown,
  classifyAndDraftCsReply,
  compareMultiChannelMargins,
  evaluateSupplierItem,
  isRemotePostalCode,
  resolveClaimAutomatically,
  solveBestShippingAndPrice,
  type AutopilotEventRecord,
  type ClaimRecord,
  type CsTicketRecord,
  type LedgerEntryRecord,
  type MarginPolicy,
  type OrderRecord,
  type PlatformIntegrationConfig,
  type SalesChannel,
  type StoreProduct,
  type SupplierItemRaw,
} from '@shared/index';

function inlineProductSvg(code: string, title: string, category: string): string {
  const safe = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800"><rect width="800" height="800" fill="#FFFFFF"/><rect x="48" y="48" width="704" height="704" rx="36" fill="#F7F6F2" stroke="#E5E3DB" stroke-width="3"/><rect x="540" y="88" width="168" height="44" rx="22" fill="#14161A"/><text x="624" y="117" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="700" fill="#FFFFFF">${safe(code)}</text><rect x="260" y="210" width="280" height="280" rx="44" fill="#0F4C3A" opacity="0.14"/><rect x="315" y="265" width="170" height="170" rx="26" fill="#0F4C3A"/><rect x="92" y="596" width="616" height="112" rx="18" fill="#FFFFFF" stroke="#E5E3DB" stroke-width="2"/><text x="122" y="640" font-family="sans-serif" font-size="20" font-weight="700" fill="#0F4C3A">${safe(category)}</text><text x="122" y="678" font-family="sans-serif" font-size="24" font-weight="700" fill="#14161A">${safe(title.slice(0, 24))}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface StandaloneState {
  policy: MarginPolicy;
  config: PlatformIntegrationConfig;
  products: StoreProduct[];
  orders: OrderRecord[];
  claims: ClaimRecord[];
  tickets: CsTicketRecord[];
  ledger: LedgerEntryRecord[];
  events: AutopilotEventRecord[];
}

const STANDALONE_SEED_ITEMS: SupplierItemRaw[] = [
  {
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: '39012841',
    market: 'supply',
    title: '스텐 304 진공 보온 보냉 텀블러 900ml 손잡이형',
    categoryCode: '01_04_02_00_00',
    categoryName: '주방·생활용품',
    supplyPriceKrw: 9800,
    marketReferencePriceKrw: 24900,
    minOrderQty: 1,
    stockQty: 240,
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
    supplierReturnRate: 0.015,
    demandScore: 91,
    thumbnailUrl: '',
    imageUrls: [],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '이중 진공 스테인리스 304 구조로 보온과 보냉 성능이 우수합니다.',
    options: [
      { optionCode: 'BLK-900', optionName: '매트 블랙 900ml', priceDeltaKrw: 0, stockQty: 120, active: true },
      { optionCode: 'IVR-900', optionName: '웜 아이보리 900ml', priceDeltaKrw: 500, stockQty: 120, active: true },
    ],
    keywords: ['텀블러', '보온병', '스텐304'],
    sourceUrl: 'https://www.domeggook.com/39012841',
    fetchedAt: new Date().toISOString(),
  },
  {
    supplierSource: 'OWNERCLAN',
    supplierItemNo: '39015402',
    market: 'supply',
    title: '접이식 알루미늄 노트북 거치대 6단계 각도조절 스탠드',
    categoryCode: '03_02_01_00_00',
    categoryName: '디지털·PC주변',
    supplyPriceKrw: 8400,
    marketReferencePriceKrw: 22900,
    minOrderQty: 1,
    stockQty: 310,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: false,
    kcCertNumber: null,
    originCountry: '중국 OEM',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 2500,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 3500,
    returnShippingFeeKrw: 3000,
    supplierId: 'sup_tech_02',
    supplierName: '테크라인상사',
    supplierGrade: 'PLATINUM',
    avgDispatchDays: 1.0,
    supplierReturnRate: 0.012,
    demandScore: 94,
    thumbnailUrl: '',
    imageUrls: [],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '항공 알루미늄 합금 바디로 17인치 노트북까지 흔들림 없이 지지합니다.',
    options: [
      { optionCode: 'SLV-STD', optionName: '아노다이징 실버', priceDeltaKrw: 0, stockQty: 190, active: true },
      { optionCode: 'GRY-STD', optionName: '스페이스 그레이', priceDeltaKrw: 400, stockQty: 120, active: true },
    ],
    keywords: ['노트북거치대', '스탠드'],
    sourceUrl: 'https://ownerclan.com/',
    fetchedAt: new Date().toISOString(),
  },
  {
    supplierSource: 'ONCHANNEL',
    supplierItemNo: '39034011',
    market: 'supply',
    title: 'GaN 65W 초소형 3포트 PD PPS 멀티 고속충전기 KC인증',
    categoryCode: '03_02_04_00_00',
    categoryName: '디지털·PC주변',
    supplyPriceKrw: 13900,
    marketReferencePriceKrw: 34900,
    minOrderQty: 1,
    stockQty: 260,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: true,
    kcCertNumber: 'HU109842-24012B',
    originCountry: '중국 OEM',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 2500,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 3500,
    returnShippingFeeKrw: 3000,
    supplierId: 'sup_tech_02',
    supplierName: '테크라인상사',
    supplierGrade: 'PLATINUM',
    avgDispatchDays: 1.0,
    supplierReturnRate: 0.013,
    demandScore: 95,
    thumbnailUrl: '',
    imageUrls: [],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '질화갈륨(GaN) 전력 반도체 65W 3포트 고속 충전기입니다.',
    options: [
      { optionCode: 'GAN-WHT', optionName: '화이트 65W 단품', priceDeltaKrw: 0, stockQty: 160, active: true },
      { optionCode: 'GAN-BLK-C', optionName: '블랙 65W + 100W 케이블', priceDeltaKrw: 2800, stockQty: 100, active: true },
    ],
    keywords: ['65W충전기', 'GaN충전기'],
    sourceUrl: 'https://www.onch3.co.kr/',
    fetchedAt: new Date().toISOString(),
  },
];

let cachedState: StandaloneState | null = null;

function getState(): StandaloneState {
  if (cachedState) return cachedState;
  const now = new Date().toISOString();
  const policy = DEFAULT_MARGIN_POLICY;
  const config: PlatformIntegrationConfig = {
    mode: 'SANDBOX',
    endpoint: 'https://www.domeggook.com/ssl/api/',
    market: 'supply',
    apiKeyConfigured: false,
    userId: '',
    hasPassword: false,
    emoneyBalanceKrw: 1200000,
    coupangWingEnabled: true,
    coupangVendorId: 'A00881234',
    coupangAccessKeyConfigured: false,
    coupangOutboundCode: 'OUT-KR-SEOUL-01',
    coupangReturnCenterCode: 'RET-KR-SEOUL-01',
    naverSmartStoreEnabled: true,
    naverClientIdConfigured: false,
    autopilotEnabled: true,
    autopilotIntervalSec: 30,
    lastHealthCheckAt: now,
    lastHealthStatus: 'OK',
  };

  const products: StoreProduct[] = STANDALONE_SEED_ITEMS.map((raw, idx) => {
    const code = `NO. ${String(idx + 1).padStart(3, '0')}`;
    const ev = evaluateSupplierItem(raw, policy, {
      coupangOutboundCode: config.coupangOutboundCode,
      coupangReturnCenterCode: config.coupangReturnCenterCode,
    });
    const thumb = inlineProductSvg(code, ev.compliance.sanitizedTitle, raw.categoryName);
    return {
      id: `prd_${raw.supplierItemNo}`,
      catalogCode: code,
      supplierSource: raw.supplierSource ?? 'DOMEGGOOK',
      supplierItemNo: raw.supplierItemNo,
      market: raw.market,
      sourceUrl: raw.sourceUrl,
      originalTitle: raw.title,
      title: ev.compliance.sanitizedTitle,
      categoryCode: raw.categoryCode,
      categoryName: raw.categoryName,
      status: 'PUBLISHED',
      statusReason: `Cloudflare Pages 단독 엔진 검증 통과 (${ev.totalScore}점)`,
      supplyPriceKrw: raw.supplyPriceKrw,
      supplierShippingFeeKrw: raw.supplierShippingFeeKrw,
      marketReferencePriceKrw: raw.marketReferencePriceKrw,
      sellingPriceKrw: ev.recommendedSellingPriceKrw,
      customerShippingFeeKrw: policy.customerShippingFeeKrw,
      returnShippingFeeKrw: raw.returnShippingFeeKrw,
      remoteAreaShippingFeeKrw: raw.remoteAreaShippingFeeKrw,
      netProfitKrw: ev.margin.netProfitKrw,
      netMarginRate: ev.margin.netMarginRate,
      selectionScore: ev.totalScore,
      stockQty: raw.stockQty,
      canMergeShipping: raw.canMergeShipping,
      taxInvoiceAvailable: raw.taxInvoiceAvailable,
      kcCertNumber: raw.kcCertNumber,
      originCountry: raw.originCountry,
      supplierId: raw.supplierId,
      supplierName: raw.supplierName,
      supplierGrade: raw.supplierGrade,
      avgDispatchDays: raw.avgDispatchDays,
      supplierReturnRate: raw.supplierReturnRate,
      thumbnailUrl: thumb,
      imageUrls: [thumb],
      description: ev.compliance.sanitizedDescription,
      legalNotice: ev.compliance.legalNoticeHtml,
      options: raw.options.map((o) => ({
        optionCode: o.optionCode,
        optionName: o.optionName,
        supplyDeltaKrw: o.priceDeltaKrw,
        sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
        stockQty: o.stockQty,
        active: o.active,
      })),
      keywords: raw.keywords,
      channelPlans: ev.channelPlans,
      salesCount: 0,
      returnCount: 0,
      marginBreachCount: 0,
      lastSyncedAt: now,
      createdAt: now,
      updatedAt: now,
    };
  });

  cachedState = {
    policy,
    config,
    products,
    orders: [],
    claims: [],
    tickets: [],
    ledger: [],
    events: [
      {
        id: 'evt_standalone_init',
        procedureCode: 'SYSTEM',
        severity: 'INFO',
        title: 'Cloudflare Pages 브라우저 단독 실행 엔진 활성',
        detail: '백엔드 서버 미연결 정적 호스팅 환경에서도 공유 TypeScript 코어 엔진으로 정상 작동합니다.',
        entityType: null,
        entityId: null,
        createdAt: now,
      },
    ],
  };
  return cachedState;
}

export function handleStandaloneFallback(
  path: string,
  method: string,
  body?: unknown,
): unknown {
  const st = getState();
  const cleanPath = path.split('?')[0] ?? path;

  if (cleanPath === '/api/admin/bootstrap-info') {
    return { requiresKey: false, localDemoKey: 'pages-standalone-mode' };
  }

  if (cleanPath === '/api/store/products') {
    return {
      products: st.products.map((p) => ({
        ...p,
        channelBadges: p.channelPlans
          .filter((cp) => cp.status === 'SYNCED')
          .map((cp) => ({
            channel: cp.channel,
            label: cp.channelLabel,
            priceKrw: cp.recommendedSellingPriceKrw,
            url: cp.externalProductUrl,
          })),
      })),
      categories: Array.from(new Set(st.products.map((p) => p.categoryName))),
      shippingPolicy: {
        baseShippingFeeKrw: st.policy.customerShippingFeeKrw,
        freeShippingThresholdKrw: st.policy.freeShippingThresholdKrw,
        remoteAreaSurchargeKrw: st.policy.remoteAreaSurchargeKrw,
      },
    };
  }

  if (cleanPath === '/api/store/orders' && method === 'POST') {
    const b = body as {
      customerName: string;
      customerPhone: string;
      customerEmail: string;
      postalCode: string;
      address: string;
      addressDetail: string;
      deliveryMemo: string;
      items: Array<{ productId: string; optionCode: string; quantity: number }>;
    };
    const prd = st.products.find((p) => p.id === b.items[0]?.productId) ?? st.products[0]!;
    const isRemote = isRemotePostalCode(b.postalCode);
    const subtotal = prd.sellingPriceKrw * (b.items[0]?.quantity ?? 1);
    const ship = subtotal >= st.policy.freeShippingThresholdKrw ? 0 : st.policy.customerShippingFeeKrw;
    const remoteFee = isRemote ? st.policy.remoteAreaSurchargeKrw : 0;
    const now = new Date().toISOString();
    const order: OrderRecord = {
      id: `ord_${Date.now()}`,
      orderNumber: `MS-${now.slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`,
      salesChannel: 'OWN_MALL',
      idempotencyKey: `idem_${Date.now()}`,
      status: 'SUPPLIER_ORDERED',
      customerName: b.customerName,
      customerPhone: b.customerPhone,
      customerEmail: b.customerEmail,
      postalCode: b.postalCode,
      address: b.address,
      addressDetail: b.addressDetail,
      deliveryMemo: b.deliveryMemo,
      isRemoteArea: isRemote,
      itemsSubtotalKrw: subtotal,
      customerShippingFeeKrw: ship,
      remoteAreaSurchargeKrw: remoteFee,
      totalPaidKrw: subtotal + ship + remoteFee,
      supplySubtotalKrw: prd.supplyPriceKrw,
      supplierShippingFeeKrw: prd.supplierShippingFeeKrw,
      estimatedPgFeeKrw: Math.round((subtotal + ship) * 0.0363),
      estimatedChannelFeeKrw: 0,
      estimatedVatPayableKrw: 900,
      estimatedNetProfitKrw: prd.netProfitKrw,
      estimatedNetMarginRate: prd.netMarginRate,
      supplierOrderNo: `DG-PAGES-${Date.now().toString().slice(-6)}`,
      externalChannelOrderNo: null,
      courierName: null,
      trackingNumber: null,
      slaDispatchDeadlineAt: now,
      dispatchedAt: now,
      shippedAt: null,
      deliveredAt: null,
      confirmedAt: null,
      delayAlertSent: false,
      notes: '브라우저 단독 엔진 자동발주 완료',
      items: [],
      createdAt: now,
      updatedAt: now,
    };
    st.orders.unshift(order);
    return { order, phantomStockoutClaim: null };
  }

  if (cleanPath === '/api/store/orders/lookup') {
    return { orders: st.orders, claims: st.claims };
  }

  if (cleanPath === '/api/store/claims' && method === 'POST') {
    const b = body as { orderNumber: string; type: 'CANCEL' | 'RETURN' | 'EXCHANGE'; reason: ClaimRecord['reason']; customerDetail: string };
    const ord = st.orders.find((o) => o.orderNumber === b.orderNumber) ?? st.orders[0];
    if (!ord) throw new Error('주문을 찾을 수 없습니다.');
    const res = resolveClaimAutomatically({
      order: ord,
      requestedType: b.type,
      reason: b.reason,
      roundTripReturnShippingKrw: 6000,
    });
    const claim: ClaimRecord = {
      id: `clm_${Date.now()}`,
      orderId: ord.id,
      orderNumber: ord.orderNumber,
      type: res.effectiveType,
      reason: b.reason,
      fault: res.fault,
      status: 'AUTO_APPROVED',
      customerDetail: b.customerDetail,
      deductedShippingFeeKrw: res.deductedShippingFeeKrw,
      refundAmountKrw: res.refundAmountKrw,
      supplierLossKrw: res.supplierLossKrw,
      supplierClaimRef: res.fault === 'SUPPLIER' ? `DG-CLM-${Date.now().toString().slice(-5)}` : null,
      replacementOrderId: null,
      resolutionNote: res.autoActionSummary,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    st.claims.unshift(claim);
    return { claim };
  }

  if (cleanPath === '/api/store/cs' && method === 'POST') {
    const b = body as { customerName: string; customerEmail: string; subject: string; message: string; orderNumber?: string | null };
    const drafted = classifyAndDraftCsReply({ subject: b.subject, message: b.message });
    const now = new Date().toISOString();
    const ticket: CsTicketRecord = {
      id: `cs_${Date.now()}`,
      orderNumber: b.orderNumber ?? null,
      productId: null,
      customerName: b.customerName,
      customerEmail: b.customerEmail,
      category: drafted.category,
      subject: b.subject,
      message: b.message,
      status: drafted.shouldEscalate ? 'ESCALATED' : 'AUTO_ANSWERED',
      autoReply: drafted.replyText,
      confidenceScore: drafted.confidenceScore,
      slaDeadlineAt: now,
      respondedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    st.tickets.unshift(ticket);
    return { ticket };
  }

  if (cleanPath === '/api/admin/margin/simulate' && method === 'POST') {
    const d = body as {
      supplyPriceKrw: number;
      supplierShippingFeeKrw: number;
      marketReferencePriceKrw: number;
      taxInvoiceAvailable: boolean;
      categoryName?: string;
      salesChannel?: SalesChannel;
    };
    const multiChannel = compareMultiChannelMargins({
      supplyPriceKrw: d.supplyPriceKrw,
      supplierShippingFeeKrw: d.supplierShippingFeeKrw,
      marketReferencePriceKrw: d.marketReferencePriceKrw,
      taxInvoiceAvailable: d.taxInvoiceAvailable,
      categoryName: d.categoryName,
      policy: st.policy,
    });
    const recommended = solveBestShippingAndPrice({
      supplyPriceKrw: d.supplyPriceKrw,
      supplierShippingFeeKrw: d.supplierShippingFeeKrw,
      marketReferencePriceKrw: d.marketReferencePriceKrw,
      taxInvoiceAvailable: d.taxInvoiceAvailable,
      categoryName: d.categoryName,
      salesChannel: d.salesChannel ?? 'OWN_MALL',
      policy: st.policy,
    });
    return {
      recommended,
      evaluated: calculateMarginBreakdown({
        sellingPriceKrw: recommended.sellingPriceKrw,
        customerShippingFeeKrw: recommended.customerShippingFeeKrw,
        supplyPriceKrw: d.supplyPriceKrw,
        supplierShippingFeeKrw: d.supplierShippingFeeKrw,
        marketReferencePriceKrw: d.marketReferencePriceKrw,
        taxInvoiceAvailable: d.taxInvoiceAvailable,
        categoryName: d.categoryName,
        salesChannel: d.salesChannel ?? 'OWN_MALL',
        policy: st.policy,
      }),
      multiChannel,
    };
  }

  if (cleanPath === '/api/admin/dashboard') {
    const avgMargin = st.products.reduce((s, p) => s + p.netMarginRate, 0) / Math.max(1, st.products.length);
    const avgProfit = Math.round(st.products.reduce((s, p) => s + p.netProfitKrw, 0) / Math.max(1, st.products.length));
    const channels = Object.keys(CHANNEL_FEE_PROFILES) as SalesChannel[];
    return {
      kpi: {
        publishedProducts: st.products.length,
        totalProducts: st.products.length,
        avgNetMarginRate: avgMargin,
        avgNetProfitKrw: avgProfit,
        totalOrders: st.orders.length,
        grossRevenueKrw: st.orders.reduce((s, o) => s + o.totalPaidKrw, 0),
        realizedNetProfitKrw: st.orders.reduce((s, o) => s + o.estimatedNetProfitKrw, 0),
        estimatedVatPayableKrw: st.orders.reduce((s, o) => s + o.estimatedVatPayableKrw, 0),
        emoneyBalanceKrw: st.config.emoneyBalanceKrw,
        openClaimsCount: st.claims.length,
        autoAnsweredCsRate: st.tickets.length > 0 ? 1 : 0,
        blockedMarginProducts: 0,
        outOfStockProducts: 0,
      },
      scorecard: {
        hasRealOrderData: st.orders.length > 0,
        realOrderCount: st.orders.length,
        hasRealCsData: st.tickets.length > 0,
        realCsTicketCount: st.tickets.length,
        onTimeDispatchRate: st.orders.length > 0 ? 1 : 0,
        orderFulfillmentRate: st.orders.length > 0 ? 1 : 0,
        csWithin24hRate: st.tickets.length > 0 ? 1 : 0,
        manualRuleComplianceRate: 1,
        estimatedWingSellerScore: st.orders.length > 0 ? 100 : 0,
        cashflowLockupKrw: 0,
        emoneyCoverageRatio: 6,
        riskAlerts: [],
      },
      channelSummary: channels.map((ch) => ({
        channel: ch,
        label: CHANNEL_FEE_PROFILES[ch].label,
        apiConnected: ch === 'OWN_MALL',
        liveRegisteredProducts: ch === 'OWN_MALL' ? st.products.length : 0,
        eligibleProducts: st.products.length,
        syncedProducts: st.products.length,
        blockedProducts: 0,
        avgNetMarginRate: avgMargin,
        avgNetProfitKrw: avgProfit,
        settlementLockupDays:
          CHANNEL_FEE_PROFILES[ch].autoConfirmDaysAfterDelivery +
          CHANNEL_FEE_PROFILES[ch].settlementDaysAfterConfirm,
      })),
      categoryProfitability: [],
      suppliers: SUPPLIER_DIRECTORY,
      policy: st.policy,
      config: st.config,
      recentEvents: st.events,
    };
  }

  if (cleanPath === '/api/admin/products') return { products: st.products };
  if (cleanPath === '/api/admin/sourcing/audits') return { audits: [], suppliers: SUPPLIER_DIRECTORY };
  if (cleanPath === '/api/admin/orders') return { orders: st.orders };
  if (cleanPath === '/api/admin/claims') return { claims: st.claims };
  if (cleanPath === '/api/admin/cs') return { tickets: st.tickets };
  if (cleanPath === '/api/admin/ledger') return { entries: st.ledger };
  if (cleanPath === '/api/admin/manuals') {
    return {
      rules: SELLER_MANUAL_RULES.map((r) => ({
        ...r,
        liveStats: { checked: st.products.length, passed: st.products.length, failed: 0, complianceRate: 1 },
      })),
      exceptions: CONSIGNMENT_EXCEPTION_PLAYBOOK,
      adaptation: { supplierMappings: [] },
    };
  }

  return { ok: true };
}
