import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  SUPPLIER_DIRECTORY,
  buildChannelListingPlans,
  isRealExternalProductId,
  type SupplierItemRaw,
} from '../shared/src/index.js';
import {
  buildElevenStProductXml,
  buildEsmJwtToken,
  buildEsmProductPayload,
  buildKakaoTalkStorePayload,
  buildLotteOnProductPayload,
} from '../server/src/adapters/extendedPlatformAdapters.js';
import { createApp } from '../server/src/app.js';

function makeItem(): SupplierItemRaw {
  return {
    supplierItemNo: '52012278',
    market: 'supply',
    title: '세면대 벽부착 무타공 욕실 선반 일자형',
    categoryCode: '02_01_00_00_00',
    categoryName: '수납·정리',
    supplyPriceKrw: 7750,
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
    supplierId: 'sup_bath_01',
    supplierName: '배스리빙',
    supplierGrade: 'GOLD',
    avgDispatchDays: 1.0,
    supplierReturnRate: 0.015,
    demandScore: 86,
    thumbnailUrl: 'https://example.com/shelf.jpg',
    imageUrls: ['https://example.com/shelf.jpg'],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '벽면 타공 없이 간편하게 부착해 사용하는 욕실 수납 선반입니다.',
    options: [
      { optionCode: '00', optionName: '일자형 블랙', priceDeltaKrw: 0, stockQty: 120, active: true },
    ],
    keywords: ['욕실선반', '무타공선반'],
    sourceUrl: 'https://domeme.domeggook.com/s/52012278',
    fetchedAt: '2026-11-29T00:00:00.000Z',
  };
}

