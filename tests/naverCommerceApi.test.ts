import bcrypt from 'bcryptjs';
import { describe, expect, it, vi } from 'vitest';
import {
  buildNaverClientSecretSign,
  uploadNaverProductImage,
} from '../server/src/adapters/naverCommerceApi.js';
import { buildNaverSmartStorePayload } from '../server/src/adapters/channelAdapters.js';
import {
  DEFAULT_MARGIN_POLICY,
  evaluateSupplierItem,
  type StoreProduct,
  type SupplierItemRaw,
} from '../shared/src/index.js';

describe('Naver Commerce API OAuth2 bcrypt signature & upload hygiene', () => {
  it('generates valid Base64-encoded bcrypt hash of clientId_timestamp', () => {
    const salt = bcrypt.genSaltSync(4);
    const clientId = 'testClientId12345';
    const timestamp = 1795851600000;

    const { timestamp: tsOut, clientSecretSign } = buildNaverClientSecretSign({
      clientId,
      clientSecret: salt,
      timestamp,
    });

    expect(tsOut).toBe(timestamp);
    const decoded = Buffer.from(clientSecretSign, 'base64').toString('utf8');
    expect(decoded.startsWith('$2a$04$') || decoded.startsWith('$2b$04$')).toBe(true);
    expect(bcrypt.compareSync(`${clientId}_${timestamp}`, decoded)).toBe(true);
  });

  it('maps non-electrical home-deco items away from KC lighting leaf and strips * from option names', () => {
    const raw: SupplierItemRaw = {
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: '59598690',
      market: 'supply',
      title: '겨울 극세사 무릎담요 150x100cm 두꺼운 소파 담요',
      categoryCode: 'home_deco',
      categoryName: '홈데코·조명',
      supplyPriceKrw: 6900,
      marketReferencePriceKrw: 18000,
      minOrderQty: 1,
      stockQty: 500,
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
      supplierId: 'sup1',
      supplierName: '공급사',
      supplierGrade: 'GOLD',
      avgDispatchDays: 1,
      supplierReturnRate: 0.01,
      demandScore: 85,
      thumbnailUrl: 'https://cdn1.domeggook.com/sample.jpg',
      imageUrls: ['https://cdn1.domeggook.com/sample.jpg'],
      imageWidthPx: 1000,
      imageHeightPx: 1000,
      hasWhiteBackground: true,
      hasImageWatermark: false,
      detailDescription: '극세사 담요',
      options: [
        { optionCode: '00', optionName: '극세사담요 아가일 150*100[BB179]', priceDeltaKrw: 0, stockQty: 250, active: true },
        { optionCode: '01', optionName: '극세사담요 차콜 150*100[BB189]', priceDeltaKrw: 0, stockQty: 250, active: true },
      ],
      keywords: ['극세사담요', '무릎담요'],
      sourceUrl: 'https://domeme.domeggook.com/s/59598690',
      fetchedAt: '2026-12-06T00:00:00.000Z',
    };
    const ev = evaluateSupplierItem(raw, DEFAULT_MARGIN_POLICY);
    const nvPlan = ev.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE')!;
    // Simulate legacy DB row still carrying old KC lighting category 50003332
    const legacyPlan = { ...nvPlan, displayCategoryCode: '50003332' };
    const product = {
      id: 'prd_test_blanket',
      catalogCode: 'NO. 056',
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: raw.supplierItemNo,
      market: 'supply',
      sourceUrl: raw.sourceUrl,
      originalTitle: raw.title,
      title: raw.title,
      categoryCode: raw.categoryCode,
      categoryName: raw.categoryName,
      status: 'PUBLISHED',
      statusReason: 'test',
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
      canMergeShipping: true,
      taxInvoiceAvailable: true,
      kcCertNumber: null,
      originCountry: '중국',
      supplierId: raw.supplierId,
      supplierName: raw.supplierName,
      supplierGrade: 'GOLD',
      avgDispatchDays: 1,
      supplierReturnRate: 0.01,
      thumbnailUrl: raw.thumbnailUrl,
      imageUrls: raw.imageUrls,
      detailImageUrls: [],
      videoUrls: [],
      description: raw.detailDescription,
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
      channelPlans: [legacyPlan],
      salesCount: 0,
      returnCount: 0,
      marginBreachCount: 0,
      lastSyncedAt: '2026-12-06T00:00:00.000Z',
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    } satisfies StoreProduct;

    const payload = buildNaverSmartStorePayload(product, legacyPlan, { asContactPhone: '010-1234-5678' });
    const origin = payload.originProduct as Record<string, unknown>;
    expect(origin.leafCategoryId).toBe('50000974');
    const optCombs = (
      (origin.detailAttribute as Record<string, unknown>).optionInfo as {
        optionCombinations: Array<{ optionName1: string }>;
      }
    ).optionCombinations;
    expect(optCombs[0]?.optionName1).not.toContain('*');
    expect(optCombs[0]?.optionName1).toContain('150x100');
  });

  it('detects PNG magic bytes even when upstream serves application/octet-stream', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    let uploadedFileName = '';
    let uploadedType = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('cdn1.domeggook.com')) {
        return new Response(pngBytes, {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        });
      }
      const form = init?.body as FormData;
      const file = form.get('imageFiles') as File;
      uploadedFileName = file.name;
      uploadedType = file.type;
      return new Response(JSON.stringify({ images: [{ url: 'https://shop-phinf.pstatic.net/ok.png' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    try {
      const resUrl = await uploadNaverProductImage('mock-token', 'https://cdn1.domeggook.com/test.png');
      expect(resUrl).toBe('https://shop-phinf.pstatic.net/ok.png');
      expect(uploadedFileName).toBe('product.png');
      expect(uploadedType).toBe('image/png');
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
