import crypto from 'node:crypto';
import {
  NAVER_LEAF_CATEGORY_IDS,
  type AdapterMode,
  type ChannelListingPlan,
  type StoreProduct,
} from '../../../shared/src/index.js';
import {
  checkNaverCommerceHealth,
  registerNaverSmartStoreProductLive,
  type NaverCommerceHealthResult,
} from './naverCommerceApi.js';
import {
  buildCoupangWingHmacAuthorization,
  checkCoupangWingHealth,
  type CoupangWingHealthResult,
} from './coupangWingApi.js';

export interface CoupangWingCredentials {
  mode: AdapterMode;
  enabled: boolean;
  vendorId: string;
  accessKey: string;
  secretKey: string;
  outboundShippingPlaceCode: string;
  returnCenterCode: string;
  vendorUserId?: string;
  asContactPhone?: string;
}

export interface NaverSmartStoreCredentials {
  mode: AdapterMode;
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  releaseAddressBookNo?: number;
  returnAddressBookNo?: number;
  asContactPhone?: string;
}

export function buildCoupangHmacHeader(params: {
  method: string;
  path: string;
  query: string;
  accessKey: string;
  secretKey: string;
  now?: Date;
}): string {
  const dt = params.now ?? new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const yy = String(dt.getUTCFullYear()).slice(-2);
  const signedDate = `${yy}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`;

  const message = `${signedDate}${params.method.toUpperCase()}${params.path}${params.query}`;
  const signature = crypto
    .createHmac('sha256', params.secretKey)
    .update(message)
    .digest('hex');

  return `CEA algorithm=HmacSHA256, access-key=${params.accessKey}, signed-date=${signedDate}, signature=${signature}`;
}

export function buildCoupangWingProductPayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  creds: CoupangWingCredentials,
): Record<string, unknown> {
  const deliveryChargeType = plan.customerShippingFeeKrw === 0 ? 'FREE' : 'CONDITIONAL_FREE';
  const outboundNum = Number(creds.outboundShippingPlaceCode);
  const asPhone = creds.asContactPhone?.trim() || process.env.SELLER_CS_PHONE?.trim() || '';
  return {
    displayCategoryCode: Number(plan.displayCategoryCode) || 77832,
    sellerProductName: product.title,
    vendorId: creds.vendorId || '',
    vendorUserId: creds.vendorUserId || creds.vendorId || '',
    saleStartedAt: new Date().toISOString().slice(0, 19),
    saleEndedAt: '2099-01-01T23:59:59',
    brand: '모아셀렉트',
    deliveryMethod: 'SEQUENCIAL',
    deliveryCompanyCode: 'CJGLS',
    deliveryChargeType,
    deliveryCharge: plan.customerShippingFeeKrw,
    freeShipOverAmount: 50000,
    deliveryChargeOnReturn: product.returnShippingFeeKrw,
    remoteAreaDeliverable: 'Y',
    unionDeliveryType: product.canMergeShipping ? 'UNION_DELIVERY' : 'NOT_UNION_DELIVERY',
    outboundShippingPlaceCode: Number.isFinite(outboundNum) && outboundNum > 0 ? outboundNum : creds.outboundShippingPlaceCode,
    returnCenterCode: creds.returnCenterCode || '',
    returnCharge: product.returnShippingFeeKrw,
    afterServiceInformation: '모아셀렉트 자동화 고객센터 (24시간 SLA 응답)',
    afterServiceContactNumber: asPhone,
    items: product.options.map((opt) => ({
      itemName: opt.optionName,
      originalPrice: Math.max(plan.recommendedSellingPriceKrw + opt.sellingDeltaKrw, product.marketReferencePriceKrw),
      salePrice: plan.recommendedSellingPriceKrw + opt.sellingDeltaKrw,
      maximumBuyCount: opt.stockQty,
      maximumBuyForPerson: 10,
      outboundShippingTimeDay: Math.max(1, Math.ceil(product.avgDispatchDays)),
      unitCount: 1,
      adultOnly: 'EVERYONE',
      taxType: 'TAX',
      parallelImported: 'NOT_PARALLEL_IMPORTED',
      overseasPurchased: 'NOT_OVERSEAS_PURCHASED',
      externalVendorSku: `${product.catalogCode}-${opt.optionCode}`,
      modelNo: `MS-${product.supplierItemNo}`,
      barcode: '',
      emptyBarcode: true,
      emptyBarcodeReason: '위탁판매 자체관리 상품으로 바코드 미부여',
      attributes: [
        {
          attributeTypeName: '옵션',
          attributeValueName: opt.optionName,
        },
      ],
      certifications: product.kcCertNumber
        ? [{ certificationType: 'KC_SAFETY', certificationCode: product.kcCertNumber }]
        : [{ certificationType: 'NOT_REQUIRED', certificationCode: '' }],
      images: [
        {
          imageOrder: 0,
          imageType: 'REPRESENTATION',
          vendorPath: product.thumbnailUrl,
        },
      ],
      contents: [
        {
          contentsType: 'TEXT',
          contentDetails: [{ content: `${product.description}\n\n${product.legalNotice}`, detailType: 'TEXT' }],
        },
      ],
      notices: [
        { noticeCategoryName: '기타 재화', noticeCategoryDetailName: '품명 및 모델명', content: product.title },
        { noticeCategoryName: '기타 재화', noticeCategoryDetailName: 'KC 인증정보', content: product.kcCertNumber ?? '해당없음' },
        { noticeCategoryName: '기타 재화', noticeCategoryDetailName: '제조국(원산지)', content: product.originCountry },
        { noticeCategoryName: '기타 재화', noticeCategoryDetailName: '제조자(수입자)', content: product.supplierName },
        { noticeCategoryName: '기타 재화', noticeCategoryDetailName: 'A/S 책임자와 전화번호', content: asPhone ? `모아셀렉트 고객센터 (${asPhone})` : '모아셀렉트 고객센터 (1:1 문의)' },
      ],
    })),
  };
}

