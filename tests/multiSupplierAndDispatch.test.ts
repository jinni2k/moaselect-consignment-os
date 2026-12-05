import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  buildChannelListingPlans,
  buildSupplierCsvTemplate,
  integrationConfigUpdateSchema,
  parseSupplierCatalogCsv,
  parseZentradeXmlItems,
  preserveRealExternalChannelIds,
  type OrderRecord,
} from '../shared/src/index.js';
import { buildDomeggookSetOrderParams } from '../server/src/adapters/domeggookAdapter.js';
import {
  ONCHANNEL_OPENAPI_ENDPOINTS,
  OWNERCLAN_ALL_ITEMS_QUERY,
  OWNERCLAN_GATEWAY_HEALTH_QUERY,
  OWNERCLAN_HEALTH_QUERY,
  OWNERCLAN_ITEMS_BY_KEYS_QUERY,
  OWNERCLAN_ITEM_DETAIL_QUERY,
  OWNERCLAN_LIGHTWEIGHT_HEALTH_QUERY,
  buildOnchannelOrderPayload,
  buildOwnerclanCreateOrderVariables,
  checkOwnerclanHealth,
  mapOnchannelProductDetailToSupplierItem,
  mapOwnerclanNodeToSupplierItem,
  normalizeOnchannelBearerToken,
  normalizeOnchannelProductCode,
  resetOwnerclanHealthCacheForTest,
} from '../server/src/adapters/extendedPlatformAdapters.js';
import { createApp } from '../server/src/app.js';

