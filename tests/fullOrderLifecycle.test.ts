import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  evaluateSupplierItem,
  type StoreProduct,
  type SupplierItemRaw,
} from '../shared/src/index.js';
import { createApp } from '../server/src/app.js';

function createRealProductNo035Raw(): SupplierItemRaw {
  return {
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: '52012278',
    market: 'supply',
    title: '세면대 벽부착 무타공 욕실 선반 일자형/U자형',
    categoryCode: '02_01_03_00_00',
    categoryName: '수납·정리',
    supplyPriceKrw: 7250,
    marketReferencePriceKrw: 21400,
    minOrderQty: 1,
    stockQty: 50293,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: false,
    kcCertNumber: null,
    originCountry: '수입산_아시아_중국',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 3000,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 7000,
    returnShippingFeeKrw: 3000,
    supplierId: 'kingtrade',
    supplierName: '킹트레이드',
    supplierGrade: 'PLATINUM',
    avgDispatchDays: 0.3,
    supplierReturnRate: 0.018,
    demandScore: 90,
    thumbnailUrl: 'https://cdn1.domeggook.com/upload/item/sample_52012278.jpg',
    imageUrls: ['https://cdn1.domeggook.com/upload/item/sample_52012278.jpg'],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '도매꾹·도매매 공식 Open API(v4.6) 연동 상품(52012278)입니다.',
    options: [
      { optionCode: '00', optionName: '일자형 그레이', priceDeltaKrw: 0, stockQty: 11649, active: true },
      { optionCode: '01', optionName: '일자형 화이트', priceDeltaKrw: 0, stockQty: 12791, active: true },
      { optionCode: '02', optionName: 'U자형 그레이', priceDeltaKrw: 0, stockQty: 14097, active: true },
      { optionCode: '03', optionName: 'U자형 화이트', priceDeltaKrw: 0, stockQty: 11756, active: true },
    ],
    keywords: ['무타공욕실선반', '세면대선반', '욕실정리'],
    sourceUrl: 'https://domeme.domeggook.com/s/52012278',
    fetchedAt: '2026-11-29T00:00:00.000Z',
  };
}

