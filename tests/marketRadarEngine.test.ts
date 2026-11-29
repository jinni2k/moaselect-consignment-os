import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  buildBenchmarkMarketSignal,
  computeCompetitorPriceStats,
  evaluateReverseSourcingMatch,
  parseMarketResearchCsv,
  type SupplierItemRaw,
} from '../shared/src/index.js';
import { createApp } from '../server/src/app.js';

function makeCandidate(overrides: Partial<SupplierItemRaw> = {}): SupplierItemRaw {
  return {
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: '64195388',
    market: 'supply',
    title: '변기위 수납선반 무타공 공간활용 욕실 정리대',
    categoryCode: '02_01_03_00_00',
    categoryName: '수납·정리',
    supplyPriceKrw: 8200,
    marketReferencePriceKrw: 22900,
    minOrderQty: 1,
    stockQty: 1850,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: false,
    kcCertNumber: null,
    originCountry: '수입산_아시아_중국',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 3000,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 5000,
    returnShippingFeeKrw: 3000,
    supplierId: 'sup_bath_01',
    supplierName: '바스리빙',
    supplierGrade: 'PLATINUM',
    avgDispatchDays: 0.5,
    supplierReturnRate: 0.015,
    demandScore: 90,
    thumbnailUrl: '/api/assets/product/64195388.svg',
    imageUrls: ['/api/assets/product/64195388.svg'],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '비파손 철제 파우더코팅 무타공 욕실 변기위 수납 선반입니다.',
    options: [
      { optionCode: '00', optionName: '화이트', priceDeltaKrw: 0, stockQty: 950, active: true },
      { optionCode: '01', optionName: '블랙', priceDeltaKrw: 0, stockQty: 900, active: true },
    ],
    keywords: ['변기위수납선반', '무타공욕실선반'],
    sourceUrl: 'https://domeme.domeggook.com/s/64195388',
    fetchedAt: '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

describe('Market-First Popular Product Radar & Reverse Sourcing Engine', () => {
  it('computes trimmed real market price statistics and classifies BLUE_OCEAN vs RED_OCEAN accurately', () => {
    const smeCompetitors = [
      { title: '변기위 선반 A', mallName: '리빙하우스', priceKrw: 9900, brand: '', category: '수납', link: '', isMajorMall: false },
      { title: '변기위 선반 B', mallName: '홈정리스토어', priceKrw: 18900, brand: '', category: '수납', link: '', isMajorMall: false },
      { title: '변기위 선반 C', mallName: '모아바스', priceKrw: 21900, brand: '', category: '수납', link: '', isMajorMall: false },
      { title: '변기위 선반 D', mallName: '심플홈', priceKrw: 22900, brand: '', category: '수납', link: '', isMajorMall: false },
      { title: '변기위 선반 E', mallName: '데일리스토어', priceKrw: 24900, brand: '', category: '수납', link: '', isMajorMall: false },
      { title: '변기위 선반 F', mallName: '바스샵', priceKrw: 25900, brand: '', category: '수납', link: '', isMajorMall: false },
      { title: '변기위 선반 G', mallName: '정리왕', priceKrw: 27900, brand: '', category: '수납', link: '', isMajorMall: false },
      { title: '변기위 선반 H', mallName: '리빙픽', priceKrw: 28900, brand: '', category: '수납', link: '', isMajorMall: false },
      { title: '변기위 선반 I', mallName: '쿠팡', priceKrw: 29900, brand: '코멧', category: '수납', link: '', isMajorMall: true },
      { title: '변기위 선반 J', mallName: '프리미엄바스', priceKrw: 89000, brand: '', category: '수납', link: '', isMajorMall: false },
    ];

    const blueSignal = computeCompetitorPriceStats({
      keyword: '변기위수납선반',
      categoryName: '수납·정리',
      totalCompetitors: 18000,
      monthlySearchVolume: 14000,
      competitors: smeCompetitors,
      source: 'NAVER_SHOPPING_API',
    });

    expect(blueSignal.entryVerdict).toBe('BLUE_OCEAN');
    expect(blueSignal.medianPriceKrw).toBeGreaterThanOrEqual(21900);
    expect(blueSignal.medianPriceKrw).toBeLessThanOrEqual(27900);
    expect(blueSignal.smeSellerRatio).toBe(0.9);
    expect(blueSignal.competitionRatio).toBe(1.29);

    const redSignal = computeCompetitorPriceStats({
      keyword: '브랜드독점품목',
      categoryName: '디지털·PC주변',
      totalCompetitors: 90000,
      monthlySearchVolume: 10000,
      competitors: smeCompetitors.map((c) => ({ ...c, mallName: '공식몰', brand: '삼성', isMajorMall: true })),
      source: 'NAVER_SHOPPING_API',
    });
    expect(redSignal.entryVerdict).toBe('RED_OCEAN');
  });

  it('rejects red-ocean unprofitable items against real market price, blocks GIF images, and recommends 2-pack bundles for low-ticket mergeable items', () => {
    // 1. Strong single-unit buy: supply 8,200 vs real market price 24,900
    const strongSignal = buildBenchmarkMarketSignal({
      keyword: '변기위수납선반',
      customMarketPriceKrw: 24900,
    });
    const strongMatch = evaluateReverseSourcingMatch({
      item: makeCandidate({ supplyPriceKrw: 8200 }),
      signal: strongSignal,
      policy: DEFAULT_MARGIN_POLICY,
      imageFormat: 'JPEG',
      popularityRankHa: 2,
      rankingPosRd: 3,
      alreadyInCatalog: false,
    });
    expect(strongMatch.overallVerdict).toBe('STRONG_BUY');
    expect(strongMatch.recommendedStrategy).toBe('SINGLE');
    expect(strongMatch.crossRankHit).toBe(true);
    expect(strongMatch.singleUnit.coupangNetProfitKrw).toBeGreaterThanOrEqual(4500);

    // 2. Low-ticket item (supply 6,500 vs real single market price 13,900) -> recommends 2-pack bundle!
    const lowSignal = buildBenchmarkMarketSignal({
      keyword: '무타공드라이기거치대',
      customMarketPriceKrw: 13900,
    });
    const bundleMatch = evaluateReverseSourcingMatch({
      item: makeCandidate({ supplyPriceKrw: 6500, canMergeShipping: true }),
      signal: lowSignal,
      policy: DEFAULT_MARGIN_POLICY,
      imageFormat: 'PNG',
      popularityRankHa: 1,
      rankingPosRd: 2,
      alreadyInCatalog: false,
    });
    expect(bundleMatch.overallVerdict).toBe('BUNDLE_RECOMMENDED');
    expect(bundleMatch.recommendedStrategy).toBe('BUNDLE_2PK');
    expect(bundleMatch.bundle2Pack?.passesMargin).toBe(true);
    expect(bundleMatch.seoSuggestedTitle).toContain('2개입 세트');

    // 3. Red-ocean overpriced item (supply 18,500 vs real market price 19,900) -> REJECT_RED_OCEAN!
    const redMatch = evaluateReverseSourcingMatch({
      item: makeCandidate({ supplyPriceKrw: 18500, canMergeShipping: false }),
      signal: buildBenchmarkMarketSignal({ keyword: '서랍정리함', customMarketPriceKrw: 19900 }),
      policy: DEFAULT_MARGIN_POLICY,
      imageFormat: 'JPEG',
      popularityRankHa: 5,
      rankingPosRd: null,
      alreadyInCatalog: false,
    });
    expect(redMatch.overallVerdict).toBe('REJECT_RED_OCEAN');
    expect(redMatch.recommendedStrategy).toBe('SKIP');

    // 4. GIF thumbnail auto-rejected (prevents Coupang/Naver thumbnail failures!)
    const gifMatch = evaluateReverseSourcingMatch({
      item: makeCandidate({ supplyPriceKrw: 8200 }),
      signal: strongSignal,
      policy: DEFAULT_MARGIN_POLICY,
      imageFormat: 'GIF',
      popularityRankHa: 1,
      rankingPosRd: 1,
      alreadyInCatalog: false,
    });
    expect(gifMatch.overallVerdict).toBe('REJECT_IMAGE_OR_RISK');
    expect(gifMatch.reasons.some((r) => r.includes('GIF'))).toBe(true);
  });

  it('parses ItemScout/PandaRank/manual CSV batch rows cleanly', () => {
    const rows = parseMarketResearchCsv(`
      키워드, 월검색량, 상품수, 시중가
      변기위수납선반, 14200, 18500, 21900
      차량틈새수납포켓\t12800\t19400\t17900
      변기위수납선반, 14200, 18500, 21900
    `);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      keyword: '변기위수납선반',
      monthlySearchVolume: 14200,
      totalCompetitors: 18500,
      customMarketPriceKrw: 21900,
    });
    expect(rows[1]?.keyword).toBe('차량틈새수납포켓');
  });

  it('exposes /api/admin/market-radar presets, analyze, and private REVIEW_QUEUE 2-pack import without exposing on public storefront', async () => {
    const runtime = createApp({
      dbPath: ':memory:',
      adminApiKey: 'radar-test-key',
      enableRateLimit: false,
    });

    try {
      const candidate = makeCandidate();
      (runtime.autopilot as unknown as {
        domeggook: { sandboxItems: Map<string, SupplierItemRaw> };
      }).domeggook.sandboxItems.set(candidate.supplierItemNo, candidate);

      const presetsRes = await request(runtime.app)
        .get('/api/admin/market-radar/presets')
        .set('x-admin-key', 'radar-test-key')
        .expect(200);
      expect(presetsRes.body.presets.length).toBeGreaterThanOrEqual(10);

      const analyzeRes = await request(runtime.app)
        .post('/api/admin/market-radar/analyze')
        .set('x-admin-key', 'radar-test-key')
        .send({ keyword: '변기위수납선반', customMarketPriceKrw: 24900, limit: 5 })
        .expect(200);
      expect(analyzeRes.body.reports).toHaveLength(1);
      expect(analyzeRes.body.reports[0].matches.length).toBeGreaterThan(0);

      const importRes = await request(runtime.app)
        .post('/api/admin/market-radar/import')
        .set('x-admin-key', 'radar-test-key')
        .send({
          supplierItemNo: '64195388',
          realMarketPriceKrw: 16900,
          seoTitle: '변기위 무타공 욕실 수납선반 2개입 세트',
          bundleQty: 2,
          initialStatus: 'REVIEW_QUEUE',
        })
        .expect(201);

      expect(importRes.body.product.status).toBe('REVIEW_QUEUE');
      expect(importRes.body.product.supplyPriceKrw).toBe(16400); // 8,200 * 2
      expect(importRes.body.product.options[0].optionName).toContain('2개입 세트');

      // Strictly hidden from public storefront!
      const pubDetail = await request(runtime.app)
        .get(`/api/store/products/${importRes.body.product.id}`)
        .expect(404);
      expect(pubDetail.body.error).toBe('NOT_FOUND');
    } finally {
      runtime.autopilot.stopScheduler();
    }
  });
});