function makeSampleOrder(): OrderRecord {
  const now = '2026-11-29T10:00:00.000Z';
  return {
    id: 'ord_test_001',
    orderNumber: 'MS-20261129-0001',
    salesChannel: 'COUPANG_WING',
    idempotencyKey: 'idem_test_001',
    status: 'PAID',
    customerName: '홍길동|테스트',
    customerPhone: '010-1234-5678',
    customerEmail: 'buyer@example.com',
    postalCode: '06134',
    address: '서울특별시 강남구 테헤란로 123',
    addressDetail: '101호',
    deliveryMemo: '문 앞 | 보관',
    isRemoteArea: false,
    itemsSubtotalKrw: 24900,
    customerShippingFeeKrw: 3000,
    remoteAreaSurchargeKrw: 0,
    totalPaidKrw: 27900,
    supplySubtotalKrw: 7750,
    supplierShippingFeeKrw: 2500,
    estimatedPgFeeKrw: 0,
    estimatedChannelFeeKrw: 3000,
    estimatedVatPayableKrw: 1400,
    estimatedNetProfitKrw: 8500,
    estimatedNetMarginRate: 0.3,
    supplierOrderNo: null,
    externalChannelOrderNo: 'CP-99887766',
    courierName: null,
    trackingNumber: null,
    slaDispatchDeadlineAt: now,
    dispatchedAt: null,
    shippedAt: null,
    deliveredAt: null,
    confirmedAt: null,
    delayAlertSent: false,
    notes: '',
    items: [
      {
        id: 'oit_1',
        orderId: 'ord_test_001',
        productId: 'prd_1',
        supplierItemNo: '52012278',
        productTitle: '무타공 욕실 선반',
        optionCode: '01',
        optionName: '일자형 화이트',
        quantity: 2,
        unitSellingPriceKrw: 24900,
        unitSupplyPriceKrw: 7750,
        lineRevenueKrw: 49800,
        lineSupplyCostKrw: 15500,
        thumbnailUrl: 'https://example.com/1.jpg',
      },
      {
        id: 'oit_2',
        orderId: 'ord_test_001',
        productId: 'prd_2',
        supplierItemNo: '39012841',
        productTitle: '노트북 거치대',
        optionCode: 'DM-39012841-STD',
        optionName: '기본 구성',
        quantity: 1,
        unitSellingPriceKrw: 22900,
        unitSupplyPriceKrw: 8900,
        lineRevenueKrw: 22900,
        lineSupplyCostKrw: 8900,
        thumbnailUrl: 'https://example.com/2.jpg',
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

describe('Multi-Supplier Sourcing & Official Domeggook setOrder v4.3 Verification', () => {
  it('builds official pipe-delimited Domeggook setOrder v4.3 payload', () => {
    const order = makeSampleOrder();
    const params = buildDomeggookSetOrderParams(
      { apiKey: 'aid_test', userId: 'jinni2k', market: 'supply' },
      'session_abc',
      order,
    );

    expect(params.get('ver')).toBe('4.3');
    expect(params.get('mode')).toBe('setOrder');
    expect(params.get('market')).toBe('supply');
    expect(params.get('receipt')).toBe('1');
    expect(params.get('sId')).toBe('session_abc');
    expect(params.get('ie')).toBe('utf-8');
    expect(params.get('oe')).toBe('utf-8');

    const deliinfo = params.get('deliinfo') ?? '';
    expect(deliinfo).toBe(
      '홍길동 테스트|buyer@example.com|06134|서울특별시 강남구 테헤란로 123|101호|010-1234-5678|010-1234-5678|홍길동 테스트',
    );
    expect(params.get('item[52012278]')).toBe('supply||P||01|2||||문 앞 보관');
    expect(params.get('item[39012841]')).toBe('supply||N||00|1||||문 앞 보관');
  });

  it('maps Ownerclan GraphQL product nodes and createOrder mutation variables cleanly', () => {
    // Verify live-introspected Ownerclan Production Seller GraphQL schema compliance
    expect(OWNERCLAN_HEALTH_QUERY).toContain('allOrders(first: 1)');
    expect(OWNERCLAN_HEALTH_QUERY).toContain('status: available');
    expect(OWNERCLAN_HEALTH_QUERY).toContain('dateFrom: $dateFrom');
    expect(OWNERCLAN_ALL_ITEMS_QUERY).toContain('openmarketSellable: true');
    expect(OWNERCLAN_ALL_ITEMS_QUERY).toContain('dateFrom: $dateFrom');
    expect(OWNERCLAN_ALL_ITEMS_QUERY).toContain('images(size: large)');
    expect(OWNERCLAN_ALL_ITEMS_QUERY).not.toContain('search: $search');
    expect(OWNERCLAN_ITEMS_BY_KEYS_QUERY).toContain('query ($keys: [ID!]!)');
    expect(OWNERCLAN_ITEM_DETAIL_QUERY).toContain('query ($key: ID!)');

    // Adult-only or non-openmarket-sellable items must be filtered out automatically
    expect(
      mapOwnerclanNodeToSupplierItem({
        key: 'W999999',
        name: '성인 전용 상품',
        price: 12000,
        adultOnly: true,
      }),
    ).toBeNull();
    expect(
      mapOwnerclanNodeToSupplierItem({
        key: 'W999998',
        name: '오픈마켓 판매불가 상품',
        price: 12000,
        openmarketSellable: false,
      }),
    ).toBeNull();

    const mapped = mapOwnerclanNodeToSupplierItem({
      key: 'W123456',
      name: '알루미늄 접이식 노트북 거치대',
      price: 9500,
      fixedPrice: 32900,
      status: 'available',
      origin: '해외|아시아|중국',
      taxFree: false,
      adultOnly: false,
      openmarketSellable: true,
      guaranteedShippingPeriod: 1,
      shippingFee: 2500,
      shippingType: 'inAdvance',
      images: ['http://cdn.ownerclan.com/main.jpg', 'https://cdn.ownerclan.com/sub1.jpg'],
      options: [
        { optionAttributes: [{ name: '색상', value: '실버' }], price: 9500, quantity: 80 },
        { optionAttributes: [{ name: '색상', value: '그레이' }], price: 10500, quantity: 60 },
      ],
    });

    expect(mapped).not.toBeNull();
    expect(mapped!.supplierSource).toBe('OWNERCLAN');
    expect(mapped!.supplierItemNo).toBe('OC-W123456');
    expect(mapped!.originCountry).toBe('중국');
    expect(mapped!.thumbnailUrl).toBe('https://cdn.ownerclan.com/main.jpg');
    expect(mapped!.marketReferencePriceKrw).toBe(32900);
    expect(mapped!.avgDispatchDays).toBe(1);
    expect(mapped!.stockQty).toBe(140);
    expect(mapped!.kcCertRequired).toBe(false);
    expect(mapped!.options).toHaveLength(2);
    expect(mapped!.options[1]?.priceDeltaKrw).toBe(1000);

    // Electric appliances / toys should be flagged for KC verification, while stovetop stainless kettles should not
    const electricMapped = mapOwnerclanNodeToSupplierItem({
      key: 'W999111',
      name: '무선 스텐 전기주전자 커피포트 1.8L',
      price: 25000,
      status: 'available',
      openmarketSellable: true,
      options: [{ optionAttributes: [], price: 25000, quantity: 50 }],
    });
    expect(electricMapped?.kcCertRequired).toBe(true);
    expect(electricMapped?.options[0]?.optionName).toBe('기본 구성');

    // Live Ownerclan standard domestic SLA (guaranteedShippingPeriod=3) maps to ~1.8d avg dispatch & "국내|인천|남동구" -> "대한민국"
    const domesticStandardMapped = mapOwnerclanNodeToSupplierItem({
      key: 'WFT6SBC',
      name: '스텐 IH 인덕션 물주전자 4L',
      price: 26610,
      status: 'available',
      origin: '국내|인천|남동구',
      openmarketSellable: true,
      guaranteedShippingPeriod: 3,
      options: [{ optionAttributes: [], price: 26610, quantity: 9999 }],
    });
    expect(domesticStandardMapped?.originCountry).toBe('대한민국');
    expect(domesticStandardMapped?.avgDispatchDays).toBe(1.8);
    expect(domesticStandardMapped?.kcCertRequired).toBe(false);

    // Children's products must NEVER be exempted by electronics-accessory words like "매트"
    const childMatMapped = mapOwnerclanNodeToSupplierItem({
      key: 'WFT6SRJ',
      name: '캐릭터매트 캐릭터돗자리 어린이돗자리 유아돗자리 파크론 포켓매트 x 90cm',
      price: 18800,
      status: 'available',
      openmarketSellable: true,
      guaranteedShippingPeriod: 3,
      options: [{ optionAttributes: [], price: 18800, quantity: 9999 }],
    });
    expect(childMatMapped?.kcCertRequired).toBe(true);

    // 4+ day guaranteedShippingPeriod indicates delayed/overseas lead time (>2d policy gate)
    const slowLeadMapped = mapOwnerclanNodeToSupplierItem({
      key: 'W999222',
      name: '해외 예약배송 상품',
      price: 18000,
      status: 'available',
      openmarketSellable: true,
      guaranteedShippingPeriod: 4,
      options: [{ optionAttributes: [], price: 18000, quantity: 100 }],
    });
    expect(slowLeadMapped?.avgDispatchDays).toBe(3.4);

    const vars = buildOwnerclanCreateOrderVariables({
      ...makeSampleOrder(),
      items: [
        {
          ...makeSampleOrder().items[0]!,
          supplierItemNo: 'OC-W123456',
          optionName: '그레이',
          quantity: 1,
        },
      ],
    });
    const input = vars.input as {
      sender: { name: string; phoneNumber: string };
      products: Array<{ itemKey: string; optionAttributes: string[] }>;
    };
    expect(input.sender.name).toBe('모아셀렉트');
    expect(input.sender.phoneNumber.length).toBeGreaterThan(0);
    expect(input.products[0]?.itemKey).toBe('W123456');
    expect(input.products[0]?.optionAttributes).toEqual(['그레이']);
  });

  it('maps Onchannel Open API v0.1 product details, enforces stock/KC/minor gates, builds order payload, and validates long JWTs', () => {
    // 1. Endpoint paths match official Onchannel OpenAPI 3.0.0 spec (api.onch3.co.kr/openapi)
    expect(ONCHANNEL_OPENAPI_ENDPOINTS.memberPoint).toBe('/openapi/common/member/point');
    expect(ONCHANNEL_OPENAPI_ENDPOINTS.forbiddenWords).toBe('/openapi/common/forbidden/words');
    expect(ONCHANNEL_OPENAPI_ENDPOINTS.sellerProductList).toBe('/openapi/seller/product');
    expect(ONCHANNEL_OPENAPI_ENDPOINTS.sellerProductApply).toBe('/openapi/seller/product/apply');
    expect(ONCHANNEL_OPENAPI_ENDPOINTS.sellerOrderRegist).toBe('/openapi/seller/order/regist');

    // 2. Token & product code normalization
    expect(normalizeOnchannelBearerToken('Bearer eyJ.abc.def ')).toBe('eyJ.abc.def');
    expect(normalizeOnchannelProductCode('ch1894996')).toBe('CH1894996');
    expect(normalizeOnchannelProductCode('ONCH-CH1894996')).toBe('CH1894996');
    expect(normalizeOnchannelProductCode('1894996')).toBe('CH1894996');
    expect(normalizeOnchannelProductCode('https://api.onch3.co.kr/openapi/seller/product/CH1894996')).toBe('CH1894996');

    // 3. Minor-banned items (prd_char1 === 'Y') must be blocked
    expect(
      mapOnchannelProductDetailToSupplierItem({
        prd_code: 'CH999001',
        product_nm: '미성년자 구매불가 상품',
        prd_char1: 'Y',
        prd_state: 1,
        options: [{ num: 1001, option_nm: '기본', option_price: 12000, option_sec: 1, amount: 50 }],
      }),
    ).toBeNull();

    // 4. Active domestic manufacturer product with gosi_info, extends_info, and sold-out option filtering
    const mapped = mapOnchannelProductDetailToSupplierItem({
      id: 1894996,
      prd_code: 'CH1894996',
      supp_sec: 1,
      jejo_code: 'MFR_KR_01',
      product_nm: '스테인리스 밀폐 반찬통 5종 세트',
      prd_char1: 'N',
      prd_state: 1,
      sec_tax: 'N',
      subject: '밀폐용기, 반찬통, 주방수납',
      img_url: 'http://cdn.onch3.co.kr/ch1894996.jpg',
      cate_first: '주방용품',
      cate_second: '보관용기',
      extends_info: {
        send_type: '묶음배송',
        send_price: 3000,
        jeju_send_price: 4000,
        etc_send_price: 5000,
      },
      options: [
        { num: 22266199, option_nm: '5종 세트 실버', option_price: 11200, disc_price: 29900, recom_cus_price: 34900, option_sec: 1, amount: 80 },
        { num: 22266200, option_nm: '5종 세트 화이트', option_price: 12200, disc_price: 31900, recom_cus_price: 35900, option_sec: 3, amount: 45 },
      ],
      gosi_info: {
        제조국: '대한민국',
        인증번호: 'CB064R1234-5678',
      },
    });
    expect(mapped).not.toBeNull();
    expect(mapped!.supplierSource).toBe('ONCHANNEL');
    expect(mapped!.supplierItemNo).toBe('CH1894996');
    expect(mapped!.supplierGrade).toBe('PLATINUM');
    expect(mapped!.originCountry).toBe('대한민국');
    expect(mapped!.kcCertNumber).toBe('CB064R1234-5678');
    expect(mapped!.kcCertRequired).toBe(true);
    expect(mapped!.thumbnailUrl).toBe('https://cdn.onch3.co.kr/ch1894996.jpg');
    expect(mapped!.supplierShippingFeeKrw).toBe(3000);
    expect(mapped!.remoteAreaShippingFeeKrw).toBe(5000);
    expect(mapped!.canMergeShipping).toBe(true);
    expect(mapped!.marketReferencePriceKrw).toBe(35900);
    expect(mapped!.stockQty).toBe(80);
    expect(mapped!.options[0]?.optionCode).toBe('22266199');
    expect(mapped!.options[0]?.active).toBe(true);
    expect(mapped!.options[1]?.stockQty).toBe(0);
    expect(mapped!.options[1]?.active).toBe(false);

    // 5. Temporarily out-of-stock product (prd_state === 4) forces stockQty=0 for kill-switch safety
    const oosMapped = mapOnchannelProductDetailToSupplierItem({
      prd_code: 'CH1894997',
      product_nm: '접이식 캠핑 테이블',
      prd_state: 4,
      options: [{ num: 22266301, option_nm: '블랙', option_price: 15000, option_sec: 1, amount: 120 }],
    });
    expect(oosMapped?.stockQty).toBe(0);
    expect(oosMapped?.options[0]?.stockQty).toBe(0);

    // 6. Children's product keeps kcCertRequired=true even with "매트" in title
    const childMat = mapOnchannelProductDetailToSupplierItem({
      prd_code: 'CH1894998',
      product_nm: '어린이 놀이방 폴더 매트',
      prd_state: 1,
      options: [{ num: 22266401, option_nm: '아이보리', option_price: 22000, option_sec: 1, amount: 30 }],
    });
    expect(childMat?.kcCertRequired).toBe(true);

    // 7. buildOnchannelOrderPayload matches OpenAPI 3.0 POST /openapi/seller/order/regist
    const payload = buildOnchannelOrderPayload({
      ...makeSampleOrder(),
      items: [
        {
          ...makeSampleOrder().items[0]!,
          supplierItemNo: 'CH1894996',
          optionCode: '22266199',
          quantity: 2,
        },
      ],
    });
    expect(payload).toEqual({
      product_code: 'CH1894996',
      recv_name: '홍길동|테스트',
      recv_tell: '010-1234-5678',
      recv_mobile: '010-1234-5678',
      zipcode: '06134',
      address: '서울특별시 강남구 테헤란로 123',
      address_detail: '101호',
      comment: '문 앞 | 보관',
      sale_code: 'MS-20261129-0001',
      site_name: 'COUPANG_WING',
      options: [{ id: 22266199, qty: 2 }],
    });

    // Rejects non-numeric option codes before calling live order API
    expect(() =>
      buildOnchannelOrderPayload({
        ...makeSampleOrder(),
        items: [{ ...makeSampleOrder().items[0]!, supplierItemNo: 'CH1894996', optionCode: 'DEFAULT' }],
      }),
    ).toThrow(/정수형 옵션 ID/);

    // 8. Zod schema accepts long Bearer JWTs (>200 chars, up to 2000 chars)
    const longJwt = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${'a'.repeat(420)}.${'b'.repeat(86)}`;
    const parsedCfg = integrationConfigUpdateSchema.parse({
      onchannelEnabled: true,
      onchannelApiKey: longJwt,
      ownerclanEnabled: true,
      ownerclanApiToken: longJwt,
    });
    expect(parsedCfg.onchannelApiKey).toBe(longJwt);
    expect(parsedCfg.ownerclanApiToken).toBe(longJwt);
  });

  it('parses Onchannel CSV, Dometopia TSV, and Zentrade XML catalogs accurately', () => {
    const onchCsv = buildSupplierCsvTemplate('ONCHANNEL');
    const parsedOnch = parseSupplierCatalogCsv(onchCsv, 'ONCHANNEL');
    expect(parsedOnch.items).toHaveLength(2);
    expect(parsedOnch.items[0]?.supplierSource).toBe('ONCHANNEL');
    expect(parsedOnch.items[0]?.supplierItemNo.startsWith('ON-')).toBe(true);
    expect(parsedOnch.items[0]?.options).toHaveLength(2);
    expect(parsedOnch.items[0]?.options[1]?.priceDeltaKrw).toBe(1000);

    const dometopiaTsv = [
      '상품코드\t상품명\t도매가\t소비자가\t배송비\t재고\t원산지',
      '99812\t스테인리스 틈새 주방 선반 2단\t9200\t27900\t2500\t120\t대한민국',
    ].join('\n');
    const parsedDt = parseSupplierCatalogCsv(dometopiaTsv, 'DOMETOPIA');
    expect(parsedDt.detectedDelimiter).toBe('\t');
    expect(parsedDt.items).toHaveLength(1);
    expect(parsedDt.items[0]?.supplierSource).toBe('DOMETOPIA');
    expect(parsedDt.items[0]?.supplierItemNo).toBe('DT-99812');

    const zentradeXml = `
      <products>
        <product>
          <goodsno>77421</goodsno>
          <goodsnm><![CDATA[접이식 캠핑 폴딩박스 우드상판 세트]]></goodsnm>
          <supply_price>11500</supply_price>
          <consumer_price>32900</consumer_price>
          <delivery_cost>3000</delivery_cost>
          <totstock>90</totstock>
          <origin>중국</origin>
          <option>블랙|카키(+1500)</option>
        </product>
      </products>
    `;
    const parsedZt = parseZentradeXmlItems(zentradeXml);
    expect(parsedZt).toHaveLength(1);
    expect(parsedZt[0]?.supplierSource).toBe('ZENTRADE');
    expect(parsedZt[0]?.supplierItemNo).toBe('ZT-77421');
    expect(parsedZt[0]?.options).toHaveLength(2);
  });

  it('imports CSV/XML products via API, preserves real external IDs on refresh, and rejects unconfigured Ownerclan API sourcing honestly', async () => {
    const runtime = createApp({ dbPath: ':memory:', adminApiKey: 'multi-key', enableRateLimit: false });
    try {
      // 1. Unconfigured OWNERCLAN & ONCHANNEL direct API sourcing return explicit errors instead of silently sourcing Domeggook
      const ocErr = await request(runtime.app)
        .post('/api/admin/sourcing/run')
        .set('x-admin-key', 'multi-key')
        .send({ supplierSource: 'OWNERCLAN', keyword: '거치대' });
      expect(ocErr.status).toBeGreaterThanOrEqual(400);

      const onchErr = await request(runtime.app)
        .post('/api/admin/sourcing/run')
        .set('x-admin-key', 'multi-key')
        .send({ supplierSource: 'ONCHANNEL', keyword: '거치대' });
      expect(onchErr.status).toBeGreaterThanOrEqual(400);

      // 2. Import ONCHANNEL CSV into REVIEW_QUEUE
      const csvRes = await request(runtime.app)
        .post('/api/admin/sourcing/import-csv')
        .set('x-admin-key', 'multi-key')
        .send({
          supplierSource: 'ONCHANNEL',
          csvText: buildSupplierCsvTemplate('ONCHANNEL'),
          initialStatus: 'REVIEW_QUEUE',
        })
        .expect(201);

      expect(csvRes.body.supplierSource).toBe('ONCHANNEL');
      expect(csvRes.body.scannedCount).toBe(2);
      expect(csvRes.body.reviewQueueCount).toBeGreaterThan(0);

      // 3. Verify preserveRealExternalChannelIds keeps real IDs and drops synthetic IDs
      const sampleItem = parseSupplierCatalogCsv(buildSupplierCsvTemplate('ONCHANNEL'), 'ONCHANNEL').items[0]!;
      const freshPlans = buildChannelListingPlans(sampleItem, DEFAULT_MARGIN_POLICY, true, {
        coupangOutboundCode: '24490704',
        coupangReturnCenterCode: '1002577858',
      });
      const prevPlans = freshPlans.map((p) => {
        if (p.channel === 'COUPANG_WING') {
          return { ...p, externalProductId: '16483404212', externalProductUrl: 'https://wing.coupang.com/16483404212' };
        }
        if (p.channel === 'NAVER_SMARTSTORE') {
          return { ...p, externalProductId: 'NVS-FAKE-999', externalProductUrl: 'https://fake.example' };
        }
        return p;
      });
      const merged = preserveRealExternalChannelIds(freshPlans, prevPlans);
      expect(merged.find((p) => p.channel === 'COUPANG_WING')?.externalProductId).toBe('16483404212');
      expect(merged.find((p) => p.channel === 'NAVER_SMARTSTORE')?.externalProductId).toBeNull();
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });

  it('uses lightweight allCategories probe by default, falls back to zero-DB __typename on timeout, and deduplicates concurrent checks', async () => {
    const fakeJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjQ5OTk5OTk5OTl9.sig';
    const originalFetch = globalThis.fetch;

    try {
      // 1) Primary lightweight allCategories query times out -> fallback zero-DB __typename succeeds
      resetOwnerclanHealthCacheForTest();
      const queriesSeen: string[] = [];
      globalThis.fetch = vi.fn(async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { query?: string };
        queriesSeen.push(body.query ?? '');
        if (queriesSeen.length === 1) {
          const timeoutErr = new Error('The operation was aborted due to timeout');
          timeoutErr.name = 'TimeoutError';
          throw timeoutErr;
        }
        return new Response(
          JSON.stringify({ data: { __typename: 'Query' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const fallbackRes = await checkOwnerclanHealth({
        enabled: true,
        userId: 'seller_test',
        token: fakeJwt,
      });
      expect(fallbackRes.ok).toBe(true);
      expect(fallbackRes.state).toBe('LIVE_CONNECTED');
      expect(queriesSeen).toHaveLength(2);
      expect(queriesSeen[0]).toBe(OWNERCLAN_LIGHTWEIGHT_HEALTH_QUERY);
      expect(queriesSeen[1]).toBe(OWNERCLAN_GATEWAY_HEALTH_QUERY);
      expect(OWNERCLAN_LIGHTWEIGHT_HEALTH_QUERY).toContain('allCategories(first: 1)');
      expect(OWNERCLAN_LIGHTWEIGHT_HEALTH_QUERY).not.toContain('allOrders');
      expect(OWNERCLAN_LIGHTWEIGHT_HEALTH_QUERY).not.toContain('allItems');

      // 2) Auth/permission error must NOT fall back and must report PARTIAL_APPROVAL_PENDING
      resetOwnerclanHealthCacheForTest();
      let authCalls = 0;
      globalThis.fetch = vi.fn(async () => {
        authCalls += 1;
        return new Response(
          JSON.stringify({ errors: [{ message: 'Not authorized to access allItems' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const authErrRes = await checkOwnerclanHealth({
        enabled: true,
        userId: 'seller_test',
        token: fakeJwt,
      });
      expect(authErrRes.ok).toBe(false);
      expect(authErrRes.state).toBe('PARTIAL_APPROVAL_PENDING');
      expect(authCalls).toBe(1);

      // 3) Concurrent calls coalesce into a single upstream GraphQL fetch
      resetOwnerclanHealthCacheForTest();
      let concurrentCalls = 0;
      globalThis.fetch = vi.fn(async () => {
        concurrentCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return new Response(
          JSON.stringify({ data: { __typename: 'Query', allCategories: { edges: [] } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const [r1, r2, r3] = await Promise.all([
        checkOwnerclanHealth({ enabled: true, userId: 'seller_test', token: fakeJwt }),
        checkOwnerclanHealth({ enabled: true, userId: 'seller_test', token: fakeJwt }),
        checkOwnerclanHealth({ enabled: true, userId: 'seller_test', token: fakeJwt }),
      ]);
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(r3.ok).toBe(true);
      expect(concurrentCalls).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
      resetOwnerclanHealthCacheForTest();
    }
  });
});
