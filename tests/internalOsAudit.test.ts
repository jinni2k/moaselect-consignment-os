import { describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  DEFAULT_MARGIN_POLICY,
  analyzeMerchandisingProfile,
  buildProductPageBlueprint,
  mergeAutopilotEvents,
  screenCompliance,
  type AutopilotEventRecord,
  type SupplierItemRaw,
} from '../shared/src/index.js';
import { createApp } from '../server/src/app.js';

function makeRaw(overrides: Partial<SupplierItemRaw> = {}): SupplierItemRaw {
  return {
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: '99123456',
    market: 'supply',
    title: '알루미늄 접이식 노트북 거치대 각도조절 스탠드',
    categoryCode: '17_09_02',
    categoryName: '디지털·PC주변',
    supplyPriceKrw: 14500,
    marketReferencePriceKrw: 34900,
    minOrderQty: 1,
    stockQty: 250,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: false,
    kcCertNumber: null,
    originCountry: '중국',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 3000,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 3500,
    returnShippingFeeKrw: 3000,
    supplierId: 'sup_test',
    supplierName: '테스트공급사',
    supplierGrade: 'GOLD',
    avgDispatchDays: 1.0,
    supplierReturnRate: 0.02,
    demandScore: 86,
    thumbnailUrl: 'https://example.com/thumb.jpg',
    imageUrls: ['https://example.com/thumb.jpg'],
    detailDescription: '책상 위 작업 자세를 안정적으로 지지하는 알루미늄 노트북 거치대입니다.',
    options: [{ optionCode: 'OPT1', optionName: '실버', priceDeltaKrw: 0, stockQty: 250, active: true }],
    keywords: ['노트북거치대', '데스크스탠드'],
    sourceUrl: 'https://domeme.domeggook.com/s/99123456',
    fetchedAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

describe('Internal Operations OS Overhaul & Audit Regression Guards', () => {
  it('deduplicates SSE autopilot events by id and keeps newest-first ordering across repeated snapshots', () => {
    const mk = (id: string, createdAt: string): AutopilotEventRecord => ({
      id,
      procedureCode: 'P2_MARGIN_GUARD',
      severity: 'INFO',
      title: `Sync ${id}`,
      detail: 'ok',
      entityType: 'SYSTEM',
      entityId: null,
      createdAt,
    });
    const initial = [
      mk('ev_5', '2026-11-29T09:30:00Z'),
      mk('ev_4', '2026-11-29T09:00:00Z'),
      mk('ev_3', '2026-11-29T08:30:00Z'),
    ];
    // Simulate Worker snapshot streaming same ids plus one newer event in reversed order
    const incoming = [
      mk('ev_3', '2026-11-29T08:30:00Z'),
      mk('ev_4', '2026-11-29T09:00:00Z'),
      mk('ev_5', '2026-11-29T09:30:00Z'),
      mk('ev_6', '2026-11-29T10:00:00Z'),
    ];

    const merged = mergeAutopilotEvents(initial, incoming, 40);
    expect(merged.map((e) => e.id)).toEqual(['ev_6', 'ev_5', 'ev_4', 'ev_3']);
  });

  it('prevents "공간 공간" duplication and uses desk-appropriate copy for laptop stands', () => {
    const bp = buildProductPageBlueprint({
      title: '알루미늄 접이식 노트북 거치대 각도조절 스탠드',
      catalogCode: 'NO. 003',
      categoryName: '디지털·PC주변',
      originCountry: '중국',
      avgDispatchDays: 1.0,
      sellingPriceKrw: 30900,
      marketReferencePriceKrw: 45900,
      customerShippingFeeKrw: 3000,
      returnShippingFeeKrw: 3000,
      kcCertNumber: null,
      thumbnailUrl: 'https://example.com/thumb.jpg',
      options: [{ optionName: '실버', sellingDeltaKrw: 0, stockQty: 100, active: true }],
      keywords: ['노트북거치대'],
    });

    for (const h of bp.highlights) {
      expect(h.title).not.toContain('공간 공간');
      expect(h.body).not.toContain('깔끔한 수납 정리');
    }
    expect(bp.highlights.some((h) => h.title === '데스크·업무 공간 효율 극대화')).toBe(true);
  });

  it('flags imported food-contact vessels (MFDS), USB/cooler EMC risks, and protected brand terms (맥북)', () => {
    const importedTumbler = makeRaw({
      title: '스텐 304 진공 보온 텀블러 900ml',
      categoryName: '주방·생활용품',
      originCountry: '중국',
      keywords: ['텀블러', '보온병'],
    });
    const tumblerMd = analyzeMerchandisingProfile({
      item: importedTumbler,
      sellingPriceKrw: 24900,
      netMarginRate: 0.31,
      netProfitKrw: 7700,
      marketPriceRatio: 0.9,
      channelPlans: [],
      totalScore: 84,
    });
    expect(tumblerMd.profile.risks.some((r) => r.includes('식약처 수입신고필증'))).toBe(true);
    expect(tumblerMd.profile.returnRiskLevel).toBe('HIGH');

    const usbCooler = makeRaw({
      title: '노트북 쿨러 거치대 USB 저소음 쿨링패드',
      originCountry: '중국',
      kcCertNumber: null,
      keywords: ['노트북쿨러', 'USB'],
    });
    const coolerMd = analyzeMerchandisingProfile({
      item: usbCooler,
      sellingPriceKrw: 29900,
      netMarginRate: 0.3,
      netProfitKrw: 8900,
      marketPriceRatio: 0.92,
      channelPlans: [],
      totalScore: 84,
    });
    expect(coolerMd.profile.risks.some((r) => r.includes('KC 전자파'))).toBe(true);

    const macbookBrand = screenCompliance(
      makeRaw({ title: '스톤힐 알루미늄 맥북 거치대 받침대' }),
    );
    expect(macbookBrand.passed).toBe(false);
    expect(macbookBrand.issues.some((i) => i.ruleCode === 'IP_BRAND_RISK' && i.matchedTerm === '맥북')).toBe(
      true,
    );
  });

  it('keeps merchandising consistent with actual stored sellingPriceKrw on rebuildProductDetailPage', async () => {
    const runtime = createApp({
      dbPath: ':memory:',
      adminApiKey: 'rebuild-consistency-key',
      enableRateLimit: false,
    });
    try {
      await runtime.autopilot.bootstrapIfEmpty();
      const target = runtime.db.listProducts({ status: 'PUBLISHED' })[0]!;
      // Set stored sellingPriceKrw to a value inside sweet spot (66,900 KRW) while keeping netMarginRate/netProfitKrw synced
      target.sellingPriceKrw = 66900;
      target.netProfitKrw = 21100;
      target.netMarginRate = 0.315;
      target.merchandising = {
        grade: 'B',
        priceSweetSpot: 'HIGH_TICKET',
        returnRiskLevel: 'MEDIUM',
        syncedChannelCount: 7,
        strengths: [],
        risks: ['고객단가(75,900원) 구간으로 상세페이지 신뢰와 후기 보강이 필요하다'],
        sourcingTip: 'stale',
      };
      runtime.db.upsertProduct(target);

      const res = await request(runtime.app)
        .post(`/api/admin/products/${target.id}/rebuild-detail`)
        .set('x-admin-key', 'rebuild-consistency-key')
        .send({})
        .expect(200);

      // Must recalculate from actual stored 66,900 KRW (OPTIMAL sweet spot), NOT stale 75,900 KRW!
      expect(res.body.product.merchandising.priceSweetSpot).toBe('OPTIMAL');
      expect(
        res.body.product.merchandising.risks.some((r: string) => r.includes('75,900원')),
      ).toBe(false);
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });

  it('never exposes admin username on unauthenticated auth/status or bootstrap-info endpoints', async () => {
    const runtime = createApp({
      dbPath: ':memory:',
      adminApiKey: 'privacy-gate-key',
      enableRateLimit: false,
    });
    try {
      const setupRes = await request(runtime.app)
        .post('/api/admin/auth/setup')
        .send({ username: 'secret_operator', password: 'StrongPassword2026!' })
        .expect(201);

      const unauthStatus = await request(runtime.app).get('/api/admin/auth/status').expect(200);
      expect(unauthStatus.body.auth.accountExists).toBe(true);
      expect(unauthStatus.body.auth.authenticated).toBe(false);
      expect(unauthStatus.body.auth.username).toBeNull();

      const unauthBoot = await request(runtime.app).get('/api/admin/bootstrap-info').expect(200);
      expect(unauthBoot.body.accountExists).toBe(true);
      expect(unauthBoot.body.username).toBeNull();

      const authStatus = await request(runtime.app)
        .get('/api/admin/auth/status')
        .set('Authorization', `Bearer ${setupRes.body.token}`)
        .expect(200);
      expect(authStatus.body.auth.authenticated).toBe(true);
      expect(authStatus.body.auth.username).toBe('secret_operator');
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });
});
