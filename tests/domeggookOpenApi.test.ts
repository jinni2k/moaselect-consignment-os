import { describe, expect, it } from 'vitest';
import {
  buildDomeggookSetLoginParams,
  mapDomeggookItemViewToSupplierItem,
  parseDomeggookMyAssetResponse,
  parseDomeggookSelectOpt,
  parseDomeggookTieredNumber,
} from '../shared/src/index.js';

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
});