function seedRealProductNo035(runtime: ReturnType<typeof createApp>): StoreProduct {
  const raw = createRealProductNo035Raw();
  // Register live supplier item into adapter sandbox registry for real-time pre-dispatch stock/cost verification
  (runtime.autopilot as unknown as {
    domeggook: { sandboxItems: Map<string, SupplierItemRaw> };
  }).domeggook.sandboxItems.set(raw.supplierItemNo, structuredClone(raw));

  const ev = evaluateSupplierItem(raw, DEFAULT_MARGIN_POLICY, {
    coupangOutboundCode: '24490704',
    coupangReturnCenterCode: '1002577858',
  });
  const now = new Date().toISOString();
  const plans = ev.channelPlans.map((cp) => {
    if (cp.channel === 'COUPANG_WING') {
      return {
        ...cp,
        externalProductId: '16483404212',
        externalProductUrl:
          'https://wing.coupang.com/tenants/seller-web/vendor-inventory/modify?productId=16483404212',
      };
    }
    if (cp.channel === 'NAVER_SMARTSTORE') {
      return {
        ...cp,
        externalProductId: '13843604762',
        externalProductUrl: 'https://sell.smartstore.naver.com/#/products/edit/13843604762',
      };
    }
    return cp;
  });

  const product: StoreProduct = {
    id: 'prd_aec11e54c692',
    catalogCode: 'NO. 035',
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: raw.supplierItemNo,
    market: 'supply',
    sourceUrl: raw.sourceUrl,
    originalTitle: raw.title,
    title: ev.compliance.sanitizedTitle,
    categoryCode: raw.categoryCode,
    categoryName: raw.categoryName,
    status: 'PUBLISHED',
    statusReason: '전 구간 자동화 E2E 검증 대상 (쿠팡 16483404212 / 네이버 13843604762)',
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
    merchandising: ev.merchandising,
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
    description: ev.compliance.sanitizedDescription,
    legalNotice: ev.compliance.legalNoticeHtml,
    options: raw.options.map((o) => ({
      optionCode: o.optionCode,
      optionName: o.optionName,
      supplyDeltaKrw: o.priceDeltaKrw,
      sellingDeltaKrw: 0,
      stockQty: o.stockQty,
      active: true,
    })),
    keywords: raw.keywords,
    channelPlans: plans,
    salesCount: 0,
    returnCount: 0,
    marginBreachCount: 0,
    lastSyncedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  runtime.db.upsertProduct(product);
  return product;
}

describe('Full Automated Post-Listing Order-to-Settlement Lifecycle (NO. 035)', () => {
  it('executes complete 10-stage workflow: Coupang/Naver ingestion -> option matching -> e-money recovery -> supplier dispatch -> ack -> tracking push -> delivery -> confirmation -> VAT CSV -> claim & CS', async () => {
    const runtime = createApp({
      dbPath: ':memory:',
      adminApiKey: 'lifecycle-test-key',
      enableRateLimit: false,
    });

    try {
      const product = seedRealProductNo035(runtime);
      const cfg = runtime.db.getIntegrationConfig();
      // Start with insufficient e-money (5,000 KRW) to prove AWAITING_EMONEY guard + auto-recovery!
      cfg.emoneyBalanceKrw = 5000;
      runtime.db.saveIntegrationConfig(cfg);

      const channels = (
        runtime.autopilot as unknown as {
          channels: {
            pollCoupangOrders: (...args: unknown[]) => Promise<unknown>;
            pollNaverOrders: (...args: unknown[]) => Promise<unknown>;
            acknowledgeCoupangOrders: (...args: unknown[]) => Promise<unknown>;
            confirmNaverOrders: (...args: unknown[]) => Promise<unknown>;
            pushCoupangTracking: (...args: unknown[]) => Promise<unknown>;
            pushNaverTracking: (...args: unknown[]) => Promise<unknown>;
          };
        }
      ).channels;

      // Stage 1: Simulate 2 real buyers purchasing different options on Coupang Wing (16483404212) and Naver SmartStore (13843604762)
      vi.spyOn(channels, 'pollCoupangOrders').mockResolvedValue({
        ok: true,
        status: 200,
        message: '쿠팡 윙 ACCEPT 발주서 1건 조회 완료',
        orders: [
          {
            shipmentBoxId: '98765001',
            orderId: '240011223344',
            orderedAt: '2026-11-29T03:00:00Z',
            status: 'ACCEPT',
            receiverName: '김민수',
            receiverPhone: '0502-1111-2222',
            postalCode: '06236',
            address: '서울특별시 강남구 테헤란로 152',
            addressDetail: '10층',
            deliveryMemo: '문 앞에 놓아주세요',
            shippingPriceKrw: 3000,
            remotePriceKrw: 0,
            items: [
              {
                vendorItemId: '8877665502',
                sellerProductId: '16483404212',
                sellerProductName: product.title,
                vendorItemName: `${product.title}, U자형 그레이`,
                externalVendorSkuCode: 'NO.035-02',
                shippingCount: 1,
                salesPriceKrw: 16900,
                orderPriceKrw: 16900,
              },
            ],
          },
        ],
      });

      vi.spyOn(channels, 'pollNaverOrders').mockResolvedValue({
        ok: true,
        status: 200,
        message: '네이버 스마트스토어 PAYED 상품주문 1건 조회 완료',
        orders: [
          {
            productOrderId: '2026112999001122',
            orderId: '2026112988001122',
            productOrderStatus: 'PAYED',
            productId: '13905480835',
            originProductNo: '13843604762',
            productName: product.title,
            productOption: '옵션: U자형 화이트',
            optionManageCode: '',
            sellerProductCode: '',
            quantity: 2,
            unitPriceKrw: 14900,
            totalPaymentAmountKrw: 32800,
            deliveryFeeAmountKrw: 3000,
            receiverName: '이서연',
            receiverPhone: '010-9876-5432',
            postalCode: '13529',
            address: '경기도 성남시 분당구 판교역로 166',
            addressDetail: 'A동 302호',
            deliveryMemo: '경비실 보관',
            paymentDate: '2026-11-29T03:05:00Z',
          },
        ],
      });

      const cpAckSpy = vi
        .spyOn(channels, 'acknowledgeCoupangOrders')
        .mockResolvedValue({ ok: true, status: 200, message: '쿠팡 윙 상품준비중(INSTRUCT) 전환 1건 완료' });
      const nvConfirmSpy = vi
        .spyOn(channels, 'confirmNaverOrders')
        .mockResolvedValue({ ok: true, status: 200, confirmedIds: ['2026112999001122'], message: '네이버 발주확인 1건 완료' });

      // Simulate transient failure on first Coupang tracking push, then success on retry!
      let cpPushAttempt = 0;
      const cpPushSpy = vi.spyOn(channels, 'pushCoupangTracking').mockImplementation(async () => {
        cpPushAttempt += 1;
        if (cpPushAttempt === 1) {
          return { ok: false, status: 503, message: '쿠팡 송장 API 일시 지연' };
        }
        return { ok: true, status: 200, message: '쿠팡 윙 송장 등록 1건 완료' };
      });
      const nvPushSpy = vi
        .spyOn(channels, 'pushNaverTracking')
        .mockResolvedValue({ ok: true, status: 200, message: '네이버 발송처리 1건 완료' });

      // Execute Stage 1 & Stage 2: Poll channels with low e-money -> both ingested and safely held in AWAITING_EMONEY
      const poll1 = await request(runtime.app)
        .post('/api/admin/orders/poll-channels')
        .set('x-admin-key', 'lifecycle-test-key')
        .send({ hoursBack: 24, autoDispatch: true })
        .expect(200);

      expect(poll1.body.coupang.ingestedCount).toBe(1);
      expect(poll1.body.naver.ingestedCount).toBe(1);
      expect(poll1.body.coupang.dispatchedCount).toBe(0);
      expect(poll1.body.naver.dispatchedCount).toBe(0);

      const heldOrders = runtime.db.listOrders();
      const cpOrder = heldOrders.find((o) => o.salesChannel === 'COUPANG_WING')!;
      const nvOrder = heldOrders.find((o) => o.salesChannel === 'NAVER_SMARTSTORE')!;

      // Exact option matching verified (NO wrong option mis-shipment!)
      expect(cpOrder.items[0]!.optionCode).toBe('02');
      expect(cpOrder.items[0]!.optionName).toBe('U자형 그레이');
      expect(nvOrder.items[0]!.optionCode).toBe('03');
      expect(nvOrder.items[0]!.optionName).toBe('U자형 화이트');
      expect(cpOrder.status).toBe('AWAITING_EMONEY');
      expect(nvOrder.status).toBe('AWAITING_EMONEY');
      expect(cpAckSpy).not.toHaveBeenCalled();
      expect(nvConfirmSpy).not.toHaveBeenCalled();

      // Re-polling must be 100% idempotent (0 duplicates)
      const pollDup = await request(runtime.app)
        .post('/api/admin/orders/poll-channels')
        .set('x-admin-key', 'lifecycle-test-key')
        .send({ hoursBack: 24, autoDispatch: true })
        .expect(200);
      expect(pollDup.body.coupang.ingestedCount).toBe(0);
      expect(pollDup.body.coupang.skippedCount).toBe(1);
      expect(pollDup.body.naver.ingestedCount).toBe(0);
      expect(pollDup.body.naver.skippedCount).toBe(1);

      // Stage 3 & Stage 4: Top up e-money -> /api/admin/emoney/topup IMMEDIATELY auto-resumes supplier dispatch AND acknowledges BOTH marketplaces!
      const topupRes = await request(runtime.app)
        .post('/api/admin/emoney/topup')
        .set('x-admin-key', 'lifecycle-test-key')
        .send({ amountKrw: 500000 })
        .expect(200);

      expect(topupRes.body.fulfillment.dispatchedRetried).toBe(2);
      expect(cpAckSpy).toHaveBeenCalledTimes(1);
      expect(cpAckSpy).toHaveBeenCalledWith(expect.anything(), ['98765001']);
      expect(nvConfirmSpy).toHaveBeenCalledTimes(1);
      expect(nvConfirmSpy).toHaveBeenCalledWith(expect.anything(), ['2026112999001122']);

      const cpDispatched = runtime.db.getOrderById(cpOrder.id)!;
      const nvDispatched = runtime.db.getOrderById(nvOrder.id)!;
      expect(cpDispatched.status).toBe('SUPPLIER_ORDERED');
      expect(nvDispatched.status).toBe('SUPPLIER_ORDERED');
      expect(cpDispatched.supplierOrderNo).toMatch(/^DG-/);
      expect(nvDispatched.supplierOrderNo).toMatch(/^DG-/);
      expect(cpDispatched.marketplaceAcknowledgedAt).toBeTruthy();
      expect(nvDispatched.marketplaceAcknowledgedAt).toBeTruthy();

      // Verify exact option inventory decremented & e-money deducted (7250+3000 = 10250, 7250*2+3000 = 17500 -> total 27750)
      const updatedCfg = runtime.db.getIntegrationConfig();
      expect(updatedCfg.emoneyBalanceKrw).toBe(505000 - 10250 - 17500);
      const updatedProd = runtime.db.getProductById(product.id)!;
      expect(updatedProd.options.find((o) => o.optionCode === '02')!.stockQty).toBe(14096);
      expect(updatedProd.options.find((o) => o.optionCode === '03')!.stockQty).toBe(11754);

      // Stage 5: Supplier ships -> tracking collected -> pushed back to Coupang (1st attempt fails transiently) & Naver (succeeds)
      const sync2 = await runtime.autopilot.runTrackingAndFulfillmentSync(false);
      expect(sync2.shippedCount).toBe(2);
      expect(cpPushSpy).toHaveBeenCalledTimes(1);
      expect(nvPushSpy).toHaveBeenCalledTimes(1);

      const cpShipped = runtime.db.getOrderById(cpOrder.id)!;
      const nvShipped = runtime.db.getOrderById(nvOrder.id)!;
      expect(cpShipped.status).toBe('SHIPPED');
      expect(cpShipped.trackingNumber).toBeTruthy();
      expect(cpShipped.marketplaceTrackingPushedAt).toBeNull(); // waiting retry due to transient 503
      expect(nvShipped.status).toBe('SHIPPED');
      expect(nvShipped.marketplaceTrackingPushedAt).toBeTruthy();

      // Stage 6: Next cycle retries Coupang tracking push (succeeds!) + transitions BOTH to DELIVERED -> PURCHASE_CONFIRMED -> settles ledger!
      const sync3 = await runtime.autopilot.runTrackingAndFulfillmentSync(true);
      expect(cpPushSpy).toHaveBeenCalledTimes(2);
      expect(nvPushSpy).toHaveBeenCalledTimes(1); // never duplicated!
      expect(sync3.deliveredCount).toBe(2);
      expect(sync3.confirmedCount).toBe(2);

      const cpConfirmed = runtime.db.getOrderById(cpOrder.id)!;
      const nvConfirmed = runtime.db.getOrderById(nvOrder.id)!;
      expect(cpConfirmed.status).toBe('PURCHASE_CONFIRMED');
      expect(cpConfirmed.marketplaceTrackingPushedAt).toBeTruthy();
      expect(nvConfirmed.status).toBe('PURCHASE_CONFIRMED');
      expect(cpConfirmed.confirmedAt).toBeTruthy();
      expect(nvConfirmed.confirmedAt).toBeTruthy();

      // Verify ledger settled (2 SALE entries + 1 EMONEY_TOPUP) & VAT CSV export
      const ledger = runtime.db.listLedgerEntries(50);
      expect(ledger.filter((l) => l.entryType === 'SALE' && l.settled)).toHaveLength(2);
      expect(ledger.filter((l) => l.entryType === 'EMONEY_TOPUP' && l.settled)).toHaveLength(1);
      const csvRes = await request(runtime.app)
        .get('/api/admin/ledger/export.csv')
        .set('x-admin-key', 'lifecycle-test-key')
        .expect(200);
      expect(csvRes.text).toContain(cpConfirmed.orderNumber);
      expect(csvRes.text).toContain(nvConfirmed.orderNumber);
      expect(csvRes.text).toContain('확정');

      // Stage 8: Post-delivery claims (Customer fault CHANGE_OF_MIND vs Supplier fault DEFECTIVE)
      const custClaimRes = await request(runtime.app)
        .post('/api/store/claims')
        .send({
          orderNumber: cpConfirmed.orderNumber,
          customerPhone: cpConfirmed.customerPhone,
          type: 'RETURN',
          reason: 'CHANGE_OF_MIND',
          customerDetail: '색상 단순 변심 반품',
        })
        .expect(201);
      expect(custClaimRes.body.claim.fault).toBe('CUSTOMER');
      expect(custClaimRes.body.claim.deductedShippingFeeKrw).toBe(6000);
      expect(custClaimRes.body.claim.refundAmountKrw).toBe(cpConfirmed.totalPaidKrw - 6000);

      const supClaimRes = await request(runtime.app)
        .post('/api/store/claims')
        .send({
          orderNumber: nvConfirmed.orderNumber,
          customerPhone: nvConfirmed.customerPhone,
          type: 'RETURN',
          reason: 'DEFECTIVE',
          customerDetail: '제품 접착판 불량',
        })
        .expect(201);
      expect(supClaimRes.body.claim.fault).toBe('SUPPLIER');
      expect(supClaimRes.body.claim.deductedShippingFeeKrw).toBe(0);
      expect(supClaimRes.body.claim.refundAmountKrw).toBe(nvConfirmed.totalPaidKrw);
      expect(supClaimRes.body.claim.supplierClaimRef).toMatch(/^DG-CLM-/);

      // Stage 9: AI CS auto-response (shipping tracking inquiry vs legal escalation)
      const csShip = await request(runtime.app)
        .post('/api/store/cs')
        .send({
          orderNumber: cpConfirmed.orderNumber,
          productId: product.id,
          customerName: '김민수',
          customerEmail: 'buyer1@example.com',
          subject: '송장번호 확인 부탁드립니다',
          message: '언제 배송 도착하나요?',
        })
        .expect(201);
      expect(csShip.body.ticket.status).toBe('AUTO_ANSWERED');
      expect(csShip.body.ticket.autoReply).toContain(cpConfirmed.trackingNumber!);

      const csEsc = await request(runtime.app)
        .post('/api/store/cs')
        .send({
          orderNumber: nvConfirmed.orderNumber,
          productId: product.id,
          customerName: '이서연',
          customerEmail: 'buyer2@example.com',
          subject: '소비자원 신고 예정입니다',
          message: '즉시 책임자 연락 바랍니다',
        })
        .expect(201);
      expect(csEsc.body.ticket.status).toBe('ESCALATED');

      // Stage 7: Phantom stockout on NO. 035 -> 0 KRW customer penalty + 100% immediate refund + 7-channel OUT_OF_STOCK kill-switch
      await request(runtime.app)
        .post('/api/admin/simulator/shock')
        .set('x-admin-key', 'lifecycle-test-key')
        .send({ supplierItemNo: '52012278', action: 'PHANTOM_STOCKOUT' })
        .expect(200);

      const phantomOrderRes = await request(runtime.app)
        .post('/api/store/orders')
        .send({
          salesChannel: 'OWN_MALL',
          customerName: '박지훈',
          customerPhone: '010-4444-5555',
          customerEmail: 'buyer3@example.com',
          postalCode: '06236',
          address: '서울특별시 강남구 역삼동 123',
          addressDetail: '201호',
          deliveryMemo: '문 앞',
          items: [{ productId: product.id, optionCode: '00', quantity: 1 }],
        })
        .expect(201);

      expect(phantomOrderRes.body.order.status).toBe('REFUNDED');
      expect(phantomOrderRes.body.phantomStockoutClaim.reason).toBe('SUPPLIER_STOCKOUT_ERROR');
      expect(phantomOrderRes.body.phantomStockoutClaim.deductedShippingFeeKrw).toBe(0);
      expect(phantomOrderRes.body.phantomStockoutClaim.refundAmountKrw).toBe(
        phantomOrderRes.body.order.totalPaidKrw,
      );

      const blockedProd = runtime.db.getProductById(product.id)!;
      expect(blockedProd.status).toBe('OUT_OF_STOCK');
      expect(blockedProd.channelPlans.every((cp) => cp.status === 'OUT_OF_STOCK')).toBe(true);
    } finally {
      runtime.autopilot.stopScheduler();
    }
  });

  it('safely preserves marketplace order in PAID retryable state when LIVE Domeggook Private API returns 403 FORBIDDEN without crashing sync loop', async () => {
    const runtime = createApp({
      dbPath: ':memory:',
      adminApiKey: 'live-403-key',
      enableRateLimit: false,
    });

    try {
      const product = seedRealProductNo035(runtime);
      const cfg = runtime.db.getIntegrationConfig();
      cfg.emoneyBalanceKrw = 300000;
      runtime.db.saveIntegrationConfig(cfg);

      const internal = runtime.autopilot as unknown as {
        domeggook: { placeConsignmentOrder: (...args: unknown[]) => Promise<unknown> };
        channels: {
          pollCoupangOrders: (...args: unknown[]) => Promise<unknown>;
          pollNaverOrders: (...args: unknown[]) => Promise<unknown>;
        };
      };

      vi.spyOn(internal.domeggook, 'placeConsignmentOrder').mockRejectedValue(
        new Error('도매꾹 Private API 세션 발급 실패 (403: FORBIDDEN)'),
      );
      vi.spyOn(internal.channels, 'pollCoupangOrders').mockResolvedValue({
        ok: true,
        status: 200,
        message: 'ACCEPT 1건',
        orders: [
          {
            shipmentBoxId: '99110022',
            orderId: '240099110022',
            orderedAt: '2026-11-29T03:10:00Z',
            status: 'ACCEPT',
            receiverName: '최유진',
            receiverPhone: '0502-7777-8888',
            postalCode: '06236',
            address: '서울특별시 서초구 서초대로 1',
            addressDetail: '501호',
            deliveryMemo: '문 앞',
            shippingPriceKrw: 3000,
            remotePriceKrw: 0,
            items: [
              {
                vendorItemId: '8877665501',
                sellerProductId: '16483404212',
                sellerProductName: product.title,
                vendorItemName: `${product.title}, 일자형 화이트`,
                externalVendorSkuCode: 'NO.035-01',
                shippingCount: 1,
                salesPriceKrw: 16900,
                orderPriceKrw: 16900,
              },
            ],
          },
        ],
      });
      vi.spyOn(internal.channels, 'pollNaverOrders').mockResolvedValue({
        ok: true,
        status: 200,
        message: 'PAYED 0건',
        orders: [],
      });

      const pollRes = await runtime.autopilot.pollAndIngestMarketplaceOrders({
        hoursBack: 24,
        autoDispatch: true,
      });
      expect(pollRes.coupang.ingestedCount).toBe(1);
      expect(pollRes.coupang.dispatchedCount).toBe(0);
      expect(pollRes.coupang.acknowledgedCount).toBe(0);

      const saved = runtime.db.listOrders()[0]!;
      expect(saved.status).toBe('PAID');
      expect(saved.items[0]!.optionCode).toBe('01');
      expect(saved.notes).toContain('403: FORBIDDEN');

      // Retry tick must NOT crash when supplier Private API is still 403
      const retrySync = await runtime.autopilot.runTrackingAndFulfillmentSync(false);
      expect(retrySync.dispatchedRetried).toBe(0);
      expect(runtime.db.getOrderById(saved.id)!.status).toBe('PAID');
    } finally {
      runtime.autopilot.stopScheduler();
    }
  });
});
