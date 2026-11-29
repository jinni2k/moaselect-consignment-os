import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  DEFAULT_MARGIN_POLICY,
  EXPORTABLE_MARKETPLACE_CHANNELS,
  buildChannelListingPlans,
  buildMarketplaceBulkExportCsv,
  isExportableMarketplaceChannel,
  type StoreProduct,
  type SupplierItemRaw,
} from '../shared/src/index.js';
import { buildCoupangSellerProductUpdatePayload } from '../server/src/adapters/coupangWingApi.js';
import { buildNaverStatusAndStockPatchBody } from '../server/src/adapters/naverCommerceApi.js';
import { MarketplaceChannelAdapter } from '../server/src/adapters/channelAdapters.js';

function makeSampleRaw(overrides?: Partial<SupplierItemRaw>): SupplierItemRaw {
  return {
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: '52012278',
    market: 'supply',
    title: '스테인리스 무타공 욕실 선반 2단 세트',
    categoryCode: '04_01',
    categoryName: '주방·생활용품',
    supplyPriceKrw: 10500,
    marketReferencePriceKrw: 29900,
    minOrderQty: 1,
    stockQty: 120,
    canUseImage: true,
    taxInvoiceAvailable: true,
    kcCertRequired: false,
    kcCertNumber: null,
    originCountry: '중국 OEM',
    shippingType: 'PAID',
    supplierShippingFeeKrw: 3000,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 3000,
    returnShippingFeeKrw: 3500,
    supplierId: 'sup-test',
    supplierName: '테스트공급사',
    supplierGrade: 'GOLD',
    avgDispatchDays: 1,
    supplierReturnRate: 0.01,
    demandScore: 88,
    thumbnailUrl: 'https://cdn.example.com/item-thumb.jpg',
    imageUrls: ['https://cdn.example.com/item-thumb.jpg', 'https://cdn.example.com/detail-1.jpg'],
    detailImageUrls: ['https://cdn.example.com/detail-1.jpg', 'https://cdn.example.com/detail-2.jpg'],
    videoUrls: ['https://cdn.example.com/demo.mp4'],
    detailDescription: '도매꾹 도매가 10500원 사입 전용 설명이 섞인 원문',
    options: [
      { optionCode: 'OPT-A', optionName: '실버 2단', priceDeltaKrw: 0, stockQty: 80, active: true },
      { optionCode: 'OPT-B', optionName: '블랙 2단', priceDeltaKrw: 1000, stockQty: 40, active: true },
    ],
    keywords: ['욕실선반', '무타공', '스테인리스'],
    sourceUrl: 'https://domeggook.com/52012278',
    fetchedAt: '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

function makeSampleProduct(overrides?: Partial<StoreProduct>): StoreProduct {
  const raw = makeSampleRaw();
  const plans = buildChannelListingPlans(raw, DEFAULT_MARGIN_POLICY, true, {
    coupangOutboundCode: '12345',
    coupangReturnCenterCode: '67890',
  });
  return {
    id: 'prd_test_1',
    catalogCode: 'NO. 001',
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: raw.supplierItemNo,
    market: 'supply',
    sourceUrl: raw.sourceUrl,
    originalTitle: raw.title,
    title: '=SUM(A1:A2) 스테인리스 무타공 욕실 선반 도매꾹 특가',
    categoryCode: raw.categoryCode,
    categoryName: raw.categoryName,
    status: 'PUBLISHED',
    statusReason: '검증 통과',
    supplyPriceKrw: raw.supplyPriceKrw,
    supplierShippingFeeKrw: raw.supplierShippingFeeKrw,
    marketReferencePriceKrw: raw.marketReferencePriceKrw,
    sellingPriceKrw: 24900,
    customerShippingFeeKrw: 0,
    returnShippingFeeKrw: raw.returnShippingFeeKrw,
    remoteAreaShippingFeeKrw: raw.remoteAreaShippingFeeKrw,
    netProfitKrw: 6800,
    netMarginRate: 0.273,
    selectionScore: 89,
    stockQty: 120,
    canMergeShipping: true,
    taxInvoiceAvailable: true,
    kcCertNumber: null,
    originCountry: '중국 OEM',
    supplierId: raw.supplierId,
    supplierName: raw.supplierName,
    supplierGrade: 'GOLD',
    avgDispatchDays: 1,
    supplierReturnRate: 0.01,
    thumbnailUrl: raw.thumbnailUrl,
    imageUrls: raw.imageUrls,
    detailImageUrls: raw.detailImageUrls,
    videoUrls: raw.videoUrls,
    description: '깔끔한 욕실 정리를 위한 스테인리스 선반',
    legalNotice: '<p>KC 인증 대상 아님</p>',
    detailHtml: '<div><p>도매꾹 도매매 사입 안내 제거 테스트</p></div>',
    options: [
      { optionCode: 'OPT-A', optionName: '실버 2단', supplyDeltaKrw: 0, sellingDeltaKrw: 0, stockQty: 80, active: true },
      { optionCode: 'OPT-B', optionName: '블랙 2단', supplyDeltaKrw: 1000, sellingDeltaKrw: 1500, stockQty: 40, active: true },
    ],
    keywords: raw.keywords,
    channelPlans: plans,
    salesCount: 0,
    returnCount: 0,
    marginBreachCount: 0,
    lastSyncedAt: '2026-11-29T00:00:00.000Z',
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Marketplace Bulk CSV Export Engine (6 External Channels)', () => {
  it('validates exportable marketplace channels and excludes OWN_MALL', () => {
    expect(EXPORTABLE_MARKETPLACE_CHANNELS).toHaveLength(6);
    expect(isExportableMarketplaceChannel('ELEVEN_ST')).toBe(true);
    expect(isExportableMarketplaceChannel('GMARKET_AUCTION')).toBe(true);
    expect(isExportableMarketplaceChannel('KAKAO_TALKSTORE')).toBe(true);
    expect(isExportableMarketplaceChannel('LOTTE_ON')).toBe(true);
    expect(isExportableMarketplaceChannel('OWN_MALL')).toBe(false);
    expect(isExportableMarketplaceChannel('UNKNOWN')).toBe(false);
  });

  it('exports UTF-8 BOM CSV for all 6 channels with zero wholesale leaks and formula escaping', () => {
    const published = makeSampleProduct();
    const reviewItem = makeSampleProduct({
      id: 'prd_review',
      catalogCode: 'NO. 035',
      status: 'REVIEW_QUEUE',
    });
    const outOfStock = makeSampleProduct({
      id: 'prd_oos',
      catalogCode: 'NO. 036',
      status: 'PUBLISHED',
      stockQty: 0,
    });

    for (const channel of EXPORTABLE_MARKETPLACE_CHANNELS) {
      const exported = buildMarketplaceBulkExportCsv({
        channel,
        products: [published, reviewItem, outOfStock],
        dateStamp: '2026-11-29',
      });

      expect(exported.csv.startsWith('\uFEFF')).toBe(true);
      expect(exported.rowCount).toBe(1);
      expect(exported.filename).toContain('2026-11-29.csv');
      expect(exported.csv).not.toMatch(/도매꾹|도매매|사입/);
      // Formula injection guard: leading '=' must be escaped with leading apostrophe
      expect(exported.csv).toContain("'=SUM(A1:A2)");
    }

    const withReview = buildMarketplaceBulkExportCsv({
      channel: 'ELEVEN_ST',
      products: [published, reviewItem, outOfStock],
      includeReviewQueue: true,
    });
    expect(withReview.rowCount).toBe(2);
  });
});

describe('Coupang & Naver Update-Not-Duplicate & Live Stockout Push', () => {
  it('preserves sellerProductId, sellerProductItemId and vendorItemId on Coupang PUT update payload', () => {
    const basePayload = {
      sellerProductName: '스테인리스 욕실 선반',
      requested: true,
      items: [
        { externalVendorSku: 'NO.001-OPT-A', salePrice: 24900 },
        { externalVendorSku: 'NO.001-OPT-B', salePrice: 26400 },
      ],
    };
    const updatePayload = buildCoupangSellerProductUpdatePayload('16483404212', basePayload, [
      {
        vendorItemId: '900111222',
        sellerProductItemId: '800111222',
        externalVendorSku: 'NO.001-OPT-A',
      },
      {
        vendorItemId: '900111223',
        sellerProductItemId: '800111223',
        externalVendorSku: 'NO.001-OPT-B',
      },
    ]);

    expect(updatePayload.sellerProductId).toBe(16483404212);
    const items = updatePayload.items as Array<Record<string, unknown>>;
    expect(items[0]?.vendorItemId).toBe(900111222);
    expect(items[0]?.sellerProductItemId).toBe(800111222);
    expect(items[1]?.vendorItemId).toBe(900111223);
  });

  it('builds Naver status & stock patch without clobbering unrelated product fields', () => {
    const patched = buildNaverStatusAndStockPatchBody(
      {
        originProduct: {
          name: '무타공 선반',
          statusType: 'SALE',
          stockQuantity: 100,
          salePrice: 24900,
          leafCategoryId: '50004540',
        },
        smartstoreChannelProduct: {
          channelProductDisplayStatusType: 'ON',
          naverShoppingRegistration: true,
        },
      },
      {
        statusType: 'OUTOFSTOCK',
        channelProductDisplayStatusType: 'SUSPENSION',
        stockQuantity: 0,
        salePrice: 25943,
      },
    );

    const op = patched.originProduct as Record<string, unknown>;
    const sc = patched.smartstoreChannelProduct as Record<string, unknown>;
    expect(op.statusType).toBe('OUTOFSTOCK');
    expect(op.stockQuantity).toBe(0);
    expect(op.salePrice).toBe(25940);
    expect(op.leafCategoryId).toBe('50004540');
    expect(sc.channelProductDisplayStatusType).toBe('SUSPENSION');
    expect(sc.naverShoppingRegistration).toBe(true);
  });

  it('pushes real stop-sale + quantity=0 to Coupang Wing and OUTOFSTOCK to Naver on stockout', async () => {
    const product = makeSampleProduct();
    product.stockQty = 0;
    product.status = 'OUT_OF_STOCK';
    for (const cp of product.channelPlans) {
      if (cp.channel === 'COUPANG_WING') cp.externalProductId = '16483404212';
      if (cp.channel === 'NAVER_SMARTSTORE') cp.externalProductId = '13843604762';
    }

    const calls: Array<{ url: string; method: string; body?: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body });

      if (url.includes('/seller-products/16483404212')) {
        return new Response(
          JSON.stringify({
            code: 'SUCCESS',
            data: {
              sellerProductId: 16483404212,
              statusName: '승인완료',
              items: [{ vendorItemId: 912345678, sellerProductItemId: 812345678 }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/vendor-items/912345678/quantities/0')) {
        return new Response(JSON.stringify({ code: 'SUCCESS', message: 'OK' }), { status: 200 });
      }
      if (url.includes('/vendor-items/912345678/sales/stop')) {
        return new Response(JSON.stringify({ code: 'SUCCESS', message: 'OK' }), { status: 200 });
      }
      if (url.includes('/v1/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'mock-token', expires_in: 3600 }), { status: 200 });
      }
      if (url.includes('/v2/products/origin-products/13843604762') && method === 'GET') {
        return new Response(
          JSON.stringify({
            originProduct: { statusType: 'SALE', stockQuantity: 50, salePrice: 24900 },
            smartstoreChannelProduct: { channelProductDisplayStatusType: 'ON', naverShoppingRegistration: true },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v2/products/origin-products/13843604762') && method === 'PUT') {
        return new Response(JSON.stringify({ originProductNo: 13843604762 }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: 'unexpected' }), { status: 500 });
    });

    const adapter = new MarketplaceChannelAdapter();
    const res = await adapter.pushLiveChannelInventoryGuard({
      product,
      action: 'OUT_OF_STOCK',
      coupangCreds: {
        mode: 'LIVE',
        enabled: true,
        vendorId: 'A00123456',
        accessKey: 'test-access',
        secretKey: 'test-secret',
        outboundShippingPlaceCode: '12345',
        returnCenterCode: '67890',
      },
      naverCreds: {
        mode: 'LIVE',
        enabled: true,
        clientId: 'test-naver-id',
        clientSecret: '$2a$04$abcdefghijklmnopqrstuu',
      },
    });

    expect(res.coupang.attempted).toBe(true);
    expect(res.coupang.ok).toBe(true);
    expect(res.coupang.vendorItemCount).toBe(1);
    expect(res.naver.attempted).toBe(true);
    expect(res.naver.ok).toBe(true);

    expect(calls.some((c) => c.method === 'PUT' && c.url.includes('/vendor-items/912345678/quantities/0'))).toBe(true);
    expect(calls.some((c) => c.method === 'PUT' && c.url.includes('/vendor-items/912345678/sales/stop'))).toBe(true);
    const naverPut = calls.find((c) => c.method === 'PUT' && c.url.includes('/origin-products/13843604762'));
    expect(naverPut).toBeDefined();
    const naverPutJson = JSON.parse(naverPut!.body ?? '{}') as {
      originProduct?: { statusType?: string; stockQuantity?: number };
      smartstoreChannelProduct?: { channelProductDisplayStatusType?: string };
    };
    expect(naverPutJson.originProduct?.statusType).toBe('OUTOFSTOCK');
    expect(naverPutJson.originProduct?.stockQuantity).toBe(0);
    expect(naverPutJson.smartstoreChannelProduct?.channelProductDisplayStatusType).toBe('SUSPENSION');
  });
});
