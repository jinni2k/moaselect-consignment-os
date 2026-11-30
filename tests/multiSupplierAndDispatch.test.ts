import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  buildChannelListingPlans,
  buildSupplierCsvTemplate,
  parseSupplierCatalogCsv,
  parseZentradeXmlItems,
  preserveRealExternalChannelIds,
  type OrderRecord,
} from '../shared/src/index.js';
import { buildDomeggookSetOrderParams } from '../server/src/adapters/domeggookAdapter.js';
import {
  OWNERCLAN_ALL_ITEMS_QUERY,
  OWNERCLAN_HEALTH_QUERY,
  OWNERCLAN_ITEMS_BY_KEYS_QUERY,
  OWNERCLAN_ITEM_DETAIL_QUERY,
  buildOwnerclanCreateOrderVariables,
  mapOwnerclanNodeToSupplierItem,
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
      '홍길동 테스트|buyer@example.com|06134|서울특별시 강남구 테헤란로 123|101호|010-1234-5678|010-1234-5678|문 앞 보관',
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
      // 1. Unconfigured OWNERCLAN direct API sourcing returns explicit error instead of silently sourcing Domeggook
      const ocErr = await request(runtime.app)
        .post('/api/admin/sourcing/run')
        .set('x-admin-key', 'multi-key')
        .send({ supplierSource: 'OWNERCLAN', keyword: '거치대' });
      expect(ocErr.status).toBeGreaterThanOrEqual(400);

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
});
