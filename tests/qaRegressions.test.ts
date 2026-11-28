import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  NAVER_LEAF_CATEGORY_IDS,
  escapeCsvCell,
  evaluateSupplierItem,
  isRemotePostalCode,
  screenCompliance,
  stripHtmlTags,
  type StoreProduct,
  type SupplierItemRaw,
} from '../shared/src/index.js';
import {
  buildCoupangWingProductPayload,
  buildNaverSmartStorePayload,
  MarketplaceChannelAdapter,
} from '../server/src/adapters/channelAdapters.js';
import { createApp } from '../server/src/app.js';

function makeRaw(overrides: Partial<SupplierItemRaw> = {}): SupplierItemRaw {
  return {
    supplierItemNo: '48832400',
    market: 'supply',
    title: '알루미늄 접이식 노트북 거치대 스탠드',
    categoryCode: '17_09_02_00_00',
    categoryName: '디지털·PC주변',
    supplyPriceKrw: 8900,
    marketReferencePriceKrw: 24900,
    minOrderQty: 1,
    stockQty: 120,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: false,
    kcCertNumber: null,
    originCountry: '중국',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 2500,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 3500,
    returnShippingFeeKrw: 3000,
    supplierId: 'sup_tech_01',
    supplierName: '테크위탁유통',
    supplierGrade: 'GOLD',
    avgDispatchDays: 1.2,
    supplierReturnRate: 0.02,
    demandScore: 84,
    thumbnailUrl: 'https://cdn1.domeggook.com/upload/item/sample.jpg',
    imageUrls: ['https://cdn1.domeggook.com/upload/item/sample.jpg'],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '각도 조절이 가능한 접이식 알루미늄 노트북 거치대입니다.',
    options: [
      { optionCode: '00', optionName: '실버', priceDeltaKrw: 0, stockQty: 60, active: true },
      { optionCode: '01', optionName: '스페이스그레이', priceDeltaKrw: 500, stockQty: 60, active: true },
    ],
    keywords: ['노트북거치대', '스탠드'],
    sourceUrl: 'https://domeggook.com/48832400',
    fetchedAt: '2026-11-28T00:00:00.000Z',
    ...overrides,
  };
}

