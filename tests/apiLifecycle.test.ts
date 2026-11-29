import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCoupangHmacHeader } from '../server/src/adapters/channelAdapters.js';
import { createApp, type AppRuntime } from '../server/src/app.js';

describe('Full Autonomous Consignment Platform E2E API Lifecycle', () => {
  let runtime: AppRuntime;
  const ADMIN_KEY = 'test-admin-secret-key';

  beforeEach(async () => {
    runtime = createApp({
      dbPath: ':memory:',
      adminApiKey: ADMIN_KEY,
      enableRateLimit: false,
    });
    await runtime.autopilot.bootstrapIfEmpty();
  });

  afterEach(() => {
    runtime.autopilot.stopScheduler();
    runtime.db.close();
  });

  it('P1: auto-sources multi-supplier catalog, publishes high-margin items and rejects all legal/MOQ/tax/margin traps', async () => {
    const storeRes = await request(runtime.app).get('/api/store/products').expect(200);
    expect(storeRes.body.products.length).toBeGreaterThanOrEqual(9);
    expect(storeRes.body.products[0].catalogCode).toMatch(/^NO\. \d{3}$/);

    const auditsRes = await request(runtime.app)
      .get('/api/admin/sourcing/audits')
      .set('x-admin-key', ADMIN_KEY)
      .expect(200);

    const verdicts = auditsRes.body.audits.map((a: { verdict: string }) => a.verdict);
    expect(verdicts).toContain('PUBLISHED');
    expect(verdicts).toContain('REJECTED');
    expect(auditsRes.body.suppliers.length).toBe(5);

    const manualsRes = await request(runtime.app)
      .get('/api/admin/manuals')
      .set('x-admin-key', ADMIN_KEY)
      .expect(200);
    expect(manualsRes.body.exceptions.length).toBe(14);
  });

  it('P2: real-time inventory kill-switch pauses all 7 channels on stockout and restores on restock; margin circuit breaker pauses on cost spike', async () => {
    const products = runtime.db.listProducts({ status: 'PUBLISHED' });
    const target = products[0]!;

    // 1. Out of stock shock -> instant kill-switch across all 7 channels
    await request(runtime.app)
      .post('/api/admin/simulator/shock')
      .set('x-admin-key', ADMIN_KEY)
      .send({ supplierItemNo: target.supplierItemNo, action: 'OUT_OF_STOCK' })
      .expect(200);

    const afterOos = runtime.db.getProductById(target.id)!;
    expect(afterOos.status).toBe('OUT_OF_STOCK');
    expect(afterOos.channelPlans.every((cp) => cp.status === 'OUT_OF_STOCK')).toBe(true);

    // 2. Restock shock -> auto recovery to PUBLISHED
    await request(runtime.app)
      .post('/api/admin/simulator/shock')
      .set('x-admin-key', ADMIN_KEY)
      .send({ supplierItemNo: target.supplierItemNo, action: 'RESTOCK', value: 150 })
      .expect(200);

    const afterRestock = runtime.db.getProductById(target.id)!;
    expect(afterRestock.status).toBe('PUBLISHED');

    // 3. Extreme supply price hike (2.2x) -> margin breach circuit breaker!
    await request(runtime.app)
      .post('/api/admin/simulator/shock')
      .set('x-admin-key', ADMIN_KEY)
      .send({ supplierItemNo: target.supplierItemNo, action: 'PRICE_HIKE', value: 2.2 })
      .expect(200);

    const afterHike = runtime.db.getProductById(target.id)!;
    expect(afterHike.status).toBe('PAUSED_MARGIN_BREACH');
  });

  it('P3->P4->P5->P7->P8->P9: executes full order -> dispatch -> tracking -> confirm -> free return on supplier stockout error -> CS auto-reply -> VAT CSV', async () => {
    const products = runtime.db.listProducts({ status: 'PUBLISHED' });
    const target = products[0]!;
    const firstOpt = target.options[0]!;

    // Place customer order (Jeju remote area postal code 63122 -> remote surcharge applied)
    const orderRes = await request(runtime.app)
      .post('/api/store/orders')
      .send({
        idempotencyKey: 'e2e-order-jeju-001',
        salesChannel: 'OWN_MALL',
        customerName: '홍길동',
        customerPhone: '010-5555-1234',
        customerEmail: 'hong@example.com',
        postalCode: '63122',
        address: '제주특별자치도 제주시 중앙로 1',
        addressDetail: '201호',
        deliveryMemo: '경비실',
        items: [{ productId: target.id, optionCode: firstOpt.optionCode, quantity: 1 }],
      })
      .expect(201);

    const order = orderRes.body.order;
    expect(order.isRemoteArea).toBe(true);
    expect(order.remoteAreaSurchargeKrw).toBe(3500);
    expect(order.status).toBe('SUPPLIER_ORDERED');
    expect(order.supplierOrderNo).toMatch(/^DG-/);

    // P4 tick 1 -> SHIPPED with tracking number
    await request(runtime.app)
      .post('/api/admin/autopilot/tick')
      .set('x-admin-key', ADMIN_KEY)
      .send({})
      .expect(200);

    const shipped = runtime.db.getOrderByNumber(order.orderNumber)!;
    expect(shipped.status).toBe('SHIPPED');
    expect(shipped.trackingNumber).toBeTruthy();

    // P8 CS inquiry -> auto-replied immediately with exact tracking number!
    const csRes = await request(runtime.app)
      .post('/api/store/cs')
      .send({
        orderNumber: order.orderNumber,
        customerName: '홍길동',
        customerEmail: 'hong@example.com',
        subject: '송장번호 문의',
        message: '언제 배송되나요?',
      })
      .expect(201);

    expect(csRes.body.ticket.status).toBe('AUTO_ANSWERED');
    expect(csRes.body.ticket.autoReply).toContain(shipped.trackingNumber);

    // P4 tick 2 + P5 force confirm -> DELIVERED -> PURCHASE_CONFIRMED
    await request(runtime.app)
      .post('/api/admin/autopilot/tick')
      .set('x-admin-key', ADMIN_KEY)
      .send({ forceConfirmDelivered: true })
      .expect(200);

    const confirmed = runtime.db.getOrderByNumber(order.orderNumber)!;
    expect(confirmed.status).toBe('PURCHASE_CONFIRMED');

    // P7 Supplier stockout / wrong dispatch claim -> MUST enforce 0 KRW free return + 100% full refund!
    const claimRes = await request(runtime.app)
      .post('/api/store/claims')
      .send({
        orderNumber: order.orderNumber,
        customerPhone: '010-5555-1234',
        type: 'RETURN',
        reason: 'SUPPLIER_STOCKOUT_ERROR',
        customerDetail: '업체 재고 오류로 다른 상품이 부분 누락 배송되었습니다.',
      })
      .expect(201);

    expect(claimRes.body.claim.fault).toBe('SUPPLIER');
    expect(claimRes.body.claim.deductedShippingFeeKrw).toBe(0);
    expect(claimRes.body.claim.refundAmountKrw).toBe(order.totalPaidKrw);
    expect(claimRes.body.claim.supplierClaimRef).toMatch(/^DG-CLM-/);

    // P9 VAT CSV export
    const csvRes = await request(runtime.app)
      .get('/api/admin/ledger/export.csv')
      .set('x-admin-key', ADMIN_KEY)
      .expect(200);
    expect(csvRes.text).toContain(order.orderNumber);
    expect(csvRes.text).toContain('실질순이익(원)');
  });

  it('P12: supplier phantom stockout (online in-stock, warehouse out-of-stock) triggers instant 0 KRW free refund + 7-channel kill-switch', async () => {
    const products = runtime.db.listProducts({ status: 'PUBLISHED' });
    const target = products[1]!;
    const opt = target.options[0]!;

    // Arm phantom stockout (supplier warehouse didn't sync online stock!)
    await request(runtime.app)
      .post('/api/admin/simulator/shock')
      .set('x-admin-key', ADMIN_KEY)
      .send({ supplierItemNo: target.supplierItemNo, action: 'PHANTOM_STOCKOUT' })
      .expect(200);

    const orderRes = await request(runtime.app)
      .post('/api/store/orders')
      .send({
        idempotencyKey: 'e2e-phantom-stockout-001',
        customerName: '이영희',
        customerPhone: '010-9999-8888',
        customerEmail: 'younghee@example.com',
        postalCode: '06236',
        address: '서울특별시 강남구 테헤란로 200',
        addressDetail: '5층',
        items: [{ productId: target.id, optionCode: opt.optionCode, quantity: 1 }],
      })
      .expect(201);

    expect(orderRes.body.order.status).toBe('REFUNDED');
    expect(orderRes.body.phantomStockoutClaim).toBeTruthy();
    expect(orderRes.body.phantomStockoutClaim.reason).toBe('SUPPLIER_STOCKOUT_ERROR');
    expect(orderRes.body.phantomStockoutClaim.deductedShippingFeeKrw).toBe(0);
    expect(orderRes.body.phantomStockoutClaim.refundAmountKrw).toBe(orderRes.body.order.totalPaidKrw);

    // Verify product immediately paused across all 7 channels!
    const killed = runtime.db.getProductById(target.id)!;
    expect(killed.status).toBe('OUT_OF_STOCK');
    expect(killed.channelPlans.every((cp) => cp.status === 'OUT_OF_STOCK')).toBe(true);
  });

  it('P11 + Security + Schema Drift: enforces admin auth, builds Coupang HMAC headers, syncs channel payloads, and recovers from API schema drift', async () => {
    // Full private OS gate: all /api/admin/* data & mutation routes reject unauthenticated calls
    await request(runtime.app).get('/api/admin/dashboard').expect(401);
    await request(runtime.app).get('/api/admin/orders').expect(401);
    await request(runtime.app).get('/api/admin/integrations').expect(401);
    await request(runtime.app).post('/api/admin/channels/sync').send({}).expect(401);
    const authStatusRes = await request(runtime.app).get('/api/admin/auth/status').expect(200);
    expect(authStatusRes.body.auth.authenticated).toBe(false);

    // Coupang HMAC-SHA256 CEA signature format check
    const auth = buildCoupangHmacHeader({
      method: 'POST',
      path: '/v2/providers/seller_api/apis/v1/marketplace/products',
      query: '',
      accessKey: 'acc_test',
      secretKey: 'sec_test',
      now: new Date('2026-11-28T00:00:00Z'),
    });
    expect(auth).toMatch(/^CEA algorithm=HmacSHA256, access-key=acc_test, signed-date=261128T000000Z, signature=[a-f0-9]{64}$/);

    // Channel sync
    const syncRes = await request(runtime.app)
      .post('/api/admin/channels/sync')
      .set('x-admin-key', ADMIN_KEY)
      .send({})
      .expect(200);
    expect(syncRes.body.syncedCount).toBeGreaterThan(0);

    // Schema drift automatic fallback recovery test
    const driftRes = await request(runtime.app)
      .post('/api/admin/adaptation/drift-test/DOMEGGOOK')
      .set('x-admin-key', ADMIN_KEY)
      .send({
        samplePayload: {
          title: '구조 변경 후 상품명',
          price: { supply: 12000 },
          stockQty: 95,
          shippingFee: 2500,
        },
      })
      .expect(200);
    expect(driftRes.body.result.recovered).toBe(true);
    expect(driftRes.body.result.usedFallback).toBe(true);
    expect(driftRes.body.result.extracted.supplyPrice).toBe(12000);
  });

  it('enforces CORS_ORIGINS allowlist when configured for split Cloudflare Pages / Firebase Hosting deployment', async () => {
    const prevCors = process.env.CORS_ORIGINS;
    process.env.CORS_ORIGINS = 'https://moaselect.pages.dev,https://moaselect.web.app';
    const restricted = createApp({
      dbPath: ':memory:',
      adminApiKey: ADMIN_KEY,
      enableRateLimit: false,
    });
    try {
      const allowedRes = await request(restricted.app)
        .get('/api/health')
        .set('Origin', 'https://moaselect.pages.dev')
        .expect(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('https://moaselect.pages.dev');

      const blockedRes = await request(restricted.app)
        .get('/api/health')
        .set('Origin', 'https://evil-site.example')
        .expect(200);
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      restricted.db.close();
      if (prevCors === undefined) delete process.env.CORS_ORIGINS;
      else process.env.CORS_ORIGINS = prevCors;
    }
  });
});
