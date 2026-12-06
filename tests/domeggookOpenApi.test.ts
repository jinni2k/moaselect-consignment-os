import { describe, expect, it, vi } from 'vitest';
import {
  buildDomeggookSetLoginParams,
  checkDomeggookOpenApiHealth,
  mapDomeggookItemViewToSupplierItem,
  parseDomeggookMyAssetResponse,
  parseDomeggookSelectOpt,
  parseDomeggookTieredNumber,
  type OrderRecord,
} from '../shared/src/index.js';
import {
  buildDomeggookSetOrderParams,
  parseDomeggookOrderViewResponse,
  parseDomeggookSetOrderResponse,
} from '../server/src/adapters/domeggookAdapter.js';
import {
  buildOwnerclanCreateOrderVariables,
  parseOwnerclanOrderTrackingResponse,
} from '../server/src/adapters/extendedPlatformAdapters.js';
import { TelegramNotifier } from '../server/src/adapters/telegramNotifier.js';

describe('Domeggook Open API v4.6 live payload parser', () => {
  it('parses scalar, string, and tiered price/shipping formats accurately', () => {
    expect(parseDomeggookTieredNumber(7900)).toBe(7900);
    expect(parseDomeggookTieredNumber('3000')).toBe(3000);
    expect(parseDomeggookTieredNumber('1+5900|1000+5800|10000+5700')).toBe(5900);
    expect(parseDomeggookTieredNumber('10+3000|10+3000')).toBe(3000);
    expect(parseDomeggookTieredNumber(undefined, 2500)).toBe(2500);
  });

  it('parses JSON-encoded selectOpt combinations and skips hidden/disabled entries', () => {
    const rawOpt = JSON.stringify({
      type: 'combination',
      data: {
        '00': { name: '블랙(빨대포함)', sup: '1', supPrice: '0', qty: '6846', hid: '0' },
        '01': { name: '화이트(빨대포함)', sup: '1', supPrice: '500', qty: '120', hid: '0' },
        '02': { name: '숨김옵션', sup: '1', supPrice: '0', qty: '10', hid: '1' },
        '03': { name: '도매전용옵션', sup: '0', supPrice: '0', qty: '50', hid: '0' },
      },
    });
    const opts = parseDomeggookSelectOpt(rawOpt, 100, '54804743');
    expect(opts).toHaveLength(2);
    expect(opts[0]).toEqual({
      optionCode: '00',
      optionName: '블랙(빨대포함)',
      priceDeltaKrw: 0,
      stockQty: 6846,
      active: true,
    });
    expect(opts[1]?.priceDeltaKrw).toBe(500);
  });

  it('maps real getItemView v4.6 payload fields (thumb object, deli.supply, license, resale)', () => {
    const samplePayload = {
      domeggook: {
        basis: {
          no: 48832400,
          status: '판매중',
          title: '알루미늄 노트북 거치대 휴대용 접이식 맥북 태블릿',
          keywords: { kw: ['노트북거치대', '접이식노트북받침대'] },
          tax: '과세상품',
        },
        price: {
          dome: '7500',
          supply: 7900,
          resale: { minimum: 8900, Recommand: 12900 },
        },
        qty: { inventory: '973', domeMoq: '1', supplyUnit: 1 },
        deli: {
          pay: '선결제',
          supply: { type: '고정배송비', fee: '3000' },
          sendAvg: '0.7',
          merge: { enable: 'y' },
          feeExtra: { jeju: '3500', islands: '6000' },
        },
        thumb: {
          original: 'https://cdn1.domeggook.com/upload/item/test_img_760',
          largePng: 'https://cdn1.domeggook.com/upload/item/test_stt_330.png',
        },
        desc: { license: { usable: 'true' } },
        selectOpt: null,
        seller: { id: 'skool2145', nick: '테이킷이지', rank: '6', power: 'false', good: 'false' },
        detail: { country: '수입산_아시아_중국', infoDuty: { item: [] } },
        category: {
          parents: { elem: [{ name: '디지털/가전', code: '17_00_00_00_00' }] },
          current: { name: '노트북받침대/쿨러', code: '17_09_02_00_00' },
        },
        return: { deliAmt: 3000 },
        etc: { denyMarket: 'false' },
      },
    };

    const item = mapDomeggookItemViewToSupplierItem(samplePayload, {
      supplierItemNo: '48832400',
      market: 'supply',
    });
    expect(item).not.toBeNull();
    expect(item?.supplyPriceKrw).toBe(7900);
    expect(item?.supplierShippingFeeKrw).toBe(3000);
    expect(item?.remoteAreaShippingFeeKrw).toBe(6000);
    expect(item?.stockQty).toBe(973);
    expect(item?.canUseImage).toBe(true);
    expect(item?.taxInvoiceAvailable).toBe(true);
    expect(item?.thumbnailUrl).toBe('https://cdn1.domeggook.com/upload/item/test_img_760');
    expect(item?.categoryName).toBe('디지털·PC주변');
    expect(item?.avgDispatchDays).toBe(0.7);
    expect(item?.keywords).toEqual(['노트북거치대', '접이식노트북받침대']);
  });

  it('parses getMyAsset v1.0 live balance and handles 403 FORBIDDEN pending Private API approval cleanly', () => {
    const okAsset = parseDomeggookMyAssetResponse(
      {
        domeggook: {
          data: {
            currEmoney: { total: '350000', cash: '300000', card: '50000' },
            currPoint: '4200',
          },
        },
      },
      '2026-11-28T11:00:00.000Z',
    );
    expect(okAsset.ok).toBe(true);
    expect(okAsset.source).toBe('LIVE_PRIVATE_API');
    expect(okAsset.emoneyTotalKrw).toBe(350000);
    expect(okAsset.emoneyCashKrw).toBe(300000);
    expect(okAsset.emoneyCardKrw).toBe(50000);
    expect(okAsset.pointKrw).toBe(4200);

    const pendingAsset = parseDomeggookMyAssetResponse(
      {
        errors: {
          code: '403',
          dcode: 'FORBIDDEN',
          dmessage: '권한이 없습니다.',
        },
      },
      '2026-11-28T11:00:00.000Z',
    );
    expect(pendingAsset.ok).toBe(false);
    expect(pendingAsset.source).toBe('PENDING_APPROVAL');
    expect(pendingAsset.pendingPrivateApiApproval).toBe(true);
    expect(pendingAsset.message).toContain('getMyAsset');

    const loginParams = buildDomeggookSetLoginParams({
      apiKey: 'aid_123',
      userId: 'jinni2k',
      userPw: 'pw_test',
    });
    expect(loginParams.get('ver')).toBe('4.1');
    expect(loginParams.get('mode')).toBe('setLogin');
    expect(loginParams.get('loginKeep')).toBe('on');
    expect(loginParams.get('device')).toBe('Third Party');
    expect(loginParams.get('ip')).toBe('35.212.218.148');
    expect(loginParams.get('om')).toBe('json');
  });

  it('sends P||00 for multi-option code 00 and N||00 for single-option items, and parses setOrder/getOrderView responses', () => {
    const baseOrder: OrderRecord = {
      id: 'ord_test_1',
      orderNumber: 'MS-20261130-001',
      idempotencyKey: 'idem_1',
      salesChannel: 'COUPANG_WING',
      status: 'PAID',
      customerName: '홍길동',
      customerPhone: '010-1234-5678',
      customerEmail: 'buyer@example.com',
      postalCode: '06236',
      address: '서울특별시 강남구 테헤란로 123',
      addressDetail: '101호',
      deliveryMemo: '문 앞 보관',
      isRemoteArea: false,
      items: [
        {
          id: 'oi_1',
          orderId: 'ord_test_1',
          productId: 'prd_1',
          supplierItemNo: '52012278',
          productTitle: '세면대 선반',
          optionCode: '00',
          optionName: '일자형 그레이',
          quantity: 1,
          unitSellingPriceKrw: 16900,
          unitSupplyPriceKrw: 7250,
          lineRevenueKrw: 16900,
          lineSupplyCostKrw: 7250,
          thumbnailUrl: 'https://example.com/a.jpg',
        },
        {
          id: 'oi_2',
          orderId: 'ord_test_1',
          productId: 'prd_2',
          supplierItemNo: '15229512',
          productTitle: 'PC 받침대',
          optionCode: 'DM-15229512-STD',
          optionName: '기본 구성',
          quantity: 2,
          unitSellingPriceKrw: 23900,
          unitSupplyPriceKrw: 10900,
          lineRevenueKrw: 47800,
          lineSupplyCostKrw: 21800,
          thumbnailUrl: 'https://example.com/b.jpg',
        },
      ],
      itemsSubtotalKrw: 64700,
      customerShippingFeeKrw: 3000,
      remoteAreaSurchargeKrw: 0,
      totalPaidKrw: 67700,
      supplySubtotalKrw: 29050,
      supplierShippingFeeKrw: 3000,
      estimatedPgFeeKrw: 0,
      estimatedChannelFeeKrw: 6900,
      estimatedVatPayableKrw: 2100,
      estimatedNetProfitKrw: 20000,
      estimatedNetMarginRate: 0.3,
      supplierOrderNo: null,
      externalChannelOrderNo: '202611300001',
      courierName: null,
      trackingNumber: null,
      slaDispatchDeadlineAt: '2026-12-02T00:00:00.000Z',
      dispatchedAt: null,
      shippedAt: null,
      deliveredAt: null,
      confirmedAt: null,
      delayAlertSent: false,
      notes: '',
      createdAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:00:00.000Z',
    };

    const params = buildDomeggookSetOrderParams(
      { apiKey: 'aid_1', userId: 'jinni2k', market: 'supply' },
      'sid_abc',
      baseOrder,
      { hasOptionsByItemNo: { '52012278': true, '15229512': false } },
    );
    expect(params.get('item[52012278]')).toBe('supply||P||00|1||||문 앞 보관');
    expect(params.get('item[15229512]')).toBe('supply||N||00|2||||문 앞 보관');
    expect(params.get('deliinfo')).toBe(
      '홍길동|buyer@example.com|06236|서울특별시 강남구 테헤란로 123|101호|010-1234-5678|010-1234-5678|홍길동',
    );

    expect(
      parseDomeggookSetOrderResponse({ domeggook: { items: { orderNo: '20261130999' } } }),
    ).toEqual({ supplierOrderNo: '20261130999' });
    expect(() => parseDomeggookSetOrderResponse({ domeggook: {} })).toThrow(/주문번호/);

    const shipped = parseDomeggookOrderViewResponse(
      {
        domeggook: {
          items: {
            statusMode: 'WAITOK',
            status: '배송중',
            deli: { company: 'CJ대한통운', invoice: '651234567890' },
          },
        },
      },
      '20261130999',
    );
    expect(shipped.status).toBe('SHIPPED');
    expect(shipped.courierName).toBe('CJ대한통운');
    expect(shipped.trackingNumber).toBe('651234567890');

    const delivered = parseDomeggookOrderViewResponse(
      { domeggook: { items: { statusMode: 'WAITRCPT', status: '배송완료' } } },
      '20261130999',
    );
    expect(delivered.status).toBe('DELIVERED');

    // Ownerclan multi-attribute option split & tracking parser
    const ocOrder: OrderRecord = {
      ...baseOrder,
      items: [{ ...baseOrder.items[0]!, supplierItemNo: 'OC-WFT6UZO', optionName: '순백색 유광 / 29cm' }],
    };
    const ocVars = buildOwnerclanCreateOrderVariables(ocOrder) as {
      input: { products: Array<{ itemKey: string; optionAttributes: string[] }> };
    };
    expect(ocVars.input.products[0]).toMatchObject({
      itemKey: 'WFT6UZO',
      optionAttributes: ['순백색 유광', '29cm'],
    });
    const ocTrack = parseOwnerclanOrderTrackingResponse(
      {
        data: {
          order: {
            key: 'OC-ORD-77',
            status: 'shipped',
            products: [{ trackingNumber: '381234567890', shippingCompanyName: '한진택배' }],
          },
        },
      },
      'OC-ORD-77',
    );
    expect(ocTrack.status).toBe('SHIPPED');
    expect(ocTrack.courierName).toBe('한진택배');
    expect(ocTrack.trackingNumber).toBe('381234567890');
  });

  it('sends throttled Telegram alerts safely and handles unconfigured state cleanly', async () => {
    const unconfigured = new TelegramNotifier({ botToken: '', chatId: '' });
    const r0 = await unconfigured.sendAlert({ severity: 'INFO', title: '테스트', lines: ['내용'] });
    expect(r0.ok).toBe(false);
    expect(r0.configured).toBe(false);

    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const notifier = new TelegramNotifier({
      botToken: '123456:fake-test-token',
      chatId: '7949508173',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    const r1 = await notifier.sendAlert({
      severity: 'WARN',
      title: '잔액 부족',
      lines: ['잔액 50,000원'],
      throttleKey: 'low_balance',
      throttleMs: 60_000,
    });
    const r2 = await notifier.sendAlert({
      severity: 'WARN',
      title: '잔액 부족',
      lines: ['잔액 50,000원'],
      throttleKey: 'low_balance',
      throttleMs: 60_000,
    });
    expect(r1.ok).toBe(true);
    expect(r2.throttled).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('uses lightweight getItemView health probe and fails fast on 401 UNAUTHORIZED', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('aid=bad_key')) {
        return new Response(
          JSON.stringify({ errors: { code: '401', dcode: 'UNAUTHORIZED', dmessage: '유효하지 않은 API 키' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('mode=getItemView')) {
        return new Response(
          JSON.stringify({ domeggook: { basis: { no: 18277016, title: '보급형 자석방풍막' } } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ domeggook: { header: { numberOfItems: 100 } } }), { status: 200 });
    });

    try {
      const okRes = await checkDomeggookOpenApiHealth({ apiKey: 'good_key' });
      expect(okRes.ok).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('mode=getItemView');

      fetchSpy.mockClear();
      const badRes = await checkDomeggookOpenApiHealth({ apiKey: 'bad_key' });
      expect(badRes.ok).toBe(false);
      expect(badRes.message).toContain('401');
      // Must NOT fall back to getItemList on 401 auth failure
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