describe('Pre-Launch QA Security, Compliance, Parity & Marketplace Payload Regressions', () => {
  it('neutralizes OWASP CSV formula injection payloads cleanly', () => {
    expect(escapeCsvCell('=CMD|\' /C calc\'!A0')).toBe('"\'=CMD|\' /C calc\'!A0"');
    expect(escapeCsvCell('+SUM(A1:A2)')).toBe('"\'+SUM(A1:A2)"');
    expect(escapeCsvCell('-2+3')).toBe('"\'-2+3"');
    expect(escapeCsvCell('@HYPERLINK("http://evil")')).toBe('"\'@HYPERLINK(""http://evil"")"');
    expect(escapeCsvCell('정상 매출, "적요"')).toBe('"정상 매출, ""적요"""');
    expect(escapeCsvCell(12900)).toBe('12900');
  });

  it('strips raw HTML tags from legal notices cleanly', () => {
    const html = '<p>품명: 노트북 거치대<br/>원산지: 중국</p><p>반품비: 6,000원</p>';
    const stripped = stripHtmlTags(html);
    expect(stripped).not.toMatch(/<[a-z][\s\S]*>/i);
    expect(stripped).toContain('품명: 노트북 거치대');
    expect(stripped).toContain('반품비: 6,000원');
  });

  it('blocks custom B2B promotional printing items and detects Tongyeong (530) remote area', () => {
    const customItem = screenCompliance(
      makeRaw({ title: '기업 로고 인쇄 주문제작 판촉물 텀블러' }),
    );
    expect(customItem.passed).toBe(false);
    expect(isRemotePostalCode('53000')).toBe(true);
    expect(isRemotePostalCode('63122')).toBe(true);
    expect(isRemotePostalCode('06236')).toBe(false);
  });

  it('builds 2026-compliant Coupang Wing and Naver SmartStore payloads with numeric IDs and safe dry-run guard', async () => {
    const raw = makeRaw();
    const ev = evaluateSupplierItem(raw, DEFAULT_MARGIN_POLICY, {
      coupangOutboundCode: '24490704',
      coupangReturnCenterCode: '1002577858',
    });
    const wingPlan = ev.channelPlans.find((c) => c.channel === 'COUPANG_WING')!;
    const naverPlan = ev.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE')!;

    expect(naverPlan.displayCategoryCode).toBe(NAVER_LEAF_CATEGORY_IDS['디지털·PC주변']);
    expect(naverPlan.displayCategoryCode).toMatch(/^\d{8}$/);

    const storeProduct: StoreProduct = {
      id: 'prd_test',
      catalogCode: 'NO. 001',
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: raw.supplierItemNo,
      market: raw.market,
      sourceUrl: raw.sourceUrl,
      originalTitle: raw.title,
      title: ev.compliance.sanitizedTitle,
      categoryCode: raw.categoryCode,
      categoryName: raw.categoryName,
      status: 'PUBLISHED',
      statusReason: 'PASS',
      supplyPriceKrw: raw.supplyPriceKrw,
      supplierShippingFeeKrw: raw.supplierShippingFeeKrw,
      marketReferencePriceKrw: raw.marketReferencePriceKrw,
      sellingPriceKrw: ev.recommendedSellingPriceKrw,
      customerShippingFeeKrw: 3000,
      returnShippingFeeKrw: 3000,
      remoteAreaShippingFeeKrw: 3500,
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
      thumbnailUrl: raw.thumbnailUrl,
      imageUrls: raw.imageUrls,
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
      lastSyncedAt: raw.fetchedAt,
      createdAt: raw.fetchedAt,
      updatedAt: raw.fetchedAt,
    };

    const cpPayload = buildCoupangWingProductPayload(storeProduct, wingPlan, {
      mode: 'LIVE',
      enabled: true,
      vendorId: 'A00185260',
      accessKey: 'acc',
      secretKey: 'sec',
      outboundShippingPlaceCode: '24490704',
      returnCenterCode: '1002577858',
    });
    expect(cpPayload.outboundShippingPlaceCode).toBe(24490704);
    expect(cpPayload.afterServiceContactNumber).not.toBe('070-0000-0000');
    const cpItem0 = (cpPayload.items as Array<Record<string, unknown>>)[0]!;
    expect(cpItem0.modelNo).toBe('MS-48832400');
    expect(Array.isArray(cpItem0.attributes)).toBe(true);

    const nvPayload = buildNaverSmartStorePayload(storeProduct, naverPlan, {
      releaseAddressBookNo: 100910731,
      returnAddressBookNo: 100910732,
    });
    const nvOrigin = nvPayload.originProduct as Record<string, unknown>;
    expect(nvOrigin.leafCategoryId).toBe('50001581');
    const nvClaimDeli = (nvOrigin.deliveryInfo as Record<string, unknown>).claimDeliveryInfo as Record<string, unknown>;
    expect(nvClaimDeli.releaseAddressBookNo).toBe(100910731);
    expect(nvClaimDeli.returnAddressBookNo).toBe(100910732);

    // Safety guard: syncCoupangWingProduct in LIVE mode without publishLive=true MUST NOT fire external HTTP!
    const adapter = new MarketplaceChannelAdapter();
    const dryRes = await adapter.syncCoupangWingProduct(storeProduct, wingPlan, {
      mode: 'LIVE',
      enabled: true,
      vendorId: 'A00185260',
      accessKey: 'acc',
      secretKey: 'sec',
      outboundShippingPlaceCode: '24490704',
      returnCenterCode: '1002577858',
    });
    expect(dryRes.synced).toBe(true);
    expect(dryRes.message).toContain('드라이런');
  });

  it('enforces public product field isolation, security headers, and strict order lookup validation on Express app', async () => {
    const runtime = createApp({ dbPath: ':memory:', adminApiKey: 'qa-secret', enableRateLimit: false });
    try {
      await runtime.autopilot.bootstrapIfEmpty();
      const res = await request(runtime.app).get('/api/store/products').expect(200);
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['permissions-policy']).toContain('camera=()');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');

      const first = res.body.products[0];
      expect(first.supplyPriceKrw).toBeUndefined();
      expect(first.netProfitKrw).toBeUndefined();
      expect(first.netMarginRate).toBeUndefined();
      expect(first.sourceUrl).toBeUndefined();
      expect(first.legalNotice).not.toMatch(/<[a-z][\s\S]*>/i);

      await request(runtime.app).get('/api/store/orders/lookup').expect(400);
      await request(runtime.app).get('/api/store/orders/lookup?phone=010').expect(400);
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });
});
