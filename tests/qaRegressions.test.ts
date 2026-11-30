import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  DOMEGGOOK_EMONEY_CHARGE_URL,
  NAVER_LEAF_CATEGORY_IDS,
  WINNING_NICHE_PRESETS,
  escapeCsvCell,
  evaluateSupplierItem,
  isRemotePostalCode,
  screenCompliance,
  stripHtmlTags,
  summarizeProductMerchandising,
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
    expect(cpItem0.modelNo).toBe('NO.001');
    expect(String(cpItem0.modelNo)).not.toContain('48832400');
    expect(Array.isArray(cpItem0.attributes)).toBe(true);

    const nvPayload = buildNaverSmartStorePayload(storeProduct, naverPlan, {
      releaseAddressBookNo: 100910731,
      returnAddressBookNo: 100910732,
    });
    const nvOrigin = nvPayload.originProduct as Record<string, unknown>;
    expect(nvOrigin.leafCategoryId).toBe('50001581');
    const nvClaimDeli = (nvOrigin.deliveryInfo as Record<string, unknown>).claimDeliveryInfo as Record<string, unknown>;
    expect(nvClaimDeli.shippingAddressId).toBe(100910731);
    expect(nvClaimDeli.returnAddressId).toBe(100910732);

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

      // Admin e-money sync & winning presets endpoints enforce admin auth and return structured payloads
      await request(runtime.app).post('/api/admin/emoney/sync').expect(401);
      const syncRes = await request(runtime.app)
        .post('/api/admin/emoney/sync')
        .set('x-admin-key', 'qa-secret')
        .expect(200);
      expect(syncRes.body.asset.ok).toBe(true);
      expect(syncRes.body.asset.source).toBe('SANDBOX');

      const auditsRes = await request(runtime.app)
        .get('/api/admin/sourcing/audits')
        .set('x-admin-key', 'qa-secret')
        .expect(200);
      expect(Array.isArray(auditsRes.body.winningPresets)).toBe(true);
      expect(auditsRes.body.winningPresets).toHaveLength(8);
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });

  it('scores Pro v2 MD grades accurately, penalizes fragile/size/cert/option risks, and enforces 5,000 KRW supply floor', () => {
    expect(DOMEGGOOK_EMONEY_CHARGE_URL).toContain('my_emoneyPanel.php?tar=EmoneyCharge');
    expect(WINNING_NICHE_PRESETS).toHaveLength(8);

    const sweetSpot = evaluateSupplierItem(makeRaw(), DEFAULT_MARGIN_POLICY, {
      coupangOutboundCode: '24490704',
      coupangReturnCenterCode: '1002577858',
    });
    expect(sweetSpot.verdict).toBe('PUBLISHED');
    expect(sweetSpot.merchandising?.priceSweetSpot).toBe('OPTIMAL');
    expect(sweetSpot.merchandising?.returnRiskLevel).toBe('LOW');
    expect(['S', 'A']).toContain(sweetSpot.merchandising?.grade);
    expect(sweetSpot.merchandising?.risks).toHaveLength(0);

    const highRisk = evaluateSupplierItem(
      makeRaw({
        title: '인테리어 유리컵 도자기 머그 원피스 디퓨저 세트',
        options: [
          { optionCode: '00', optionName: '기본', priceDeltaKrw: 0, stockQty: 40, active: true },
          { optionCode: '01', optionName: '특대풀세트', priceDeltaKrw: 18000, stockQty: 40, active: true },
        ],
      }),
      DEFAULT_MARGIN_POLICY,
    );
    expect(highRisk.merchandising?.returnRiskLevel).toBe('HIGH');
    expect(highRisk.merchandising?.risks.length).toBeGreaterThanOrEqual(3);
    expect(highRisk.totalScore).toBeLessThan(sweetSpot.totalScore - 20);

    const ultraCheap = evaluateSupplierItem(
      makeRaw({ supplyPriceKrw: 3900, marketReferencePriceKrw: 11900 }),
      DEFAULT_MARGIN_POLICY,
    );
    expect(ultraCheap.verdict).toBe('REJECTED');
    expect(ultraCheap.gateResults[0]?.code).toBe('LOW_UNIT_SUPPLY_PRICE');

    const lowTicket = evaluateSupplierItem(
      makeRaw({ supplyPriceKrw: 5200, marketReferencePriceKrw: 14900 }),
      DEFAULT_MARGIN_POLICY,
    );
    expect(lowTicket.merchandising?.priceSweetSpot).toBe('LOW_TICKET');

    // Backward-compatible legacy product summarizer computes MD profile even when merchandising is omitted
    const legacySummary = summarizeProductMerchandising({
      id: 'prd_legacy',
      catalogCode: 'NO. 099',
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: '48832400',
      market: 'supply',
      sourceUrl: 'https://domeggook.com/48832400',
      originalTitle: '알루미늄 노트북 거치대',
      title: '알루미늄 노트북 거치대',
      categoryCode: '17_09_02_00_00',
      categoryName: '디지털·PC주변',
      status: 'PUBLISHED',
      statusReason: 'PASS',
      supplyPriceKrw: 8900,
      supplierShippingFeeKrw: 2500,
      marketReferencePriceKrw: 24900,
      sellingPriceKrw: sweetSpot.recommendedSellingPriceKrw,
      customerShippingFeeKrw: 3000,
      returnShippingFeeKrw: 3000,
      remoteAreaShippingFeeKrw: 3500,
      netProfitKrw: sweetSpot.margin.netProfitKrw,
      netMarginRate: sweetSpot.margin.netMarginRate,
      selectionScore: sweetSpot.totalScore,
      stockQty: 120,
      canMergeShipping: true,
      taxInvoiceAvailable: true,
      kcCertNumber: null,
      originCountry: '중국',
      supplierId: 'sup_tech_01',
      supplierName: '테크위탁유통',
      supplierGrade: 'GOLD',
      avgDispatchDays: 1.2,
      supplierReturnRate: 0.02,
      thumbnailUrl: 'https://cdn1.domeggook.com/upload/item/sample.jpg',
      imageUrls: ['https://cdn1.domeggook.com/upload/item/sample.jpg'],
      description: '각도 조절이 가능한 접이식 알루미늄 노트북 거치대입니다.',
      legalNotice: '',
      options: [{ optionCode: '00', optionName: '실버', supplyDeltaKrw: 0, sellingDeltaKrw: 0, stockQty: 120, active: true }],
      keywords: ['노트북거치대'],
      channelPlans: sweetSpot.channelPlans,
      salesCount: 0,
      returnCount: 0,
      marginBreachCount: 0,
      lastSyncedAt: '2026-11-28T00:00:00.000Z',
      createdAt: '2026-11-28T00:00:00.000Z',
      updatedAt: '2026-11-28T00:00:00.000Z',
    });
    expect(['S', 'A']).toContain(legacySummary.grade);
    expect(legacySummary.returnRiskLevel).toBe('LOW');
  });

  it('enforces full private internal OS login gate across all /api/admin/* data and write routes with PBKDF2 + HMAC sessions', async () => {
    const runtime = createApp({ dbPath: ':memory:', adminApiKey: 'qa-auth-secret', enableRateLimit: false });
    try {
      await runtime.autopilot.bootstrapIfEmpty();

      // 1. Auth status & bootstrap-info stay public; ALL /api/admin/* data & write routes strictly return 401
      const statusUnauth = await request(runtime.app).get('/api/admin/auth/status').expect(200);
      expect(statusUnauth.body.auth.authenticated).toBe(false);
      expect(statusUnauth.body.auth.accountExists).toBe(false);

      await request(runtime.app).get('/api/admin/dashboard').expect(401);
      await request(runtime.app).get('/api/admin/products').expect(401);
      await request(runtime.app).get('/api/admin/sourcing/audits').expect(401);
      await request(runtime.app).get('/api/admin/policy').expect(401);
      await request(runtime.app).get('/api/admin/manuals').expect(401);
      await request(runtime.app).get('/api/admin/adaptation').expect(401);
      await request(runtime.app)
        .post('/api/admin/margin/simulate')
        .send({ supplyPriceKrw: 10000, supplierShippingFeeKrw: 2500, marketReferencePriceKrw: 28000 })
        .expect(401);

      // 2. Customer PII, API secrets, and ALL mutations strictly require authentication
      await request(runtime.app).get('/api/admin/orders').expect(401);
      await request(runtime.app).get('/api/admin/claims').expect(401);
      await request(runtime.app).get('/api/admin/cs').expect(401);
      await request(runtime.app).get('/api/admin/ledger').expect(401);
      await request(runtime.app).get('/api/admin/integrations').expect(401);
      await request(runtime.app).post('/api/admin/sourcing/run').send({}).expect(401);
      await request(runtime.app).put('/api/admin/policy').send({ targetNetMarginRate: 0.28 }).expect(401);
      await request(runtime.app).post('/api/admin/emoney/sync').send({}).expect(401);

      // 3. First-time Admin Account setup (once only), login, session use, and password rotation
      await request(runtime.app)
        .post('/api/admin/auth/setup')
        .send({ username: 'owner01', password: 'short' })
        .expect(400);

      const setupRes = await request(runtime.app)
        .post('/api/admin/auth/setup')
        .send({ username: 'owner01', password: 'StrongPass2026!' })
        .expect(201);
      expect(setupRes.body.token).toMatch(/^msadm\./);
      expect(setupRes.body.auth.authenticated).toBe(true);
      expect(setupRes.body.auth.username).toBe('owner01');

      // Second setup attempt must be permanently blocked (409)
      await request(runtime.app)
        .post('/api/admin/auth/setup')
        .send({ username: 'attacker', password: 'HijackPass2026!' })
        .expect(409);

      // Wrong password rejected (401); valid login returns session token
      await request(runtime.app)
        .post('/api/admin/auth/login')
        .send({ username: 'owner01', password: 'WrongPassword!' })
        .expect(401);

      const loginRes = await request(runtime.app)
        .post('/api/admin/auth/login')
        .send({ username: 'owner01', password: 'StrongPass2026!' })
        .expect(200);
      const token1 = loginRes.body.token as string;

      // Protected PII + write endpoints work cleanly with Bearer session token
      await request(runtime.app).get('/api/admin/orders').set('Authorization', `Bearer ${token1}`).expect(200);
      await request(runtime.app).get('/api/admin/integrations').set('Authorization', `Bearer ${token1}`).expect(200);
      await request(runtime.app).post('/api/admin/emoney/sync').set('Authorization', `Bearer ${token1}`).expect(200);

      // Password rotation revokes old token immediately and issues new working token
      await request(runtime.app)
        .put('/api/admin/auth/password')
        .set('Authorization', `Bearer ${token1}`)
        .send({ currentPassword: 'WrongCurrent!', newPassword: 'RotatedPass2026!' })
        .expect(403);

      const rotateRes = await request(runtime.app)
        .put('/api/admin/auth/password')
        .set('Authorization', `Bearer ${token1}`)
        .send({ currentPassword: 'StrongPass2026!', newPassword: 'RotatedPass2026!' })
        .expect(200);
      const token2 = rotateRes.body.token as string;

      await request(runtime.app).get('/api/admin/orders').set('Authorization', `Bearer ${token1}`).expect(401);
      const authedDash = await request(runtime.app)
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${token2}`)
        .expect(200);
      expect(authedDash.body.auth.authenticated).toBe(true);
      expect(authedDash.body.auth.username).toBe('owner01');
      expect(authedDash.body.config.coupangVendorId).toBeTruthy();
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });

  it('allocates strictly monotonic catalog_code values even when numeric gaps exist', async () => {
    const runtime = createApp({ dbPath: ':memory:', enableRateLimit: false });
    try {
      await runtime.autopilot.bootstrapIfEmpty();
      const first = runtime.db.listProducts()[0]!;
      const maxBefore = Math.max(
        ...runtime.db.listProducts().map((p) => Number(String(p.catalogCode).match(/(\d+)/)?.[1] ?? 0)),
      );
      // Insert a product with a gap (e.g. maxBefore + 5) to simulate deleted intermediate rows
      const gapNum = maxBefore + 5;
      runtime.db.upsertProduct({
        ...first,
        id: 'prd_gap_test',
        catalogCode: `NO. ${String(gapNum).padStart(3, '0')}`,
        supplierItemNo: 'GAP-TEST-001',
      });
      const allocated = runtime.db.nextCatalogCode();
      expect(allocated).toBe(`NO. ${String(gapNum + 1).padStart(3, '0')}`);
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });
});
