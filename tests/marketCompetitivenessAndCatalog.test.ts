import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  buildChannelListingPlans,
  buildMarketSearchQuery,
  channelSyncRequestSchema,
  fetchMarketDemandSignal,
  parseEnuriSearchHtml,
  solveBestShippingAndPrice,
  stripWholesaleCatalogCodes,
  type MarginPolicy,
  type StoreProduct,
  type SupplierItemRaw,
} from '../shared/src/index.js';
import {
  MarketplaceChannelAdapter,
  buildCoupangWingProductPayload,
} from '../server/src/adapters/channelAdapters.js';
import { createApp } from '../server/src/app.js';

const ENTRY_POLICY: MarginPolicy = {
  ...DEFAULT_MARGIN_POLICY,
  taxRegime: 'SIMPLIFIED',
  targetNetMarginRate: 0.16,
  minNetMarginRate: 0.12,
  hardFloorMarginRate: 0.1,
  minNetProfitKrw: 3500,
  hardFloorProfitKrw: 2500,
  returnReserveRate: 0.015,
  marketingAllowanceRate: 0.015,
  maxMarketPriceRatio: 1.05,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Competitive Market Pricing, Live Retail Price Feed & Coupang Catalog Protection', () => {
  it('steps down target price to beat real Coupang winner when still above min margin, and blocks structurally unprofitable red-ocean items', () => {
    // NO. 019: cost 25,000 vs Coupang winner 32,480 -> steps down to 31,900 (< 32,480) and stays margin-safe
    const trunk = solveBestShippingAndPrice({
      supplyPriceKrw: 22000,
      supplierShippingFeeKrw: 3000,
      marketReferencePriceKrw: 32480,
      taxInvoiceAvailable: true,
      categoryName: '차량용품',
      salesChannel: 'COUPANG_WING',
      policy: ENTRY_POLICY,
    });
    expect(trunk.sellingPriceKrw).toBe(31900);
    expect(trunk.sellingPriceKrw).toBeLessThan(32480);
    expect(trunk.margin.isMarginSafe).toBe(true);
    expect(trunk.margin.netMarginRate).toBeGreaterThanOrEqual(ENTRY_POLICY.minNetMarginRate);
    expect(trunk.margin.netProfitKrw).toBeGreaterThanOrEqual(ENTRY_POLICY.minNetProfitKrw);

    // NO. 052: cost 34,310 free ship vs Coupang winner 53,830 -> promotes to free shipping & beats winner
    const planter = solveBestShippingAndPrice({
      supplyPriceKrw: 34310,
      supplierShippingFeeKrw: 0,
      marketReferencePriceKrw: 53830,
      taxInvoiceAvailable: true,
      categoryName: '홈데코·조명',
      salesChannel: 'COUPANG_WING',
      policy: ENTRY_POLICY,
    });
    expect(planter.customerShippingFeeKrw).toBe(0);
    expect(planter.sellingPriceKrw).toBeLessThanOrEqual(53830);
    expect(planter.margin.isMarginSafe).toBe(true);

    // NO. 014: cost 15,180 vs Coupang winner 11,240 -> structurally unprofitable -> MUST be blocked
    const campingBox = solveBestShippingAndPrice({
      supplyPriceKrw: 12180,
      supplierShippingFeeKrw: 3000,
      marketReferencePriceKrw: 11240,
      taxInvoiceAvailable: true,
      categoryName: '캠핑·아웃도어',
      salesChannel: 'COUPANG_WING',
      policy: ENTRY_POLICY,
    });
    expect(campingBox.margin.isMarginSafe).toBe(false);
    expect(campingBox.margin.breachReason).toContain('시중가');

    // NO. 042: cost 24,740 vs retail 20,860 -> structurally unprofitable -> MUST be blocked
    const carabiner = solveBestShippingAndPrice({
      supplyPriceKrw: 24740,
      supplierShippingFeeKrw: 0,
      marketReferencePriceKrw: 20860,
      taxInvoiceAvailable: true,
      categoryName: '캠핑·아웃도어',
      salesChannel: 'COUPANG_WING',
      policy: ENTRY_POLICY,
    });
    expect(carabiner.margin.isMarginSafe).toBe(false);
  });

  it('parses live Enuri RSC price JSON cleanly, builds concise search queries, and refuses CAPTCHA pages', async () => {
    expect(buildMarketSearchQuery('[123마켓] 차량용 접이식 트렁크 수납함 DD-10685 (113545)')).toBe(
      '차량용 접이식 트렁크 수납함',
    );

    const mockEnuriHtml = `
      <html><body><script>self.__next_f.push([1,"[{\\"modelName\\":\\"2개셋트 도기 볼 분재 화분 24cm 29cm\\",\\"priceInfo\\":{\\"price\\":53890,\\"priceText\\":\\"53,890\\"}},{\\"modelName\\":\\"모던 도기 화분 2개 세트 24cm\\",\\"priceInfo\\":{\\"price\\":49900,\\"priceText\\":\\"49,900\\"}},{\\"modelName\\":\\"순백색 분재 화분 2종 29cm\\",\\"priceInfo\\":{\\"price\\":55900,\\"priceText\\":\\"55,900\\"}},{\\"modelName\\":\\"베란다 도기 볼 화분 2p\\",\\"priceInfo\\":{\\"price\\":52800,\\"priceText\\":\\"52,800\\"}}]"])</script></body></html>
    `;
    const parsed = parseEnuriSearchHtml(mockEnuriHtml);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]?.priceKrw).toBe(53890);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(mockEnuriHtml, { status: 200, headers: { 'Content-Type': 'text/html' } }),
    );
    const liveRes = await fetchMarketDemandSignal({ keyword: '도기 화분 24cm 2개' });
    expect(liveRes.signal.source).toBe('ENURI_LIVE_MARKET');
    expect(liveRes.signal.lower30PriceKrw).toBe(52800);
    expect(liveRes.signal.medianPriceKrw).toBe(53890);

    // CAPTCHA HTML must never be bypassed or parsed; gracefully falls back to benchmark
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<html><body>Please complete CAPTCHA verification</body></html>', { status: 200 }),
    );
    const captchaFallback = await fetchMarketDemandSignal({ keyword: '무타공욕실선반' });
    expect(captchaFallback.signal.source).toBe('CURATED_BENCHMARK');
  });

  it('strips wholesale catalog codes from Coupang payload titles while keeping physical specs and assigns MS- modelNo', () => {
    expect(stripWholesaleCatalogCodes('차량용 접이식 트렁크 수납함 정리함 DD-10685')).toBe(
      '차량용 접이식 트렁크 수납함 정리함',
    );
    expect(stripWholesaleCatalogCodes('[123마켓] 무타공 욕실선반 zac6340Gr UI50QX58 (113545)')).toBe(
      '무타공 욕실선반',
    );
    expect(
      stripWholesaleCatalogCodes('도기 볼 분재 화분 24cm 29cm 스틸카라비너 11mm 아치바인더 A4 5cm 14단 스텐 304 900ml'),
    ).toBe('도기 볼 분재 화분 24cm 29cm 스틸카라비너 11mm 아치바인더 A4 5cm 14단 스텐 304 900ml');

    const raw: SupplierItemRaw = {
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: '14491811',
      market: 'supply',
      title: '차량용 접이식 트렁크 수납함 정리함 DD-10685',
      categoryCode: '05_01',
      categoryName: '차량용품',
      supplyPriceKrw: 22000,
      marketReferencePriceKrw: 32480,
      minOrderQty: 1,
      stockQty: 50,
      canUseImage: true,
      taxInvoiceAvailable: true,
      kcCertRequired: false,
      kcCertNumber: null,
      originCountry: '중국',
      shippingType: 'PAID',
      supplierShippingFeeKrw: 3000,
      canMergeShipping: false,
      remoteAreaShippingFeeKrw: 3500,
      returnShippingFeeKrw: 3500,
      supplierId: 'sup_car',
      supplierName: '카리빙',
      supplierGrade: 'GOLD',
      avgDispatchDays: 1,
      supplierReturnRate: 0.02,
      demandScore: 86,
      thumbnailUrl: 'https://cdn.example.com/trunk.jpg',
      imageUrls: ['https://cdn.example.com/trunk.jpg'],
      detailDescription: '접이식 차량용 트렁크 정리함',
      options: [
        { optionCode: 'STD', optionName: '기본 구성', priceDeltaKrw: 0, stockQty: 50, active: true },
      ],
      keywords: ['트렁크정리함', '차량수납함'],
      sourceUrl: 'https://domeme.domeggook.com/s/14491811',
      fetchedAt: '2026-12-01T00:00:00.000Z',
    };
    const plans = buildChannelListingPlans(raw, ENTRY_POLICY, true, {
      coupangOutboundCode: '11111',
      coupangReturnCenterCode: '22222',
    });
    const wingPlan = plans.find((p) => p.channel === 'COUPANG_WING')!;
    const product: StoreProduct = {
      id: 'prd_019',
      catalogCode: 'NO. 019',
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: raw.supplierItemNo,
      market: 'supply',
      sourceUrl: raw.sourceUrl,
      originalTitle: raw.title,
      title: raw.title,
      categoryCode: raw.categoryCode,
      categoryName: raw.categoryName,
      status: 'PUBLISHED',
      statusReason: '검증 통과',
      supplyPriceKrw: raw.supplyPriceKrw,
      supplierShippingFeeKrw: raw.supplierShippingFeeKrw,
      marketReferencePriceKrw: raw.marketReferencePriceKrw,
      sellingPriceKrw: 29900,
      customerShippingFeeKrw: 3000,
      returnShippingFeeKrw: 3500,
      remoteAreaShippingFeeKrw: 3500,
      netProfitKrw: 4265,
      netMarginRate: 0.122,
      selectionScore: 84,
      stockQty: 50,
      canMergeShipping: false,
      taxInvoiceAvailable: true,
      kcCertNumber: null,
      originCountry: '중국',
      supplierId: raw.supplierId,
      supplierName: raw.supplierName,
      supplierGrade: 'GOLD',
      avgDispatchDays: 1,
      supplierReturnRate: 0.02,
      thumbnailUrl: raw.thumbnailUrl,
      imageUrls: raw.imageUrls,
      detailImageUrls: [],
      videoUrls: [],
      description: raw.detailDescription,
      legalNotice: '상세페이지 표기',
      options: [
        { optionCode: 'STD', optionName: '기본 구성', supplyDeltaKrw: 0, sellingDeltaKrw: 0, stockQty: 50, active: true },
      ],
      keywords: raw.keywords,
      channelPlans: plans,
      salesCount: 0,
      returnCount: 0,
      marginBreachCount: 0,
      lastSyncedAt: '2026-12-01T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const payload = buildCoupangWingProductPayload(product, wingPlan, {
      mode: 'SANDBOX',
      enabled: true,
      vendorId: 'A001',
      accessKey: 'acc',
      secretKey: 'sec',
      outboundShippingPlaceCode: '11111',
      returnCenterCode: '22222',
    });
    expect(payload.sellerProductName).toBe('차량용 접이식 트렁크 수납함 정리함');
    expect(String(payload.sellerProductName)).not.toContain('DD-10685');
    const items = payload.items as Array<Record<string, unknown>>;
    expect(items[0]?.modelNo).toBe('NO.019');
  });

  it('applies per-option sellingDeltaKrw when pushing live REPRICE to multi-option Coupang vendor items', async () => {
    const adapter = new MarketplaceChannelAdapter();
    const product = {
      id: 'prd_003',
      catalogCode: 'NO. 003',
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: '15054956',
      market: 'supply',
      sourceUrl: 'https://domeme.domeggook.com/s/15054956',
      originalTitle: '노트북 거치대',
      title: '노트북 거치대',
      categoryCode: '01_01',
      categoryName: '디지털·PC주변',
      status: 'PUBLISHED',
      statusReason: '검증',
      supplyPriceKrw: 16790,
      supplierShippingFeeKrw: 3000,
      marketReferencePriceKrw: 33380,
      sellingPriceKrw: 23900,
      customerShippingFeeKrw: 3000,
      returnShippingFeeKrw: 3500,
      remoteAreaShippingFeeKrw: 3500,
      netProfitKrw: 5153,
      netMarginRate: 0.178,
      selectionScore: 85,
      stockQty: 80,
      canMergeShipping: false,
      taxInvoiceAvailable: true,
      kcCertNumber: null,
      originCountry: '중국',
      supplierId: 'sup_1',
      supplierName: '공급사',
      supplierGrade: 'GOLD',
      avgDispatchDays: 1,
      supplierReturnRate: 0.01,
      thumbnailUrl: 'https://cdn.example.com/a.jpg',
      imageUrls: ['https://cdn.example.com/a.jpg'],
      description: '설명',
      legalNotice: '고지',
      options: [
        { optionCode: '00', optionName: '베이직블랙', supplyDeltaKrw: 0, sellingDeltaKrw: 0, stockQty: 40, active: true },
        { optionCode: '01', optionName: '플러스블랙', supplyDeltaKrw: 1300, sellingDeltaKrw: 1900, stockQty: 40, active: true },
      ],
      keywords: ['노트북거치대'],
      channelPlans: [
        {
          channel: 'COUPANG_WING',
          channelLabel: '쿠팡 윙',
          status: 'SYNCED',
          externalProductId: '16485928171',
          externalProductUrl: null,
          displayCategoryCode: '62895',
          recommendedSellingPriceKrw: 25900,
          customerShippingFeeKrw: 3000,
          commissionRate: 0.078,
          shippingCommissionRate: 0.033,
          estimatedNetProfitKrw: 5153,
          estimatedNetMarginRate: 0.178,
          settlementLockupDays: 28,
          itemWinnerRisk: 'SAFE',
          manualChecks: [],
          blockedReasons: [],
        },
      ],
      salesCount: 0,
      returnCount: 0,
      marginBreachCount: 0,
      lastSyncedAt: '2026-12-01T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    } as StoreProduct;

    const priceUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/seller-products/16485928171')) {
        return new Response(
          JSON.stringify({
            code: 'SUCCESS',
            data: {
              sellerProductId: 16485928171,
              statusName: '승인완료',
              items: [
                { vendorItemId: 901001, externalVendorSku: 'NO.003-00', salePrice: 33900 },
                { vendorItemId: 901002, externalVendorSku: 'NO.003-01', salePrice: 35800 },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/prices/')) {
        priceUrls.push(url);
      }
      return new Response(JSON.stringify({ code: 'SUCCESS', message: 'OK' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const pushRes = await adapter.pushLiveChannelInventoryGuard({
      product,
      action: 'REPRICE',
      coupangCreds: {
        mode: 'LIVE',
        enabled: true,
        vendorId: 'A001',
        accessKey: 'acc',
        secretKey: 'sec',
        outboundShippingPlaceCode: '11111',
        returnCenterCode: '22222',
      },
      naverCreds: {
        mode: 'SANDBOX',
        enabled: false,
        clientId: '',
        clientSecret: '',
      },
    });

    expect(pushRes.coupang.ok).toBe(true);
    expect(priceUrls).toHaveLength(2);
    expect(priceUrls[0]).toContain('/901001/prices/25900');
    expect(priceUrls[1]).toContain('/901002/prices/27800');
  });

  it('reprices viable items and auto-pauses red-ocean items via PATCH /api/admin/products/:id/market-price', async () => {
    const runtime = createApp({
      dbPath: ':memory:',
      adminApiKey: 'mkt-test-key',
      enableRateLimit: false,
    });
    try {
      await runtime.autopilot.runAutoSourcing({ limit: 4 });
      runtime.db.saveMarginPolicy(ENTRY_POLICY);
      const products = runtime.db.listProducts({ status: 'PUBLISHED' });
      const target = products[0]!;

      // 1. Viable real market price -> REPRICE
      const viableMarket = Math.round((target.supplyPriceKrw + target.supplierShippingFeeKrw) * 1.65);
      const repriceRes = await request(runtime.app)
        .patch(`/api/admin/products/${target.id}/market-price`)
        .set('x-admin-key', 'mkt-test-key')
        .send({ marketReferencePriceKrw: viableMarket, pushLiveChannels: false })
        .expect(200);
      expect(repriceRes.body.action).toBe('REPRICE');
      expect(repriceRes.body.product.status).toBe('PUBLISHED');
      expect(repriceRes.body.product.marketReferencePriceKrw).toBe(viableMarket);

      // 2. Red-ocean market price below wholesale cost -> PAUSE_MARGIN
      const redMarket = Math.max(1000, target.supplyPriceKrw - 1000);
      const pauseRes = await request(runtime.app)
        .patch(`/api/admin/products/${target.id}/market-price`)
        .set('x-admin-key', 'mkt-test-key')
        .send({ marketReferencePriceKrw: redMarket, pushLiveChannels: false })
        .expect(200);
      expect(pauseRes.body.action).toBe('PAUSE_MARGIN');
      expect(pauseRes.body.product.status).toBe('PAUSED_MARGIN_BREACH');
      expect(
        pauseRes.body.product.channelPlans.every((cp: { status: string }) => cp.status === 'BLOCKED_MARGIN'),
      ).toBe(true);
    } finally {
      runtime.autopilot.stopScheduler();
    }
  });

  it('promotes END_900 supplier-free items reaching 49,900 KRW to FREE shipping (NO. 052 regression)', () => {
    const solved = solveBestShippingAndPrice({
      supplyPriceKrw: 34310,
      supplierShippingFeeKrw: 0,
      marketReferencePriceKrw: 53830,
      taxInvoiceAvailable: true,
      categoryName: '주방·생활용품',
      salesChannel: 'COUPANG_WING',
      policy: ENTRY_POLICY,
    });
    expect(solved.customerShippingFeeKrw).toBe(0);
    expect(solved.sellingPriceKrw).toBe(50900);
    expect(solved.sellingPriceKrw).toBeLessThan(53830);
    expect(solved.margin.isMarginSafe).toBe(true);
    expect(solved.margin.netMarginRate).toBeGreaterThanOrEqual(0.16);
  });

  it('parses productIds array in channelSyncRequestSchema to prevent unintended bulk uploads', () => {
    const parsed = channelSyncRequestSchema.parse({
      productIds: ['prd_7404dee03bbd'],
      channels: ['NAVER_SMARTSTORE'],
      uploadMode: 'DRY_RUN',
    });
    expect(parsed.productIds).toEqual(['prd_7404dee03bbd']);
    expect(parsed.productId).toBeUndefined();
  });

  it('trips per-supplier circuit breaker after 2 consecutive LIVE timeouts without falsely pausing items', async () => {
    const runtime = createApp({
      dbPath: ':memory:',
      adminApiKey: 'cb-test-key',
      enableRateLimit: false,
    });
    try {
      await runtime.autopilot.runAutoSourcing({ limit: 8, initialStatus: 'PUBLISHED' });
      const seeded = runtime.db.listProducts({ status: 'PUBLISHED' });
      expect(seeded.length).toBeGreaterThanOrEqual(4);
      for (const p of seeded) {
        runtime.db.upsertProduct({ ...p, supplierSource: 'DOMEGGOOK' });
      }
      const beforePublished = seeded.length;
      const cfg = runtime.db.getIntegrationConfig();
      runtime.db.saveIntegrationConfig({ ...cfg, mode: 'LIVE' });

      const spy = vi.spyOn(runtime.domeggook, 'fetchItemDetail').mockResolvedValue(null);
      const syncRes = await runtime.autopilot.runRealTimeInventoryAndMarginSync();

      // Must stop after 2 consecutive failures instead of hammering all items
      expect(spy).toHaveBeenCalledTimes(2);
      expect(syncRes.checkedCount).toBe(2);
      expect(syncRes.outOfStockCount).toBe(0);
      expect(syncRes.pausedMarginCount).toBe(0);
      // All previously published products stay PUBLISHED untouched
      expect(runtime.db.listProducts({ status: 'PUBLISHED' }).length).toBe(beforePublished);
    } finally {
      runtime.autopilot.stopScheduler();
    }
  });
});
