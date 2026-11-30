import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  evaluateSupplierItem,
  type StoreProduct,
  type SupplierItemRaw,
} from '../shared/src/index.js';
import {
  buildCoupangWingProductPayload,
  buildNaverSmartStorePayload,
  resolveMarketplaceThumbnailUrl,
  sanitizeCoupangSearchTags,
} from '../server/src/adapters/channelAdapters.js';
import { createApp } from '../server/src/app.js';

function makeRawItem(overrides: Partial<SupplierItemRaw> = {}): SupplierItemRaw {
  return {
    supplierItemNo: '51234567',
    market: 'supply',
    title: '스테인리스 진공 보온 텀블러 500ml 손잡이형',
    categoryCode: '01_04_02_00_00',
    categoryName: '주방·생활용품',
    supplyPriceKrw: 8500,
    marketReferencePriceKrw: 24900,
    minOrderQty: 1,
    stockQty: 150,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: false,
    kcCertNumber: null,
    originCountry: '대한민국',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 2500,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 3500,
    returnShippingFeeKrw: 3000,
    supplierId: 'sup_kitchen_01',
    supplierName: '키친위탁공급',
    supplierGrade: 'PLATINUM',
    avgDispatchDays: 1.0,
    supplierReturnRate: 0.015,
    demandScore: 88,
    thumbnailUrl: 'https://cdn1.domeggook.com/upload/item/tumbler_sample.jpg',
    imageUrls: ['https://cdn1.domeggook.com/upload/item/tumbler_sample.jpg'],
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: '이중 진공 스테인리스 304 보온 보냉 텀블러입니다.',
    options: [
      { optionCode: '00', optionName: '매트블랙', priceDeltaKrw: 0, stockQty: 150, active: true },
    ],
    keywords: ['스텐텀블러', '보온텀블러', '캠핑컵'],
    sourceUrl: 'https://domeme.domeggook.com/s/51234567',
    fetchedAt: '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

function makeProduct(raw: SupplierItemRaw, status: StoreProduct['status'] = 'REVIEW_QUEUE'): StoreProduct {
  const ev = evaluateSupplierItem(raw, DEFAULT_MARGIN_POLICY, {
    coupangOutboundCode: '24490704',
    coupangReturnCenterCode: '1002577858',
  });
  return {
    id: 'prd_priv_01',
    catalogCode: 'NO. 035',
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: raw.supplierItemNo,
    market: raw.market,
    sourceUrl: raw.sourceUrl,
    originalTitle: raw.title,
    title: ev.compliance.sanitizedTitle,
    categoryCode: raw.categoryCode,
    categoryName: raw.categoryName,
    status,
    statusReason: '비공개 검토대기',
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
    merchandising: ev.merchandising,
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
}

describe('Private Draft Marketplace Upload & Automated Marketplace Order Loop', () => {
  it('upgrades Domeggook _img_330 thumbnails to _img_760 high-res URLs for Coupang/Naver compliance', () => {
    expect(
      resolveMarketplaceThumbnailUrl(
        'https://cdn1.domeggook.com/upload/item/2021/06/16/abc_img_330?hash=1234',
      ),
    ).toBe('https://cdn1.domeggook.com/upload/item/2021/06/16/abc_img_760?hash=1234');
    expect(
      resolveMarketplaceThumbnailUrl(
        'https://cdn1.domeggook.com/upload/item/2024/11/28/xyz_img_760?hash=5678',
      ),
    ).toBe('https://cdn1.domeggook.com/upload/item/2024/11/28/xyz_img_760?hash=5678');
    expect(
      resolveMarketplaceThumbnailUrl('https://cdn.ownerclan.com/product/sample_330.jpg'),
    ).toBe('https://cdn.ownerclan.com/product/sample_330.jpg');
  });

  it('sanitizes Coupang searchTags by stripping middle-dot/special chars and wholesale terms, and honors usableUnits', () => {
    const tags = sanitizeCoupangSearchTags(
      ['노트북거치대', '디지털·PC주변', '위탁판매', '도매매'],
      '노트북 거치대 테이블 각도조절 스탠드',
    );
    expect(tags).toContain('노트북거치대');
    expect(tags).toContain('디지털');
    expect(tags).toContain('PC주변');
    expect(tags.some((t) => /[·/(),]/.test(t))).toBe(false);
    expect(tags.some((t) => /위탁|도매/.test(t))).toBe(false);

    const product = makeProduct(makeRawItem({ keywords: ['캠핑테이블', '수납·정리', '위탁판매', '도매매'] }), 'PUBLISHED');
    const wingPlan = product.channelPlans.find((c) => c.channel === 'COUPANG_WING')!;
    const cpPayload = buildCoupangWingProductPayload(
      product,
      wingPlan,
      {
        mode: 'LIVE',
        enabled: true,
        vendorId: 'A00185260',
        vendorUserId: 'jinni2k',
        accessKey: 'acc',
        secretKey: 'sec',
        outboundShippingPlaceCode: '24490704',
        returnCenterCode: '1002577858',
      },
      {
        uploadMode: 'LIVE_PUBLIC',
        categoryMeta: {
          displayCategoryCode: 81881,
          attributes: [
            {
              attributeTypeName: '색상',
              required: 'MANDATORY',
              exposed: 'EXPOSED',
              dataType: 'STRING',
              basicUnit: '없음',
              usableUnits: [],
              attributeValues: [],
            },
            {
              attributeTypeName: '단 수',
              required: 'MANDATORY',
              exposed: 'EXPOSED',
              dataType: 'NUMBER',
              basicUnit: '개',
              usableUnits: ['단'],
              attributeValues: [],
            },
          ],
          noticeCategories: [],
          certifications: [{ certificationType: 'NOT_REQUIRED', name: '인증대상아님', required: 'OPTIONAL' }],
        },
      },
    );
    const item0 = (cpPayload.items as Array<Record<string, unknown>>)[0]!;
    expect(item0.attributes).toEqual([
      { attributeTypeName: '색상', attributeValueName: '매트블랙' },
      { attributeTypeName: '단 수', attributeValueName: '1단' },
    ]);
    expect((item0.searchTags as string[]).some((t) => t.includes('·') || t.includes('도매'))).toBe(false);
  });

  it('enforces non-selling PRIVATE_DRAFT invariants on both Coupang Wing and Naver SmartStore payloads', () => {
    const raw = makeRawItem();
    const product = makeProduct(raw, 'REVIEW_QUEUE');
    const wingPlan = product.channelPlans.find((c) => c.channel === 'COUPANG_WING')!;
    const naverPlan = product.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE')!;

    const cpPayload = buildCoupangWingProductPayload(
      product,
      wingPlan,
      {
        mode: 'LIVE',
        enabled: true,
        vendorId: 'A00185260',
        vendorUserId: 'jinni2k',
        accessKey: 'acc',
        secretKey: 'sec',
        outboundShippingPlaceCode: '24490704',
        returnCenterCode: '1002577858',
      },
      {
        uploadMode: 'PRIVATE_DRAFT',
        returnCenter: {
          code: '1002577858',
          name: '마켓스탑 반품',
          usable: true,
          address: '전라남도 광양시 광양읍 용강1길 12',
          addressDetail: '205동 2504호',
          zipCode: '57746',
          companyContactNumber: '010-1234-5678',
        },
        categoryMeta: {
          displayCategoryCode: 77832,
          attributes: [
            {
              attributeTypeName: '색상',
              required: 'MANDATORY',
              exposed: 'EXPOSED',
              dataType: 'STRING',
              basicUnit: '없음',
              usableUnits: [],
              attributeValues: [],
            },
            {
              attributeTypeName: '수량',
              required: 'MANDATORY',
              exposed: 'EXPOSED',
              dataType: 'NUMBER',
              basicUnit: '개',
              usableUnits: ['개'],
              attributeValues: [],
            },
          ],
          noticeCategories: [
            {
              noticeCategoryName: '기타 재화',
              noticeCategoryDetailNames: [
                { noticeCategoryDetailName: '품명 및 모델명', required: 'MANDATORY' },
                { noticeCategoryDetailName: '제조국(원산지)', required: 'MANDATORY' },
              ],
            },
          ],
          certifications: [{ certificationType: 'NOT_REQUIRED', name: '인증대상아님', required: 'OPTIONAL' }],
        },
      },
    );

    // Coupang PRIVATE_DRAFT MUST NEVER request approval (requested === false -> 임시저장)
    expect(cpPayload.requested).toBe(false);
    expect(cpPayload.brand).toBe('');
    expect(cpPayload.manufacture).toBe('상세페이지 표기');
    expect(cpPayload.remoteAreaDeliverable).toBe('N');
    expect(cpPayload.vendorUserId).toBe('jinni2k');
    expect(cpPayload.returnChargeName).toBe('마켓스탑 반품');
    expect(cpPayload.returnZipCode).toBe('57746');
    expect(cpPayload.companyContactNumber).toBe('010-1234-5678');
    const cpItem0 = (cpPayload.items as Array<Record<string, unknown>>)[0]!;
    expect(cpItem0.offerCondition).toBe('NEW');
    expect(cpItem0.attributes).toEqual([
      { attributeTypeName: '색상', attributeValueName: '매트블랙' },
      { attributeTypeName: '수량', attributeValueName: '1개' },
    ]);

    const nvPayload = buildNaverSmartStorePayload(
      product,
      naverPlan,
      {
        releaseAddressBookNo: 100910731,
        returnAddressBookNo: 100910732,
        asContactPhone: '010-1234-5678',
      },
      { uploadMode: 'PRIVATE_DRAFT' },
    );

    const nvOrigin = nvPayload.originProduct as Record<string, unknown>;
    const nvChannel = nvPayload.smartstoreChannelProduct as Record<string, unknown>;
    const nvDeli = nvOrigin.deliveryInfo as Record<string, unknown>;
    const nvClaim = nvDeli.claimDeliveryInfo as Record<string, unknown>;
    const nvDetail = nvOrigin.detailAttribute as Record<string, unknown>;

    // Naver v2 POST requires statusType='SALE' on creation while display is SUSPENSION & shopping=false
    // (registerNaverSmartStoreProductLive immediately PUTs statusType='SUSPENSION' right after POST)
    expect(nvOrigin.statusType).toBe('SALE');
    expect(nvChannel.channelProductDisplayStatusType).toBe('SUSPENSION');
    expect(nvChannel.naverShoppingRegistration).toBe(false);
    expect(nvClaim.shippingAddressId).toBe(100910731);
    expect(nvClaim.returnAddressId).toBe(100910732);
    expect(nvDetail.minorPurchasable).toBe(true);
    expect((nvDetail.productInfoProvidedNotice as Record<string, unknown>).productInfoProvidedNoticeType).toBe('ETC');
  });

  it('keeps initialStatus=REVIEW_QUEUE products hidden from public storefront while accessible in admin', async () => {
    const runtime = createApp({ dbPath: ':memory:', adminApiKey: 'test-key', enableRateLimit: false });
    try {
      const res = await request(runtime.app)
        .post('/api/admin/sourcing/run')
        .set('x-admin-key', 'test-key')
        .send({ limit: 4, initialStatus: 'REVIEW_QUEUE' })
        .expect(200);

      expect(res.body.publishedCount).toBe(0);
      expect(res.body.reviewQueueCount).toBeGreaterThan(0);

      const storeRes = await request(runtime.app).get('/api/store/products').expect(200);
      expect(storeRes.body.products).toHaveLength(0);

      const adminRes = await request(runtime.app)
        .get('/api/admin/products')
        .set('x-admin-key', 'test-key')
        .expect(200);
      expect(adminRes.body.products.length).toBeGreaterThan(0);
      expect(adminRes.body.products.every((p: StoreProduct) => p.status === 'REVIEW_QUEUE')).toBe(true);

      const firstId = adminRes.body.products[0].id as string;
      await request(runtime.app).get(`/api/store/products/${firstId}`).expect(404);
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });

  it('polls Coupang & Naver orders idempotently, auto-dispatches to supplier, acknowledges channel, and pushes tracking back', async () => {
    const runtime = createApp({ dbPath: ':memory:', adminApiKey: 'order-key', enableRateLimit: false });
    try {
      await runtime.autopilot.bootstrapIfEmpty();
      const firstProduct = runtime.db.listProducts({ status: 'PUBLISHED' })[0]!;
      const cpPlan = firstProduct.channelPlans.find((c) => c.channel === 'COUPANG_WING')!;
      const nvPlan = firstProduct.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE')!;
      cpPlan.externalProductId = '9900112233';
      nvPlan.externalProductId = '8800445566';
      runtime.db.upsertProduct(firstProduct);

      const pollCpSpy = vi.spyOn(runtime.channels, 'pollCoupangOrders').mockResolvedValue({
        ok: true,
        status: 200,
        message: '쿠팡 1건 조회',
        orders: [
          {
            shipmentBoxId: '55112233',
            orderId: '202611290001',
            orderedAt: '2026-11-29T05:00:00+09:00',
            status: 'ACCEPT',
            receiverName: '홍길동',
            receiverPhone: '0502-111-2222',
            postalCode: '06236',
            address: '서울특별시 강남구 테헤란로 123',
            addressDetail: '101호',
            deliveryMemo: '문 앞 배송',
            shippingPriceKrw: 3000,
            remotePriceKrw: 0,
            items: [
              {
                vendorItemId: '777888999',
                sellerProductId: '9900112233',
                sellerProductName: firstProduct.title,
                externalVendorSkuCode: `${firstProduct.catalogCode}-${firstProduct.options[0]!.optionCode}`,
                shippingCount: 1,
                salesPriceKrw: firstProduct.sellingPriceKrw,
                orderPriceKrw: firstProduct.sellingPriceKrw,
              },
            ],
          },
        ],
      });
      const ackCpSpy = vi.spyOn(runtime.channels, 'acknowledgeCoupangOrders').mockResolvedValue({
        ok: true,
        status: 200,
        message: '쿠팡 발주확인 완료',
      });
      const pushCpSpy = vi.spyOn(runtime.channels, 'pushCoupangTracking').mockResolvedValue({
        ok: true,
        status: 200,
        message: '쿠팡 송장 등록 완료',
      });

      const pollNvSpy = vi.spyOn(runtime.channels, 'pollNaverOrders').mockResolvedValue({
        ok: true,
        status: 200,
        message: '네이버 1건 조회',
        orders: [
          {
            productOrderId: '2026112999887766',
            orderId: '2026112988776655',
            productOrderStatus: 'PAYED',
            productId: '8800445566',
            originProductNo: '8800445566',
            productName: firstProduct.title,
            productOption: firstProduct.options[0]!.optionName,
            sellerProductCode: firstProduct.supplierItemNo,
            quantity: 1,
            unitPriceKrw: firstProduct.sellingPriceKrw,
            totalPaymentAmountKrw: firstProduct.sellingPriceKrw,
            deliveryFeeAmountKrw: 3000,
            receiverName: '이영희',
            receiverPhone: '010-5555-6666',
            postalCode: '63122',
            address: '제주특별자치도 제주시 연북로 10',
            addressDetail: '2층',
            deliveryMemo: '경비실 보관',
            paymentDate: '2026-11-29T05:05:00+09:00',
          },
        ],
      });
      const confNvSpy = vi.spyOn(runtime.channels, 'confirmNaverOrders').mockResolvedValue({
        ok: true,
        status: 200,
        confirmedIds: ['2026112999887766'],
        message: '네이버 발주확인 완료',
      });
      const pushNvSpy = vi.spyOn(runtime.channels, 'pushNaverTracking').mockResolvedValue({
        ok: true,
        status: 200,
        message: '네이버 송장 등록 완료',
      });

      // 1st poll: ingests both orders, auto-dispatches to supplier, and acknowledges both marketplaces
      const poll1 = await request(runtime.app)
        .post('/api/admin/orders/poll-channels')
        .set('x-admin-key', 'order-key')
        .send({ hoursBack: 24, autoDispatch: true })
        .expect(200);

      expect(poll1.body.coupang.ingestedCount).toBe(1);
      expect(poll1.body.coupang.dispatchedCount).toBe(1);
      expect(poll1.body.coupang.acknowledgedCount).toBe(1);
      expect(poll1.body.naver.ingestedCount).toBe(1);
      expect(poll1.body.naver.dispatchedCount).toBe(1);
      expect(poll1.body.naver.acknowledgedCount).toBe(1);
      expect(ackCpSpy).toHaveBeenCalledTimes(1);
      expect(confNvSpy).toHaveBeenCalledTimes(1);

      // 2nd poll: idempotent — zero duplicate orders!
      const poll2 = await request(runtime.app)
        .post('/api/admin/orders/poll-channels')
        .set('x-admin-key', 'order-key')
        .send({ hoursBack: 24, autoDispatch: true })
        .expect(200);

      expect(poll2.body.coupang.ingestedCount).toBe(0);
      expect(poll2.body.coupang.skippedCount).toBe(1);
      expect(poll2.body.naver.ingestedCount).toBe(0);
      expect(poll2.body.naver.skippedCount).toBe(1);
      expect(pollCpSpy).toHaveBeenCalledTimes(2);
      expect(pollNvSpy).toHaveBeenCalledTimes(2);

      // Tracking sync polls supplier -> automatically pushes tracking back to Coupang & Naver!
      const fulfill = await runtime.autopilot.runTrackingAndFulfillmentSync(false);
      expect(fulfill.shippedCount).toBe(2);
      expect(pushCpSpy).toHaveBeenCalledTimes(1);
      expect(pushNvSpy).toHaveBeenCalledTimes(1);

      const savedOrders = runtime.db.listOrders();
      expect(savedOrders).toHaveLength(2);
      expect(savedOrders.every((o) => o.status === 'SHIPPED' && o.trackingNumber && o.marketplaceTrackingPushedAt)).toBe(true);
    } finally {
      runtime.autopilot.stopScheduler();
      runtime.db.close();
    }
  });
});