export function buildNaverSmartStorePayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  creds?: Partial<NaverSmartStoreCredentials>,
): Record<string, unknown> {
  const numericCat = /^\d{6,12}$/.test(plan.displayCategoryCode)
    ? plan.displayCategoryCode
    : (NAVER_LEAF_CATEGORY_IDS[product.categoryName] ?? '50004540');
  const asPhone = creds?.asContactPhone?.trim() || process.env.SELLER_CS_PHONE?.trim() || '';
  const claimDeliveryInfo: Record<string, unknown> = {
    returnDeliveryFee: product.returnShippingFeeKrw,
    exchangeDeliveryFee: product.returnShippingFeeKrw * 2,
  };
  if (creds?.releaseAddressBookNo) {
    claimDeliveryInfo.releaseAddressBookNo = creds.releaseAddressBookNo;
  }
  if (creds?.returnAddressBookNo) {
    claimDeliveryInfo.returnAddressBookNo = creds.returnAddressBookNo;
  }
  return {
    originProduct: {
      statusType: product.status === 'PUBLISHED' ? 'SALE' : 'SUSPENSION',
      saleType: 'NEW',
      leafCategoryId: numericCat,
      name: product.title,
      detailContent: `${product.description}\n\n${product.legalNotice}`,
      images: {
        representativeImage: { url: product.thumbnailUrl },
      },
      salePrice: plan.recommendedSellingPriceKrw,
      stockQuantity: product.stockQty,
      deliveryInfo: {
        deliveryType: 'DELIVERY',
        deliveryAttributeType: 'NORMAL',
        deliveryCompany: 'CJGLS',
        deliveryFee: {
          deliveryFeeType: plan.customerShippingFeeKrw === 0 ? 'FREE' : 'CONDITIONAL_FREE',
          baseFee: plan.customerShippingFeeKrw,
          freeConditionalAmount: 50000,
        },
        claimDeliveryInfo,
      },
      detailAttribute: {
        afterServiceInfo: {
          afterServiceTelephoneNumber: asPhone,
          afterServiceGuideContent: '24시간 자동 CS 및 반품·교환 원클릭 처리',
        },
        originAreaInfo: {
          originAreaCode: product.originCountry.includes('대한민국') || product.originCountry.includes('국산') ? '00' : '02',
          content: product.originCountry,
        },
        optionInfo: {
          optionCombinations: product.options.map((o) => ({
            optionName1: o.optionName,
            stockQuantity: o.stockQty,
            price: o.sellingDeltaKrw,
            sellerManagerCode: `${product.catalogCode}-${o.optionCode}`,
            usable: o.active,
          })),
        },
      },
    },
    smartstoreChannelProduct: {
      naverShoppingRegistration: true,
      channelProductDisplayStatusType: 'ON',
    },
  };
}

export class MarketplaceChannelAdapter {
  public async checkCoupangHealth(
    creds: CoupangWingCredentials,
  ): Promise<CoupangWingHealthResult> {
    if (
      !creds.enabled ||
      !creds.vendorId.trim() ||
      !creds.accessKey.trim() ||
      !creds.secretKey.trim()
    ) {
      return {
        ok: false,
        message: '쿠팡 윙 Open API 키 미등록(SANDBOX)',
      };
    }
    return checkCoupangWingHealth({
      vendorId: creds.vendorId,
      accessKey: creds.accessKey,
      secretKey: creds.secretKey,
    });
  }

