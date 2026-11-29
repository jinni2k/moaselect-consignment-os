import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  BUYER_FORBIDDEN_WHOLESALE_RE,
  DEFAULT_MARGIN_POLICY,
  buildProductPageBlueprint,
  evaluateSupplierItem,
  extractMediaFromSupplierHtml,
  mapDomeggookItemViewToSupplierItem,
  normalizeBuyerOriginCountry,
  renderPremiumProductDetailHtml,
  runRealtimeOrderLifecycleSimulation,
  type StoreProduct,
} from '../shared/src/index.js';
import {
  buildCoupangWingProductPayload,
  buildNaverSmartStorePayload,
} from '../server/src/adapters/channelAdapters.js';
import { createApp } from '../server/src/app.js';

describe('Zero-Wholesale Buyer Copy, Premium Product Page + Video Builder & Real-Time 10-Stage Simulator', () => {
  it('purges ALL Domeggook/Domeme/API/wholesale leaks and extracts licensed detail images + videos', () => {
    const rawHtml = `
      <div>
        <img src="https://cdn1.domeggook.com/banner/notice_logo.jpg" />
        <img src="https://gi.esmplus.com/vendor/item/001.jpg" />
        <img src="https://gi.esmplus.com/vendor/item/002.jpg" />
        <img src="https://gi.esmplus.com/vendor/item/anim.gif" />
        <video controls><source src="https://cdn.example.com/demo/bath-shelf.mp4" type="video/mp4" /></video>
        <iframe src="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></iframe>
      </div>
    `;

    const extracted = extractMediaFromSupplierHtml(rawHtml, { canUseImage: true });
    expect(extracted.detailImageUrls).toEqual([
      'https://gi.esmplus.com/vendor/item/001.jpg',
      'https://gi.esmplus.com/vendor/item/002.jpg',
    ]);
    expect(extracted.videoUrls).toEqual([
      'https://cdn.example.com/demo/bath-shelf.mp4',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    ]);

    expect(normalizeBuyerOriginCountry('수입산_아시아_중국')).toBe('중국');
    expect(normalizeBuyerOriginCountry('수입산_유럽_독일')).toBe('독일');
    expect(normalizeBuyerOriginCountry('국내산')).toBe('대한민국');

    const raw = mapDomeggookItemViewToSupplierItem(
      {
        domeggook: {
          basis: {
            no: 52012278,
            status: '판매중',
            title: '세면대 벽부착 무타공 욕실 선반 일자형/U자형',
            keywords: { kw: ['욕실선반', '무타공선반'] },
            tax: '과세상품',
          },
          price: { supply: 7250, resale: { Recommand: 19900 } },
          qty: { inventory: '300', supplyUnit: 1 },
          deli: {
            pay: '선결제',
            supply: { type: '고정배송비', fee: '3000' },
            sendAvg: '0.3',
            merge: { enable: 'y' },
            feeExtra: { jeju: '4000', islands: '7000' },
          },
          thumb: { original: 'https://cdn1.domeggook.com/upload/item/sample.jpg' },
          desc: { license: { usable: 'true' }, contents: { item: rawHtml } },
          selectOpt: JSON.stringify({
            type: 'combination',
            data: {
              '00': { name: '일자형-화이트', sup: '1', supPrice: '0', qty: '100', hid: '0' },
              '01': { name: 'U자형-블랙', sup: '1', supPrice: '0', qty: '100', hid: '0' },
            },
          }),
          seller: { id: 'kingtrade', nick: '킹트레이드', rank: '6', power: 'true' },
          detail: { country: '수입산_아시아_중국', infoDuty: { item: [] } },
          category: { current: { name: '욕실선반', code: '01_01_00' } },
          return: { deliAmt: 3000 },
          etc: { denyMarket: 'false' },
        },
      },
      { supplierItemNo: '52012278', market: 'supply' },
    )!;

    expect(raw.originCountry).toBe('중국');
    expect(raw.detailImageUrls).toHaveLength(2);
    expect(raw.videoUrls).toHaveLength(2);
    expect(raw.detailDescription).not.toMatch(BUYER_FORBIDDEN_WHOLESALE_RE);

    const ev = evaluateSupplierItem(raw, DEFAULT_MARGIN_POLICY, {
      coupangOutboundCode: '24490704',
      coupangReturnCenterCode: '1002577858',
    });

    const bp = buildProductPageBlueprint({
      title: ev.compliance.sanitizedTitle,
      catalogCode: 'NO. 035',
      categoryName: raw.categoryName,
      originCountry: raw.originCountry,
      avgDispatchDays: raw.avgDispatchDays,
      sellingPriceKrw: ev.recommendedSellingPriceKrw,
      marketReferencePriceKrw: raw.marketReferencePriceKrw,
      customerShippingFeeKrw: 3000,
      returnShippingFeeKrw: 3000,
      kcCertNumber: null,
      thumbnailUrl: raw.thumbnailUrl,
      detailImageUrls: raw.detailImageUrls,
      videoUrls: raw.videoUrls,
      options: raw.options.map((o) => ({
        optionName: o.optionName,
        sellingDeltaKrw: 0,
        stockQty: o.stockQty,
        active: o.active,
      })),
      keywords: raw.keywords,
    });

    expect(bp.hasVideo).toBe(true);
    expect(bp.detailImageCount).toBe(2);
    expect(bp.highlights.length).toBeGreaterThanOrEqual(3);
    expect(bp.careAndInstallTips.some((t) => t.includes('12~24시간'))).toBe(true);

    const storefrontHtml = renderPremiumProductDetailHtml(bp, ev.compliance.legalNoticeHtml, {
      target: 'STOREFRONT',
      representativeImageUrl: raw.thumbnailUrl,
    });
    expect(storefrontHtml).toContain('<video ');
    expect(storefrontHtml).toContain('youtube.com/embed/dQw4w9WgXcQ');
    expect(storefrontHtml).toContain('https://gi.esmplus.com/vendor/item/001.jpg');

    const product: StoreProduct = {
      id: 'prd_clean_035',
      catalogCode: 'NO. 035',
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: raw.supplierItemNo,
      market: raw.market,
      sourceUrl: raw.sourceUrl,
      originalTitle: raw.title,
      title: ev.compliance.sanitizedTitle,
      categoryCode: raw.categoryCode,
      categoryName: raw.categoryName,
      status: 'REVIEW_QUEUE',
      statusReason: '검토대기',
      supplyPriceKrw: raw.supplyPriceKrw,
      supplierShippingFeeKrw: raw.supplierShippingFeeKrw,
      marketReferencePriceKrw: raw.marketReferencePriceKrw,
      sellingPriceKrw: ev.recommendedSellingPriceKrw,
      customerShippingFeeKrw: 3000,
      returnShippingFeeKrw: 3000,
      remoteAreaShippingFeeKrw: 7000,
      netProfitKrw: ev.margin.netProfitKrw,
      netMarginRate: ev.margin.netMarginRate,
      selectionScore: ev.totalScore,
      stockQty: raw.stockQty,
      canMergeShipping: true,
      taxInvoiceAvailable: true,
      kcCertNumber: null,
      originCountry: raw.originCountry,
      supplierId: raw.supplierId,
      supplierName: raw.supplierName,
      supplierGrade: raw.supplierGrade,
      avgDispatchDays: raw.avgDispatchDays,
      supplierReturnRate: raw.supplierReturnRate,
      thumbnailUrl: raw.thumbnailUrl,
      imageUrls: raw.imageUrls,
      detailImageUrls: raw.detailImageUrls,
      videoUrls: raw.videoUrls,
      pageBlueprint: bp,
      detailHtml: storefrontHtml,
      description: bp.subheadline,
      legalNotice: ev.compliance.legalNoticeHtml,
      options: raw.options.map((o) => ({
        optionCode: o.optionCode,
        optionName: o.optionName,
        supplyDeltaKrw: o.priceDeltaKrw,
        sellingDeltaKrw: 0,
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

    const cpPlan = ev.channelPlans.find((c) => c.channel === 'COUPANG_WING')!;
    const nvPlan = ev.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE')!;

    const cpPayload = buildCoupangWingProductPayload(
      product,
      cpPlan,
      {
        mode: 'LIVE',
        enabled: true,
        vendorId: 'A00185260',
        vendorUserId: 'jinni2k',
        accessKey: 'a',
        secretKey: 'b',
        outboundShippingPlaceCode: '24490704',
        returnCenterCode: '1002577858',
      },
      { uploadMode: 'PRIVATE_DRAFT' },
    );
    const nvPayload = buildNaverSmartStorePayload(product, nvPlan, {}, { uploadMode: 'PRIVATE_DRAFT' });

    // Buyer-facing Coupang & Naver payloads must contain ZERO wholesale/API/Domeggook/wholesaler-nick/itemNo leaks
    const cpSerialized = JSON.stringify({
      manufacture: cpPayload.manufacture,
      afterServiceInformation: cpPayload.afterServiceInformation,
      items: (cpPayload.items as Array<Record<string, unknown>>).map((it) => ({
        itemName: it.itemName,
        modelNo: it.modelNo,
        emptyBarcodeReason: it.emptyBarcodeReason,
        contents: it.contents,
        notices: it.notices,
      })),
    });
    const nvOrigin = nvPayload.originProduct as Record<string, unknown>;
    const nvSerialized = JSON.stringify({
      name: nvOrigin.name,
      detailContent: nvOrigin.detailContent,
      detailAttribute: nvOrigin.detailAttribute,
    });

    for (const blob of [product.description, product.legalNotice, storefrontHtml, cpSerialized, nvSerialized]) {
      expect(blob).not.toMatch(BUYER_FORBIDDEN_WHOLESALE_RE);
      expect(blob).not.toContain('킹트레이드');
      expect(blob).not.toContain('52012278');
    }

    // Coupang uses HTML content type with licensed detail images included
    const cpItem0 = (cpPayload.items as Array<Record<string, unknown>>)[0]!;
    const cpContents0 = (cpItem0.contents as Array<Record<string, unknown>>)[0]!;
    expect(cpContents0.contentsType).toBe('HTML');
    expect(cpItem0.modelNo).toBe('NO.035');
  });

  it('streams all 10 stages of the real-time order-to-settlement simulator via SSE and JSON API', async () => {
    const runtime = createApp({ dbPath: ':memory:', adminApiKey: 'test-key', enableRateLimit: false });
    try {
      await request(runtime.app)
        .post('/api/admin/sourcing/run')
        .set('x-admin-key', 'test-key')
        .send({ limit: 3, initialStatus: 'REVIEW_QUEUE' })
        .expect(200);

      const productsRes = await request(runtime.app)
        .get('/api/admin/products')
        .set('x-admin-key', 'test-key')
        .expect(200);
      const firstProduct = productsRes.body.products[0] as StoreProduct;
      expect(firstProduct).toBeDefined();

      // Direct pure simulator test with live stage callback
      const seenStages: string[] = [];
      const directReport = await runRealtimeOrderLifecycleSimulation({
        product: firstProduct,
        policy: DEFAULT_MARGIN_POLICY,
        channel: 'COUPANG_WING',
        emoneyBalanceKrw: 500000,
        includeStockoutGuardTest: true,
        stepDelayMs: 0,
        onStage: (evt) => {
          if (evt.status === 'PASSED') seenStages.push(evt.stageId);
        },
      });
      expect(directReport.allPassed).toBe(true);
      expect(directReport.stages).toHaveLength(10);
      expect(seenStages).toHaveLength(10);
      expect(directReport.stockoutGuardVerified).toBe(true);
      expect(directReport.realizedNetProfitKrw).toBeGreaterThan(0);

      // HTTP JSON endpoint test
      const jsonRes = await request(runtime.app)
        .post('/api/admin/simulation/order-lifecycle')
        .set('x-admin-key', 'test-key')
        .send({
          productId: firstProduct.id,
          channel: 'NAVER_SMARTSTORE',
          quantity: 1,
          includeStockoutGuardTest: true,
          stepDelayMs: 0,
        })
        .expect(200);
      expect(jsonRes.body.report.allPassed).toBe(true);
      expect(jsonRes.body.report.stages).toHaveLength(10);

      // HTTP SSE live streaming endpoint test
      const sseRes = await request(runtime.app)
        .post('/api/admin/simulation/order-lifecycle/stream')
        .set('x-admin-key', 'test-key')
        .send({
          productId: firstProduct.id,
          channel: 'COUPANG_WING',
          quantity: 1,
          includeStockoutGuardTest: true,
          stepDelayMs: 0,
        })
        .expect(200);
      expect(sseRes.headers['content-type']).toContain('text/event-stream');
      expect(sseRes.text).toContain('event: stage');
      expect(sseRes.text).toContain('S10_EXCEPTION_ZERO_COST_GUARD');
      expect(sseRes.text).toContain('event: complete');

      // Production real orders table MUST remain completely clean (0 fake orders persisted)
      const ordersRes = await request(runtime.app)
        .get('/api/admin/orders')
        .set('x-admin-key', 'test-key')
        .expect(200);
      expect(ordersRes.body.orders).toHaveLength(0);
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });
});