describe('Truthfulness Audit & Full 5-Supplier / 7-Channel Registration Verification', () => {
  it('never hardcodes connected=true in SUPPLIER_DIRECTORY or static manuals-bundle.json', () => {
    expect(SUPPLIER_DIRECTORY.every((s) => s.connected === false)).toBe(true);
    expect(SUPPLIER_DIRECTORY.every((s) => s.connectionState === 'NOT_CONNECTED')).toBe(true);

    const bundlePath = path.resolve(process.cwd(), 'client', 'public', 'data', 'manuals-bundle.json');
    const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8')) as {
      suppliers: Array<{ source: string; connected: boolean; connectionState?: string }>;
    };
    expect(bundle.suppliers.length).toBe(5);
    expect(bundle.suppliers.every((s) => s.connected === false)).toBe(true);
    expect(bundle.suppliers.every((s) => s.connectionState === 'NOT_CONNECTED')).toBe(true);
  });

  it('never fabricates synthetic externalProductId or externalProductUrl for un-uploaded channels', () => {
    const plans = buildChannelListingPlans(makeItem(), DEFAULT_MARGIN_POLICY, true, {
      coupangOutboundCode: '24490704',
      coupangReturnCenterCode: '1002577858',
    });

    const own = plans.find((p) => p.channel === 'OWN_MALL')!;
    expect(own.externalProductId).toBe('OWN-52012278');

    const externals = plans.filter((p) => p.channel !== 'OWN_MALL');
    expect(externals).toHaveLength(6);
    for (const plan of externals) {
      expect(plan.externalProductId).toBeNull();
      expect(plan.externalProductUrl).toBeNull();
      expect(plan.liveRegistered).toBe(false);
    }

    // Legacy synthetic prefix guard
    expect(isRealExternalProductId('COUPANG_WING', 'CPW-52012278')).toBe(false);
    expect(isRealExternalProductId('NAVER_SMARTSTORE', 'NVS-52012278')).toBe(false);
    expect(isRealExternalProductId('ELEVEN_ST', '11S-52012278')).toBe(false);
    expect(isRealExternalProductId('GMARKET_AUCTION', 'ESM-52012278')).toBe(false);
    expect(isRealExternalProductId('KAKAO_TALKSTORE', 'KKO-52012278')).toBe(false);
    expect(isRealExternalProductId('LOTTE_ON', 'LON-52012278')).toBe(false);
    // Real marketplace numeric IDs pass
    expect(isRealExternalProductId('COUPANG_WING', '16483404212')).toBe(true);
    expect(isRealExternalProductId('NAVER_SMARTSTORE', '13843604762')).toBe(true);
  });

  it('reports honest NOT_CONNECTED suppliers, NOT_CONNECTED drift status, 0-order seller score, and real-only storefront channelBadges', async () => {
    const envKeys = [
      'DOMEGGOOK_API_KEY',
      'DOMEGGOOK_USER_PW',
      'OWNERCLAN_API_TOKEN',
      'ONCHANNEL_API_KEY',
      'DOMETOPIA_API_KEY',
      'ZENTRADE_API_KEY',
      'COUPANG_ACCESS_KEY',
      'COUPANG_SECRET_KEY',
      'NAVER_CLIENT_ID',
      'NAVER_CLIENT_SECRET',
      'ELEVEN_ST_API_KEY',
      'ESM_API_KEY',
      'ESM_SECRET_KEY',
      'KAKAO_STORE_API_KEY',
      'LOTTE_ON_API_KEY',
    ];
    const savedEnv = new Map<string, string | undefined>();
    for (const k of envKeys) {
      savedEnv.set(k, process.env[k]);
      delete process.env[k];
    }

    const runtime = createApp({ dbPath: ':memory:', adminApiKey: 'truth-key', enableRateLimit: false });
    try {
      await runtime.autopilot.bootstrapIfEmpty();

      // 1. Dashboard: unconfigured suppliers MUST NOT be connected=true; 0 orders MUST NOT be 100점!
      const dashRes = await request(runtime.app)
        .get('/api/admin/dashboard')
        .set('x-admin-key', 'truth-key')
        .expect(200);

      for (const sup of dashRes.body.suppliers as Array<{ source: string; connected: boolean; connectionState: string }>) {
        expect(sup.connected).toBe(false);
        expect(sup.connectionState).toBe('NOT_CONNECTED');
      }

      expect(dashRes.body.scorecard.hasRealOrderData).toBe(false);
      expect(dashRes.body.scorecard.realOrderCount).toBe(0);
      expect(dashRes.body.scorecard.estimatedWingSellerScore).toBe(0);
      expect(dashRes.body.scorecard.onTimeDispatchRate).toBe(0);
      expect(dashRes.body.scorecard.orderFulfillmentRate).toBe(0);

      // Channel summary: ONLY OWN_MALL is apiConnected & has liveRegisteredProducts > 0
      const chMap = new Map<string, { apiConnected: boolean; liveRegisteredProducts: number; eligibleProducts: number }>(
        (dashRes.body.channelSummary as Array<{ channel: string; apiConnected: boolean; liveRegisteredProducts: number; eligibleProducts: number }>).map(
          (c) => [c.channel, c],
        ),
      );
      expect(chMap.get('OWN_MALL')?.apiConnected).toBe(true);
      expect(chMap.get('OWN_MALL')?.liveRegisteredProducts).toBeGreaterThan(0);
      for (const extCh of ['COUPANG_WING', 'NAVER_SMARTSTORE', 'ELEVEN_ST', 'GMARKET_AUCTION', 'KAKAO_TALKSTORE', 'LOTTE_ON']) {
        expect(chMap.get(extCh)?.apiConnected).toBe(false);
        expect(chMap.get(extCh)?.liveRegisteredProducts).toBe(0);
      }

      // 2. Adaptation drift registry: unconfigured suppliers MUST be NOT_CONNECTED, NEVER HEALTHY!
      const adaptRes = await request(runtime.app)
        .get('/api/admin/adaptation')
        .set('x-admin-key', 'truth-key')
        .expect(200);
      for (const m of adaptRes.body.adaptation.supplierMappings as Array<{ source: string; lastDriftStatus: string }>) {
        expect(m.lastDriftStatus).toBe('NOT_CONNECTED');
      }

      // 3. Public Storefront: channelBadges MUST ONLY contain OWN_MALL with buyer-safe label and zero wholesale text leaks!
      const storeRes = await request(runtime.app).get('/api/store/products').expect(200);
      expect(storeRes.body.products.length).toBeGreaterThan(0);
      for (const p of storeRes.body.products as Array<{
        description: string;
        legalNotice: string;
        channelBadges: Array<{ channel: string; label: string }>;
      }>) {
        expect(p.channelBadges.map((b) => b.channel)).toEqual(['OWN_MALL']);
        expect(p.channelBadges[0]?.label).toBe('모아셀렉트 공식몰');
        const buyerPayload = `${p.description}\n${p.legalNotice}\n${p.channelBadges[0]?.label ?? ''}`;
        expect(buyerPayload).not.toMatch(/도매꾹|도매매|위탁공급|위탁몰|오너클랜|온채널|도매토피아|젠트레이드/);
      }
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
      for (const [k, v] of savedEnv.entries()) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('persists credentials for all 4 additional suppliers & 4 additional channels securely without leaking secrets', async () => {
    const runtime = createApp({ dbPath: ':memory:', adminApiKey: 'truth-key', enableRateLimit: false });
    try {
      const secretMarker = 'SUPER_SECRET_TOKEN_DO_NOT_LEAK_9988';
      const putRes = await request(runtime.app)
        .put('/api/admin/integrations')
        .set('x-admin-key', 'truth-key')
        .send({
          ownerclanEnabled: true,
          ownerclanUserId: 'oc_seller_1',
          ownerclanApiToken: `${secretMarker}_OC`,
          onchannelEnabled: true,
          onchannelUserId: 'onch_1',
          onchannelApiKey: `${secretMarker}_ONCH`,
          dometopiaEnabled: true,
          dometopiaUserId: 'dt_1',
          dometopiaApiKey: `${secretMarker}_DT`,
          zentradeEnabled: true,
          zentradeUserId: 'zt_1',
          zentradeApiKey: `${secretMarker}_ZT`,
          elevenStEnabled: true,
          elevenStApiKey: `${secretMarker}_11ST`,
          gmarketAuctionEnabled: true,
          esmMasterId: 'esm_master_1',
          esmApiKey: `${secretMarker}_ESM_KEY`,
          esmSecretKey: `${secretMarker}_ESM_SEC`,
          kakaoTalkStoreEnabled: true,
          kakaoSellerId: 'kakao_seller_1',
          kakaoApiKey: `${secretMarker}_KKO`,
          lotteOnEnabled: true,
          lotteOnSellerId: 'LO100999',
          lotteOnApiKey: `${secretMarker}_LON`,
        })
        .expect(200);

      // Secret values MUST NEVER appear in the response JSON!
      const rawJson = JSON.stringify(putRes.body);
      expect(rawJson).not.toContain(secretMarker);

      // Non-secret config flags & IDs are accurately persisted
      const cfg = putRes.body.config;
      expect(cfg.ownerclanEnabled).toBe(true);
      expect(cfg.ownerclanUserId).toBe('oc_seller_1');
      expect(cfg.ownerclanTokenConfigured).toBe(true);
      expect(cfg.onchannelApiKeyConfigured).toBe(true);
      expect(cfg.dometopiaApiKeyConfigured).toBe(true);
      expect(cfg.zentradeApiKeyConfigured).toBe(true);
      expect(cfg.elevenStApiKeyConfigured).toBe(true);
      expect(cfg.esmMasterId).toBe('esm_master_1');
      expect(cfg.esmApiKeyConfigured).toBe(true);
      expect(cfg.kakaoSellerId).toBe('kakao_seller_1');
      expect(cfg.kakaoApiKeyConfigured).toBe(true);
      expect(cfg.lotteOnSellerId).toBe('LO100999');
      expect(cfg.lotteOnApiKeyConfigured).toBe(true);

      // Dummy tokens MUST NEVER falsely report ok=true or LIVE_CONNECTED!
      expect(putRes.body.extendedHealth.suppliers.OWNERCLAN.ok).toBe(false);
      expect(putRes.body.extendedHealth.suppliers.ONCHANNEL.ok).toBe(false);
      expect(putRes.body.extendedHealth.suppliers.DOMETOPIA.ok).toBe(false);
      expect(putRes.body.extendedHealth.suppliers.ZENTRADE.ok).toBe(false);
      expect(putRes.body.extendedHealth.channels.ELEVEN_ST.ok).toBe(false);
      expect(putRes.body.extendedHealth.channels.GMARKET_AUCTION.ok).toBe(false);
      expect(putRes.body.extendedHealth.channels.KAKAO_TALKSTORE.ok).toBe(false);
      expect(putRes.body.extendedHealth.channels.LOTTE_ON.ok).toBe(false);

      // Unauthenticated dashboard is strictly blocked (401 private gate)
      await request(runtime.app).get('/api/admin/dashboard').expect(401);
      const authedDash = await request(runtime.app)
        .get('/api/admin/dashboard')
        .set('x-admin-key', 'truth-key')
        .expect(200);
      expect(authedDash.body.config.ownerclanUserId).toBe('oc_seller_1');
      expect(authedDash.body.config.esmMasterId).toBe('esm_master_1');

      // Extended payload builders produce valid non-selling drafts with zero wholesale leaks
      const jwt = buildEsmJwtToken({
        masterId: 'esm_master_1',
        apiKey: 'api_k',
        secretKey: 'sec_k',
        nowSec: 1700000000,
      });
      expect(jwt.split('.')).toHaveLength(3);

      const raw = makeItem();
      const plans = buildChannelListingPlans(raw, DEFAULT_MARGIN_POLICY, true);
      await runtime.autopilot.bootstrapIfEmpty();
      const sampleProduct = runtime.db.listProducts()[0]!;
      const xml11 = buildElevenStProductXml(sampleProduct, plans.find((p) => p.channel === 'ELEVEN_ST')!);
      expect(xml11).toContain('<selStatCd>104</selStatCd>');
      expect(xml11).not.toContain('도매꾹');

      const esmPayload = buildEsmProductPayload(sampleProduct, plans.find((p) => p.channel === 'GMARKET_AUCTION')!, 'esm_master_1');
      expect((esmPayload.itemBasicInfo as Record<string, unknown>).displayStatus).toBe('STOP_SELLING');

      const kakaoPayload = buildKakaoTalkStorePayload(sampleProduct, plans.find((p) => p.channel === 'KAKAO_TALKSTORE')!, 'kakao_seller_1');
      expect(kakaoPayload.status).toBe('SUSPENDED');

      const lottePayload = buildLotteOnProductPayload(sampleProduct, plans.find((p) => p.channel === 'LOTTE_ON')!, 'LO100999');
      expect(lottePayload.slStatCd).toBe('SOUT');
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });
});