  public async syncCoupangWingProduct(
    product: StoreProduct,
    plan: ChannelListingPlan,
    creds: CoupangWingCredentials,
    options?: { publishLive?: boolean },
  ): Promise<{
    synced: boolean;
    externalProductId: string | null;
    mode: AdapterMode;
    payload: Record<string, unknown>;
    message: string;
  }> {
    const payload = buildCoupangWingProductPayload(product, plan, creds);

    if (plan.status !== 'SYNCED') {
      return {
        synced: false,
        externalProductId: null,
        mode: creds.mode,
        payload,
        message: `쿠팡 윙 매뉴얼/마진 규칙 차단: ${plan.blockedReasons.join(' / ')}`,
      };
    }

    if (
      options?.publishLive &&
      creds.mode === 'LIVE' &&
      creds.enabled &&
      creds.accessKey &&
      creds.secretKey
    ) {
      const path = '/v2/providers/seller_api/apis/api/v1/marketplace/seller-products';
      const authHeader = buildCoupangWingHmacAuthorization({
        method: 'POST',
        path,
        query: '',
        accessKey: creds.accessKey,
        secretKey: creds.secretKey,
      });
      const res = await fetch(`https://api-gateway.coupang.com${path}`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json;charset=UTF-8',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        return {
          synced: false,
          externalProductId: null,
          mode: 'LIVE',
          payload,
          message: `쿠팡 윙 LIVE API 응답 오류(${res.status}): ${JSON.stringify(json)}`,
        };
      }
      return {
        synced: true,
        externalProductId: String(json.data ?? `CPW-${product.supplierItemNo}`),
        mode: 'LIVE',
        payload,
        message: '쿠팡 윙 LIVE 상품 등록 완료',
      };
    }

    return {
      synced: true,
      externalProductId: plan.externalProductId ?? `CPW-${product.supplierItemNo}`,
      mode: creds.mode,
      payload,
      message:
        creds.mode === 'LIVE' && creds.enabled && creds.accessKey && creds.secretKey
          ? '쿠팡 윙 Open API LIVE 인증 준비 완료 (실등록 대기 · 드라이런 검증 통과)'
          : '쿠팡 윙 매뉴얼 전 항목 검증 통과 및 등록 페이로드 동기화 완료(SANDBOX)',
    };
  }

  public async checkNaverHealth(
    creds: NaverSmartStoreCredentials,
  ): Promise<NaverCommerceHealthResult> {
    if (!creds.enabled || !creds.clientId.trim() || !creds.clientSecret.trim()) {
      return {
        ok: false,
        message: '네이버 스마트스토어 커머스 API 키 미등록(SANDBOX)',
      };
    }
    return checkNaverCommerceHealth({
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
    });
  }

  public async syncNaverSmartStoreProduct(
    product: StoreProduct,
    plan: ChannelListingPlan,
    creds: NaverSmartStoreCredentials,
    options?: { publishLive?: boolean },
  ): Promise<{
    synced: boolean;
    externalProductId: string | null;
    mode: AdapterMode;
    payload: Record<string, unknown>;
    message: string;
  }> {
    const payload = buildNaverSmartStorePayload(product, plan, creds);
    if (plan.status !== 'SYNCED') {
      return {
        synced: false,
        externalProductId: null,
        mode: creds.mode,
        payload,
        message: `스마트스토어 규칙 차단: ${plan.blockedReasons.join(' / ')}`,
      };
    }

    if (
      options?.publishLive &&
      creds.mode === 'LIVE' &&
      creds.enabled &&
      creds.clientId.trim() &&
      creds.clientSecret.trim()
    ) {
      const liveRes = await registerNaverSmartStoreProductLive(
        { clientId: creds.clientId, clientSecret: creds.clientSecret },
        payload,
        product.thumbnailUrl,
      );
      return {
        synced: liveRes.ok,
        externalProductId:
          liveRes.smartstoreChannelProductNo ?? liveRes.originProductNo ?? null,
        mode: 'LIVE',
        payload,
        message: liveRes.message,
      };
    }

    return {
      synced: true,
      externalProductId: plan.externalProductId ?? `NVS-${product.supplierItemNo}`,
      mode: creds.mode,
      payload,
      message:
        creds.mode === 'LIVE' && creds.enabled && creds.clientId && creds.clientSecret
          ? '네이버 스마트스토어 커머스 API LIVE 인증 준비 완료 (실등록 대기)'
          : '스마트스토어 등록 페이로드 검증 및 동기화 완료(SANDBOX)',
    };
  }

  public chunkNaverOrderConfirmIds(productOrderIds: string[]): string[][] {
    // Manual Rule NAVER-ORDER-001: Max 30 productOrderIds per API call
    const chunks: string[][] = [];
    for (let i = 0; i < productOrderIds.length; i += 30) {
      chunks.push(productOrderIds.slice(i, i + 30));
    }
    return chunks;
  }
}
