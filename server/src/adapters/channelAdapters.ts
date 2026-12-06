import crypto from 'node:crypto';
import {
  BUYER_FORBIDDEN_WHOLESALE_RE,
  NAVER_LEAF_CATEGORY_IDS,
  buildStoreProductRichDetail,
  isRealExternalProductId,
  normalizeBuyerOriginCountry,
  sanitizeBuyerFacingText,
  stripWholesaleCatalogCodes,
  type AdapterMode,
  type ChannelListingPlan,
  type ChannelUploadMode,
  type StoreProduct,
} from '../../../shared/src/index.js';
import { mirrorProductImagesForCoupang } from './mediaMirror.js';
import {
  checkNaverCommerceHealth,
  confirmNaverProductOrders,
  dispatchNaverProductOrders,
  fetchNaverChangedOrders,
  fetchNaverSellerSummary,
  mapKoreanCourierToNaverCode,
  patchNaverOriginProductStatusAndStock,
  registerNaverSmartStoreProductLive,
  updateNaverSmartStoreProductLive,
  type NaverCommerceHealthResult,
  type NaverOrdersPollResult,
} from './naverCommerceApi.js';
import {
  acknowledgeCoupangOrdersheets,
  buildCoupangSellerProductUpdatePayload,
  buildCoupangWingHmacAuthorization,
  checkCoupangWingHealth,
  createCoupangSellerProduct,
  fetchCoupangCategoryMeta,
  fetchCoupangOrdersheets,
  getCoupangSellerProduct,
  mapKoreanCourierToCoupangCode,
  predictCoupangCategory,
  resumeCoupangVendorItemSale,
  stopCoupangVendorItemSale,
  updateCoupangSellerProduct,
  updateCoupangVendorItemPrice,
  updateCoupangVendorItemQuantity,
  uploadCoupangInvoices,
  type CoupangCategoryMeta,
  type CoupangOrdersheetPollResult,
  type CoupangShippingPlaceSummary,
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

export interface LiveChannelGuardPushResult {
  action: 'OUT_OF_STOCK' | 'PAUSE_MARGIN' | 'REPRICE' | 'RESTOCK';
  coupang: {
    attempted: boolean;
    ok: boolean;
    externalProductId: string | null;
    vendorItemCount: number;
    message: string;
  };
  naver: {
    attempted: boolean;
    ok: boolean;
    externalProductId: string | null;
    message: string;
  };
}

export interface ChannelSyncItemResult {
  synced: boolean;
  externalProductId: string | null;
  originProductNo?: string | null;
  externalProductUrl?: string | null;
  externalStatus?: string | null;
  displayStatus?: string | null;
  uploadMode: ChannelUploadMode;
  mode: AdapterMode;
  payload: Record<string, unknown>;
  message: string;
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

function roundToTen(krw: number): number {
  return Math.max(100, Math.round(krw / 10) * 10);
}

/**
 * Upgrades Domeggook CDN 330x330 thumbnails (_img_330) to 760x760 (_img_760)
 * so Coupang WING (min 500x500px) and Naver SmartStore accept representative images cleanly.
 */
export function resolveMarketplaceThumbnailUrl(url: string): string {
  const trimmed = String(url ?? '').trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\/[^/]*domeggook\.com\/.*_img_330(?=[?#]|$)/i.test(trimmed)) {
    return trimmed.replace(/_img_330(?=[?#]|$)/i, '_img_760');
  }
  return trimmed;
}

/**
 * Sanitizes Coupang WING searchTags: removes wholesale terms, strips disallowed
 * punctuation (such as middle dots '·', slashes, parentheses), enforces 2..20 chars,
 * and falls back to clean title tokens when needed.
 */
export function sanitizeCoupangSearchTags(keywords: string[], fallbackTitle = ''): string[] {
  const wholesaleRe = new RegExp(BUYER_FORBIDDEN_WHOLESALE_RE.source, 'i');
  const seen = new Set<string>();
  const out: string[] = [];

  const pushClean = (raw: string) => {
    if (!raw || wholesaleRe.test(raw)) return;
    const cleaned = sanitizeBuyerFacingText(raw)
      .replace(/[^가-힣a-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 20)
      .trim();
    if (cleaned.length < 2 || wholesaleRe.test(cleaned)) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cleaned);
  };

  for (const kw of keywords) {
    if (!kw || wholesaleRe.test(kw)) continue;
    // Split compound category tokens like "디지털·PC주변" into valid clean tags
    for (const part of kw.split(/[·/,|]+/)) {
      pushClean(part);
    }
  }

  if (out.length < 3 && fallbackTitle) {
    for (const tok of sanitizeBuyerFacingText(fallbackTitle).split(/\s+/)) {
      pushClean(tok);
      if (out.length >= 6) break;
    }
  }

  return out.slice(0, 10);
}

function buildCoupangItemAttributes(
  optName: string,
  optIdx: number,
  categoryMeta?: CoupangCategoryMeta | null,
): Array<Record<string, unknown>> {
  if (!categoryMeta || categoryMeta.attributes.length === 0) {
    return [
      {
        attributeTypeName: '옵션',
        attributeValueName: optName || '기본',
      },
    ];
  }

  const mandatory = categoryMeta.attributes.filter(
    (a) => a.required === 'MANDATORY' || a.exposed === 'EXPOSED',
  );
  const targets = mandatory.length > 0 ? mandatory : categoryMeta.attributes.slice(0, 1);
  const cleanOpt = (optName || '기본').replace(/\s+/g, ' ').trim().slice(0, 30);

  return targets.map((attr) => {
    const typeName = attr.attributeTypeName;
    if (attr.dataType === 'NUMBER') {
      const validUsable = attr.usableUnits.filter((u) => u && u !== '없음');
      const unit =
        attr.basicUnit &&
        attr.basicUnit !== '없음' &&
        (validUsable.length === 0 || validUsable.includes(attr.basicUnit))
          ? attr.basicUnit
          : (validUsable[0] ?? '개');
      const numVal = optIdx === 0 ? 1 : 1;
      return {
        attributeTypeName: typeName,
        attributeValueName: `${numVal}${unit === '없음' ? '' : unit}`,
      };
    }
    if (attr.attributeValues.length > 0) {
      const picked =
        attr.attributeValues[optIdx % attr.attributeValues.length]?.attributeValueName ||
        attr.attributeValues[0]!.attributeValueName;
      return {
        attributeTypeName: typeName,
        attributeValueName: picked,
      };
    }
    if (/색상|컬러|옵션|모델|규격|사이즈|크기|종류|타입/.test(typeName)) {
      return {
        attributeTypeName: typeName,
        attributeValueName: cleanOpt,
      };
    }
    return {
      attributeTypeName: typeName,
      attributeValueName: optIdx === 0 ? cleanOpt : `${cleanOpt} (${optIdx + 1})`,
    };
  });
}

function buildCoupangItemNotices(
  product: StoreProduct,
  asPhone: string,
  categoryMeta?: CoupangCategoryMeta | null,
): Array<{ noticeCategoryName: string; noticeCategoryDetailName: string; content: string }> {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 80);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  const resolveDetailValue = (detailName: string): string => {
    if (/품명|모델/.test(detailName)) return cleanTitle;
    if (/KC|인증|허가/.test(detailName)) return product.kcCertNumber ?? '해당없음';
    if (/제조국|원산지/.test(detailName)) return cleanOrigin || '상세설명 참조';
    if (/제조자|수입자/.test(detailName)) return '마켓스탑 (제조원 상세페이지 표기)';
    if (/전화번호|A\/S|소비자상담/.test(detailName)) {
      return asPhone ? `마켓스탑 고객센터 (${asPhone})` : '마켓스탑 고객센터 (1:1 문의 접수)';
    }
    if (/품질보증/.test(detailName)) return '관련 법령 및 소비자분쟁해결기준에 따름';
    if (/출시년월/.test(detailName)) return '2026-11';
    return '상세설명 참조';
  };

  if (categoryMeta && categoryMeta.noticeCategories.length > 0) {
    const preferred =
      categoryMeta.noticeCategories.find((nc) => nc.noticeCategoryName === '기타 재화') ??
      categoryMeta.noticeCategories[0]!;
    return preferred.noticeCategoryDetailNames.map((d) => ({
      noticeCategoryName: preferred.noticeCategoryName,
      noticeCategoryDetailName: d.noticeCategoryDetailName,
      content: resolveDetailValue(d.noticeCategoryDetailName),
    }));
  }

  return [
    { noticeCategoryName: '기타 재화', noticeCategoryDetailName: '품명 및 모델명', content: resolveDetailValue('품명 및 모델명') },
    { noticeCategoryName: '기타 재화', noticeCategoryDetailName: '인증/허가 사항', content: resolveDetailValue('인증/허가 사항') },
    { noticeCategoryName: '기타 재화', noticeCategoryDetailName: '제조국(원산지)', content: resolveDetailValue('제조국(원산지)') },
    { noticeCategoryName: '기타 재화', noticeCategoryDetailName: '제조자(수입자)', content: resolveDetailValue('제조자(수입자)') },
    { noticeCategoryName: '기타 재화', noticeCategoryDetailName: '소비자상담 관련 전화번호', content: resolveDetailValue('소비자상담 관련 전화번호') },
  ];
}

export function buildCoupangWingProductPayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  creds: CoupangWingCredentials,
  options?: {
    uploadMode?: ChannelUploadMode;
    outboundPlace?: CoupangShippingPlaceSummary;
    returnCenter?: CoupangShippingPlaceSummary;
    displayCategoryCodeOverride?: number;
    categoryMeta?: CoupangCategoryMeta | null;
  },
): Record<string, unknown> {
  const uploadMode: ChannelUploadMode = options?.uploadMode ?? 'DRY_RUN';
  const requested = uploadMode === 'LIVE_PUBLIC';
  const isFree = plan.customerShippingFeeKrw === 0;
  const deliveryChargeType = isFree ? 'FREE' : 'CONDITIONAL_FREE';
  const outboundNum = Number(creds.outboundShippingPlaceCode);
  const ret = options?.returnCenter;
  const asPhone =
    creds.asContactPhone?.trim() ||
    process.env.SELLER_CS_PHONE?.trim() ||
    ret?.companyContactNumber?.trim() ||
    '';
  const vendorUserId =
    creds.vendorUserId?.trim() ||
    process.env.COUPANG_VENDOR_USER_ID?.trim() ||
    process.env.DOMEGGOOK_USER_ID?.trim() ||
    creds.vendorId ||
    '';
  const displayCategoryCode =
    options?.displayCategoryCodeOverride || Number(plan.displayCategoryCode) || 77832;
  const safeTitle = stripWholesaleCatalogCodes(sanitizeBuyerFacingText(product.title)).slice(0, 100);
  const rawOptions =
    product.options.length > 0
      ? product.options
      : [
          {
            optionCode: 'STD',
            optionName: '단품',
            supplyDeltaKrw: 0,
            sellingDeltaKrw: 0,
            stockQty: Math.max(1, product.stockQty),
            active: true,
          },
        ];

  const activeOpts = rawOptions.filter((o) => o.active && o.stockQty > 0);
  const chosenOpts = (activeOpts.length > 0 ? activeOpts : rawOptions).slice(0, 10);

  const supportsNotRequiredCert =
    !options?.categoryMeta ||
    options.categoryMeta.certifications.some((c) => c.certificationType === 'NOT_REQUIRED');

  const certifications = product.kcCertNumber
    ? [{ certificationType: 'KC_SAFETY', certificationCode: product.kcCertNumber }]
    : supportsNotRequiredCert
      ? [{ certificationType: 'NOT_REQUIRED', certificationCode: '' }]
      : [];

  const notices = buildCoupangItemNotices(product, asPhone, options?.categoryMeta);

  const configuredBrandName = process.env.COUPANG_BRAND_NAME?.trim() || '';
  const configuredBrandId = process.env.COUPANG_BRAND_ID?.trim() || '';

  const outPlace = options?.outboundPlace;
  const remoteDeliverable = Boolean(outPlace?.remoteDeliverable && outPlace?.deliverCode);
  const deliveryCompanyCode =
    outPlace?.deliverCode?.trim() || ret?.deliverCode?.trim() || 'CJGLS';

  const marketplaceThumbUrl = resolveMarketplaceThumbnailUrl(product.thumbnailUrl);
  const { html: coupangRichHtml } = buildStoreProductRichDetail(product, {
    target: 'COUPANG',
    representativeImageUrl: marketplaceThumbUrl,
    detailImageUrlOverrides: product.detailImageUrls,
  });
  const cleanModelCode = product.catalogCode.replace(/\s+/g, '') || 'MS-STD';

  const payload: Record<string, unknown> = {
    displayCategoryCode,
    sellerProductName: safeTitle,
    vendorId: creds.vendorId || '',
    vendorUserId,
    saleStartedAt: new Date().toISOString().slice(0, 19),
    saleEndedAt: '2099-01-01T23:59:59',
    generalProductName: safeTitle,
    productGroup: product.categoryName || '생활용품',
    brand: configuredBrandName,
    ...(configuredBrandId ? { brandId: configuredBrandId } : {}),
    manufacture: '상세페이지 표기',
    deliveryMethod: 'SEQUENCIAL',
    deliveryCompanyCode,
    deliveryChargeType,
    deliveryCharge: isFree ? 0 : plan.customerShippingFeeKrw,
    freeShipOverAmount: isFree ? 0 : 50000,
    deliveryChargeOnReturn: product.returnShippingFeeKrw,
    remoteAreaDeliverable: remoteDeliverable ? 'Y' : 'N',
    unionDeliveryType: product.canMergeShipping ? 'UNION_DELIVERY' : 'NOT_UNION_DELIVERY',
    outboundShippingPlaceCode:
      Number.isFinite(outboundNum) && outboundNum > 0
        ? outboundNum
        : creds.outboundShippingPlaceCode,
    returnCenterCode: creds.returnCenterCode || ret?.code || '',
    returnChargeName: ret?.name || '판매자',
    companyContactNumber: ret?.companyContactNumber || asPhone,
    returnZipCode: ret?.zipCode || '',
    returnAddress: ret?.address || '',
    returnAddressDetail: ret?.addressDetail || '',
    returnCharge: product.returnShippingFeeKrw,
    afterServiceInformation: '마켓스탑 고객센터 (평일 10:00~17:00, 1:1 문의 접수)',
    afterServiceContactNumber: asPhone,
    requested,
    items: chosenOpts.map((opt, idx) => {
      const salePrice = roundToTen(plan.recommendedSellingPriceKrw + opt.sellingDeltaKrw);
      const originalPrice = roundToTen(
        Math.max(salePrice, product.marketReferencePriceKrw + opt.sellingDeltaKrw),
      );
      return {
        itemName: sanitizeBuyerFacingText(opt.optionName).slice(0, 100),
        originalPrice,
        salePrice,
        maximumBuyCount: Math.min(99999, Math.max(1, opt.stockQty)),
        maximumBuyForPerson: 10,
        maximumBuyForPersonPeriod: 1,
        outboundShippingTimeDay: Math.max(1, Math.ceil(product.avgDispatchDays)),
        unitCount: 1,
        adultOnly: 'EVERYONE',
        taxType: 'TAX',
        parallelImported: 'NOT_PARALLEL_IMPORTED',
        overseasPurchased: 'NOT_OVERSEAS_PURCHASED',
        pccNeeded: false,
        offerCondition: 'NEW',
        isAutoGenerated: false,
        externalVendorSku: `${cleanModelCode}-${opt.optionCode}`.replace(/\s+/g, ''),
        modelNo: cleanModelCode,
        barcode: '',
        emptyBarcode: true,
        emptyBarcodeReason: '자체 관리 상품으로 바코드 미부여',
        searchTags: sanitizeCoupangSearchTags(product.keywords, product.title),
        attributes: buildCoupangItemAttributes(opt.optionName, idx, options?.categoryMeta),
        certifications,
        images: [
          {
            imageOrder: 0,
            imageType: 'REPRESENTATION',
            vendorPath: marketplaceThumbUrl,
          },
        ],
        contents: [
          {
            contentsType: 'HTML',
            contentDetails: [
              {
                content: coupangRichHtml,
                detailType: 'TEXT',
              },
            ],
          },
        ],
        notices,
      };
    }),
  };

  return payload;
}

export function buildNaverSmartStorePayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  creds?: Partial<NaverSmartStoreCredentials>,
  options?: { uploadMode?: ChannelUploadMode },
): Record<string, unknown> {
  const uploadMode: ChannelUploadMode = options?.uploadMode ?? 'DRY_RUN';
  const isPrivateDraft = uploadMode === 'PRIVATE_DRAFT';
  let numericCat = /^\d{6,12}$/.test(plan.displayCategoryCode)
    ? plan.displayCategoryCode
    : (NAVER_LEAF_CATEGORY_IDS[product.categoryName] ?? '50004540');
  const titleForCat = `${product.title} ${product.originalTitle ?? ''}`;
  if (/방풍막|방풍비닐|문풍지/.test(titleForCat)) {
    numericCat = '50002700';
  } else if (/무릎담요|극세사담요|담요/.test(titleForCat)) {
    numericCat = '50000974';
  } else if (/커튼|암막커튼/.test(titleForCat)) {
    numericCat = '50003515';
  } else if (numericCat === '50003332') {
    numericCat = '50003515';
  }
  const asPhone = creds?.asContactPhone?.trim() || process.env.SELLER_CS_PHONE?.trim() || '';
  const asPhoneDigits = asPhone.replace(/\D/g, '') || asPhone;
  const safeTitle = stripWholesaleCatalogCodes(sanitizeBuyerFacingText(product.title)).slice(0, 100);
  const salePrice = roundToTen(plan.recommendedSellingPriceKrw);
  const isKoreaOrigin =
    product.originCountry.includes('대한민국') ||
    product.originCountry.includes('한국') ||
    product.originCountry.includes('국산');

  const claimDeliveryInfo: Record<string, unknown> = {
    returnDeliveryCompanyPriorityType: 'PRIMARY',
    returnDeliveryFee: product.returnShippingFeeKrw,
    exchangeDeliveryFee: product.returnShippingFeeKrw * 2,
  };
  if (creds?.releaseAddressBookNo) {
    claimDeliveryInfo.shippingAddressId = creds.releaseAddressBookNo;
  }
  if (creds?.returnAddressBookNo) {
    claimDeliveryInfo.returnAddressId = creds.returnAddressBookNo;
  }

  const deliveryFee: Record<string, unknown> =
    plan.customerShippingFeeKrw === 0
      ? { deliveryFeeType: 'FREE' }
      : {
          deliveryFeeType: 'CONDITIONAL_FREE',
          baseFee: plan.customerShippingFeeKrw,
          freeConditionalAmount: 50000,
          deliveryFeePayType: 'PREPAID',
        };

  // Naver POST /v2/products accepts 'SALE' on creation; PRIVATE_DRAFT keeps display SUSPENSION &
  // shopping=false from creation and immediately PUTs originProduct.statusType='SUSPENSION'.
  const statusType = isPrivateDraft
    ? 'SALE'
    : product.status === 'PUBLISHED'
      ? 'SALE'
      : 'SUSPENSION';
  const channelProductDisplayStatusType = isPrivateDraft
    ? 'SUSPENSION'
    : product.status === 'PUBLISHED'
      ? 'ON'
      : 'SUSPENSION';
  const naverShoppingRegistration = !isPrivateDraft;

  const cleanModelCode = product.catalogCode.replace(/\s+/g, '') || 'MS-STD';
  const marketplaceThumbUrl = resolveMarketplaceThumbnailUrl(product.thumbnailUrl);
  const { html: naverRichHtml } = buildStoreProductRichDetail(product, {
    target: 'NAVER',
    representativeImageUrl: marketplaceThumbUrl,
  });

  const detailAttribute: Record<string, unknown> = {
    afterServiceInfo: {
      afterServiceTelephoneNumber: asPhone,
      afterServiceGuideContent: '평일 10:00~17:00 마켓스탑 고객센터 및 1:1 문의 응대',
    },
    originAreaInfo: isKoreaOrigin
      ? {
          originAreaCode: '00',
          content: '국산',
          plural: false,
        }
      : {
          originAreaCode: '03',
          content: '상세설명에 표시',
          plural: false,
        },
    productInfoProvidedNotice: {
      productInfoProvidedNoticeType: 'ETC',
      etc: {
        returnCostReason: '상품 상세정보에 별도 표기',
        noRefundReason: '상품 상세정보에 별도 표기',
        qualityAssuranceStandard: '관련 법령 및 소비자분쟁해결기준에 따름',
        compensationProcedure: '관련 법령 및 소비자분쟁해결기준에 따름',
        troubleShootingContents: '마켓스탑 고객센터 1:1 문의',
        itemName: safeTitle.slice(0, 48).trim(),
        modelName: cleanModelCode,
        certificateDetails: product.kcCertNumber ?? '해당없음',
        manufacturer: '상세페이지 표기',
        customerServicePhoneNumber: asPhoneDigits,
      },
    },
    minorPurchasable: true,
  };

  if (product.options.length > 1) {
    detailAttribute.optionInfo = {
      optionCombinationSortType: 'CREATE',
      optionCombinationGroupNames: {
        optionGroupName1: '옵션',
      },
      optionCombinations: product.options.slice(0, 20).map((o) => ({
        optionName1: sanitizeBuyerFacingText(o.optionName)
          .replace(/\*/g, 'x')
          .replace(/[\\?"<>]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 25),
        stockQuantity: Math.max(0, o.stockQty),
        price: roundToTen(Math.max(0, o.sellingDeltaKrw)) - (o.sellingDeltaKrw === 0 ? 100 : 0),
        sellerManagerCode: `${cleanModelCode}-${o.optionCode}`.replace(/\s+/g, ''),
        usable: o.active,
      })),
      useStockManagement: true,
    };
  }

  return {
    originProduct: {
      statusType,
      saleType: 'NEW',
      leafCategoryId: numericCat,
      name: safeTitle,
      detailContent: naverRichHtml,
      images: {
        representativeImage: { url: marketplaceThumbUrl },
      },
      salePrice,
      stockQuantity: Math.max(1, product.stockQty),
      deliveryInfo: {
        deliveryType: 'DELIVERY',
        deliveryAttributeType: 'NORMAL',
        deliveryCompany: 'CJGLS',
        deliveryFee,
        claimDeliveryInfo,
      },
      detailAttribute,
    },
    smartstoreChannelProduct: {
      channelProductName: safeTitle,
      storeKeepExclusiveProduct: false,
      naverShoppingRegistration,
      channelProductDisplayStatusType,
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
    options?: { publishLive?: boolean; uploadMode?: ChannelUploadMode },
  ): Promise<ChannelSyncItemResult> {
    const uploadMode: ChannelUploadMode =
      options?.uploadMode ?? (options?.publishLive ? 'LIVE_PUBLIC' : 'DRY_RUN');

    if (plan.status !== 'SYNCED') {
      const payload = buildCoupangWingProductPayload(product, plan, creds, { uploadMode });
      return {
        synced: false,
        externalProductId: null,
        externalStatus: null,
        uploadMode,
        mode: creds.mode,
        payload,
        message: `쿠팡 윙 매뉴얼/마진 규칙 차단: ${plan.blockedReasons.join(' / ')}`,
      };
    }

    const shouldCallLive =
      uploadMode !== 'DRY_RUN' &&
      creds.mode === 'LIVE' &&
      creds.enabled &&
      Boolean(creds.vendorId.trim()) &&
      Boolean(creds.accessKey.trim()) &&
      Boolean(creds.secretKey.trim());

    if (shouldCallLive) {
      const auth = {
        vendorId: creds.vendorId.trim(),
        accessKey: creds.accessKey.trim(),
        secretKey: creds.secretKey.trim(),
      };

      const [health, predicted] = await Promise.all([
        checkCoupangWingHealth(auth),
        predictCoupangCategory(auth, product.title).catch(() => ({ ok: false as const })),
      ]);

      const returnCenter =
        health.returnCenters?.find((r) => r.code === creds.returnCenterCode) ??
        health.returnCenters?.find((r) => r.usable) ??
        health.returnCenters?.[0];
      const outboundPlace =
        health.outboundPlaces?.find((o) => o.code === creds.outboundShippingPlaceCode) ??
        health.outboundPlaces?.find((o) => o.usable) ??
        health.outboundPlaces?.[0];

      const effectiveCreds: CoupangWingCredentials = {
        ...creds,
        outboundShippingPlaceCode:
          creds.outboundShippingPlaceCode || outboundPlace?.code || '',
        returnCenterCode: creds.returnCenterCode || returnCenter?.code || '',
        asContactPhone:
          creds.asContactPhone ||
          returnCenter?.companyContactNumber ||
          outboundPlace?.companyContactNumber ||
          '',
      };

      const predictedCatNum =
        predicted.ok && predicted.categoryId ? Number(predicted.categoryId) : undefined;
      const targetCatCode =
        predictedCatNum && Number.isFinite(predictedCatNum)
          ? predictedCatNum
          : Number(plan.displayCategoryCode) || 77832;

      const categoryMeta = await fetchCoupangCategoryMeta(auth, targetCatCode).catch(
        () => null,
      );

      const coupangProduct = await mirrorProductImagesForCoupang(product);
      const payload = buildCoupangWingProductPayload(coupangProduct, plan, effectiveCreds, {
        uploadMode,
        outboundPlace,
        returnCenter,
        displayCategoryCodeOverride: targetCatCode,
        categoryMeta,
      });

      // Double safety invariant: PRIVATE_DRAFT MUST NEVER request public approval
      if (uploadMode === 'PRIVATE_DRAFT') {
        payload.requested = false;
      }

      // Update-not-duplicate: if a real Coupang sellerProductId already exists and is live, PUT update it
      let syncedResult: Awaited<ReturnType<typeof createCoupangSellerProduct>>;
      let wasUpdated = false;
      const existingExtId = isRealExternalProductId('COUPANG_WING', plan.externalProductId)
        ? plan.externalProductId!.trim()
        : null;

      if (existingExtId) {
        const existingCheck = await getCoupangSellerProduct(auth, existingExtId).catch(() => null);
        if (existingCheck?.ok) {
          const updatePayload = buildCoupangSellerProductUpdatePayload(
            existingCheck.sellerProductId,
            payload,
            existingCheck.items,
          );
          if (uploadMode === 'PRIVATE_DRAFT') {
            updatePayload.requested = false;
          }
          syncedResult = await updateCoupangSellerProduct(auth, updatePayload);
          wasUpdated = true;
        } else {
          syncedResult = await createCoupangSellerProduct(auth, payload);
        }
      } else {
        syncedResult = await createCoupangSellerProduct(auth, payload);
      }

      if (!syncedResult.ok || !syncedResult.sellerProductId) {
        return {
          synced: false,
          externalProductId: existingExtId,
          externalStatus: null,
          uploadMode,
          mode: 'LIVE',
          payload,
          message: `쿠팡 윙 LIVE API ${wasUpdated ? '수정' : '등록'} 오류(${syncedResult.status}): ${syncedResult.message}`,
        };
      }

      const verified = await getCoupangSellerProduct(auth, syncedResult.sellerProductId).catch(
        () => null,
      );
      const statusName = verified?.statusName ?? (uploadMode === 'PRIVATE_DRAFT' ? '임시저장' : '심사중');

      return {
        synced: true,
        externalProductId: syncedResult.sellerProductId,
        externalProductUrl: `https://wing.coupang.com/tenants/seller-web/vendor-inventory/modify?productId=${syncedResult.sellerProductId}`,
        externalStatus: statusName,
        displayStatus: statusName,
        uploadMode,
        mode: 'LIVE',
        payload,
        message: wasUpdated
          ? uploadMode === 'PRIVATE_DRAFT'
            ? `쿠팡 윙 기존 비공개 상품 수정 완료 (중복생성 차단 · 등록상품ID ${syncedResult.sellerProductId}, 상태 ${statusName})`
            : `쿠팡 윙 기존 상품 LIVE 공개 전환·수정 완료 (중복생성 차단 · 등록상품ID ${syncedResult.sellerProductId}, 상태 ${statusName})`
          : uploadMode === 'PRIVATE_DRAFT'
            ? `쿠팡 윙 비공개 임시저장 등록 완료 (등록상품ID ${syncedResult.sellerProductId}, 상태 ${statusName}, 카테고리 ${targetCatCode})`
            : `쿠팡 윙 LIVE 상품 등록 완료 (등록상품ID ${syncedResult.sellerProductId}, 상태 ${statusName})`,
      };
    }

    const payload = buildCoupangWingProductPayload(product, plan, creds, { uploadMode });
    return {
      synced: true,
      externalProductId: plan.externalProductId ?? `CPW-${product.supplierItemNo}`,
      externalProductUrl: plan.externalProductUrl,
      externalStatus: 'DRY_RUN',
      uploadMode,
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
    options?: { publishLive?: boolean; uploadMode?: ChannelUploadMode },
  ): Promise<ChannelSyncItemResult> {
    const uploadMode: ChannelUploadMode =
      options?.uploadMode ?? (options?.publishLive ? 'LIVE_PUBLIC' : 'DRY_RUN');

    if (plan.status !== 'SYNCED') {
      const payload = buildNaverSmartStorePayload(product, plan, creds, { uploadMode });
      return {
        synced: false,
        externalProductId: null,
        externalStatus: null,
        uploadMode,
        mode: creds.mode,
        payload,
        message: `스마트스토어 규칙 차단: ${plan.blockedReasons.join(' / ')}`,
      };
    }

    const shouldCallLive =
      uploadMode !== 'DRY_RUN' &&
      creds.mode === 'LIVE' &&
      creds.enabled &&
      Boolean(creds.clientId.trim()) &&
      Boolean(creds.clientSecret.trim());

    if (shouldCallLive) {
      const summary = await fetchNaverSellerSummary({
        clientId: creds.clientId.trim(),
        clientSecret: creds.clientSecret.trim(),
      }).catch(() => null);

      const releaseAddr =
        summary?.addressBooks.find((a) => a.addressType === 'RELEASE') ??
        summary?.addressBooks[0];
      const returnAddr =
        summary?.addressBooks.find((a) => a.addressType === 'REFUND_OR_EXCHANGE') ??
        summary?.addressBooks.find((a) => a.addressBookNo !== releaseAddr?.addressBookNo) ??
        releaseAddr;

      const enrichedCreds: NaverSmartStoreCredentials = {
        ...creds,
        releaseAddressBookNo: creds.releaseAddressBookNo ?? releaseAddr?.addressBookNo,
        returnAddressBookNo: creds.returnAddressBookNo ?? returnAddr?.addressBookNo,
        asContactPhone:
          creds.asContactPhone ||
          releaseAddr?.phoneNumber1 ||
          returnAddr?.phoneNumber1 ||
          '',
      };

      const payload = buildNaverSmartStorePayload(product, plan, enrichedCreds, {
        uploadMode,
      });

      // Double safety invariant: PRIVATE_DRAFT MUST NEVER expose on SmartStore or Naver Shopping,
      // and transitions originProduct.statusType to SUSPENSION immediately after POST creation.
      if (uploadMode === 'PRIVATE_DRAFT') {
        const origin = payload.originProduct as Record<string, unknown>;
        const channel = payload.smartstoreChannelProduct as Record<string, unknown>;
        origin.statusType = 'SALE';
        channel.channelProductDisplayStatusType = 'SUSPENSION';
        channel.naverShoppingRegistration = false;
      }

      // Update-not-duplicate: if a real Naver originProductNo already exists, PUT update it instead of POST
      const naverAuth = { clientId: creds.clientId, clientSecret: creds.clientSecret };
      const existingNaverId = isRealExternalProductId('NAVER_SMARTSTORE', plan.externalProductId)
        ? plan.externalProductId!.trim()
        : null;

      const naverThumbUrl = resolveMarketplaceThumbnailUrl(product.thumbnailUrl);
      let liveRes: Awaited<ReturnType<typeof registerNaverSmartStoreProductLive>>;
      if (existingNaverId) {
        const updatedNaver = await updateNaverSmartStoreProductLive(
          naverAuth,
          existingNaverId,
          payload,
          naverThumbUrl,
          { privateDraft: uploadMode === 'PRIVATE_DRAFT' },
        );
        if (!updatedNaver.ok && updatedNaver.status === 404) {
          liveRes = await registerNaverSmartStoreProductLive(
            naverAuth,
            payload,
            naverThumbUrl,
            { privateDraft: uploadMode === 'PRIVATE_DRAFT' },
          );
        } else {
          liveRes = updatedNaver;
        }
      } else {
        liveRes = await registerNaverSmartStoreProductLive(
          naverAuth,
          payload,
          naverThumbUrl,
          { privateDraft: uploadMode === 'PRIVATE_DRAFT' },
        );
      }

      const extId =
        liveRes.originProductNo ?? liveRes.smartstoreChannelProductNo ?? existingNaverId ?? null;
      return {
        synced: liveRes.ok,
        externalProductId: extId,
        originProductNo: liveRes.originProductNo ?? existingNaverId ?? null,
        externalProductUrl: (liveRes.originProductNo ?? existingNaverId)
          ? `https://sell.smartstore.naver.com/#/products/edit/${liveRes.originProductNo ?? existingNaverId}`
          : null,
        externalStatus:
          liveRes.verifiedStatusType ?? (uploadMode === 'PRIVATE_DRAFT' ? 'SUSPENSION' : null),
        displayStatus:
          liveRes.verifiedDisplayStatus ??
          (uploadMode === 'PRIVATE_DRAFT' ? 'SUSPENSION' : null),
        uploadMode,
        mode: 'LIVE',
        payload,
        message: liveRes.message,
      };
    }

    const payload = buildNaverSmartStorePayload(product, plan, creds, { uploadMode });
    return {
      synced: true,
      externalProductId: plan.externalProductId ?? `NVS-${product.supplierItemNo}`,
      externalProductUrl: plan.externalProductUrl,
      externalStatus: 'DRY_RUN',
      uploadMode,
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

  public async pollCoupangOrders(
    creds: CoupangWingCredentials,
    hoursBack = 24,
  ): Promise<CoupangOrdersheetPollResult> {
    if (
      creds.mode !== 'LIVE' ||
      !creds.enabled ||
      !creds.vendorId.trim() ||
      !creds.accessKey.trim() ||
      !creds.secretKey.trim()
    ) {
      return {
        ok: true,
        status: 200,
        orders: [],
        message: '쿠팡 윙 SANDBOX 또는 키 미설정 상태(신규 발주서 폴링 건너뜀)',
      };
    }
    return fetchCoupangOrdersheets(
      {
        vendorId: creds.vendorId,
        accessKey: creds.accessKey,
        secretKey: creds.secretKey,
      },
      { status: 'ACCEPT', hoursBack },
    );
  }

  public async acknowledgeCoupangOrders(
    creds: CoupangWingCredentials,
    shipmentBoxIds: string[],
  ): Promise<{ ok: boolean; status: number; message: string }> {
    if (creds.mode !== 'LIVE' || !creds.enabled || !creds.accessKey.trim()) {
      return { ok: true, status: 200, message: 'SANDBOX 발주확인 모의 완료' };
    }
    return acknowledgeCoupangOrdersheets(
      {
        vendorId: creds.vendorId,
        accessKey: creds.accessKey,
        secretKey: creds.secretKey,
      },
      shipmentBoxIds,
    );
  }

  public async pushCoupangTracking(
    creds: CoupangWingCredentials,
    params: {
      shipmentBoxId: string;
      orderId: string;
      vendorItemIds: string[];
      courierName: string | null;
      trackingNumber: string;
    },
  ): Promise<{ ok: boolean; status: number; message: string }> {
    if (creds.mode !== 'LIVE' || !creds.enabled || !creds.accessKey.trim()) {
      return { ok: true, status: 200, message: 'SANDBOX 쿠팡 송장 모의 등록 완료' };
    }
    const deliveryCompanyCode = mapKoreanCourierToCoupangCode(params.courierName);
    const items = params.vendorItemIds.filter(Boolean);
    if (items.length === 0) {
      return { ok: false, status: 400, message: '쿠팡 송장 등록에 필요한 vendorItemId가 없습니다.' };
    }
    return uploadCoupangInvoices(
      {
        vendorId: creds.vendorId,
        accessKey: creds.accessKey,
        secretKey: creds.secretKey,
      },
      items.map((vendorItemId) => ({
        shipmentBoxId: params.shipmentBoxId,
        orderId: params.orderId,
        vendorItemId,
        deliveryCompanyCode,
        invoiceNumber: params.trackingNumber,
      })),
    );
  }

  public async pollNaverOrders(
    creds: NaverSmartStoreCredentials,
    hoursBack = 24,
  ): Promise<NaverOrdersPollResult> {
    if (
      creds.mode !== 'LIVE' ||
      !creds.enabled ||
      !creds.clientId.trim() ||
      !creds.clientSecret.trim()
    ) {
      return {
        ok: true,
        status: 200,
        orders: [],
        message: '네이버 스마트스토어 SANDBOX 또는 키 미설정 상태(신규 주문 폴링 건너뜀)',
      };
    }
    return fetchNaverChangedOrders(
      { clientId: creds.clientId, clientSecret: creds.clientSecret },
      { hoursBack, lastChangedType: 'PAYED' },
    );
  }

  public async confirmNaverOrders(
    creds: NaverSmartStoreCredentials,
    productOrderIds: string[],
  ): Promise<{ ok: boolean; status: number; confirmedIds: string[]; message: string }> {
    if (creds.mode !== 'LIVE' || !creds.enabled || !creds.clientId.trim()) {
      return {
        ok: true,
        status: 200,
        confirmedIds: productOrderIds,
        message: 'SANDBOX 네이버 발주확인 모의 완료',
      };
    }
    return confirmNaverProductOrders(
      { clientId: creds.clientId, clientSecret: creds.clientSecret },
      productOrderIds,
    );
  }

  public async pushLiveChannelInventoryGuard(params: {
    product: StoreProduct;
    action: 'OUT_OF_STOCK' | 'PAUSE_MARGIN' | 'REPRICE' | 'RESTOCK';
    coupangCreds: CoupangWingCredentials;
    naverCreds: NaverSmartStoreCredentials;
  }): Promise<LiveChannelGuardPushResult> {
    const { product, action, coupangCreds, naverCreds } = params;
    const wingPlan = product.channelPlans.find((c) => c.channel === 'COUPANG_WING');
    const naverPlan = product.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE');

    const result: LiveChannelGuardPushResult = {
      action,
      coupang: {
        attempted: false,
        ok: true,
        externalProductId: wingPlan?.externalProductId ?? null,
        vendorItemCount: 0,
        message: '실등록 쿠팡 상품 ID 없음 또는 SANDBOX 상태(전송 건너뜀)',
      },
      naver: {
        attempted: false,
        ok: true,
        externalProductId: naverPlan?.externalProductId ?? null,
        message: '실등록 네이버 원상품번호 없음 또는 SANDBOX 상태(전송 건너뜀)',
      },
    };

    const wingLive =
      coupangCreds.mode === 'LIVE' &&
      coupangCreds.enabled &&
      Boolean(coupangCreds.vendorId.trim()) &&
      Boolean(coupangCreds.accessKey.trim()) &&
      Boolean(coupangCreds.secretKey.trim()) &&
      isRealExternalProductId('COUPANG_WING', wingPlan?.externalProductId);

    if (wingLive && wingPlan?.externalProductId) {
      const auth = {
        vendorId: coupangCreds.vendorId.trim(),
        accessKey: coupangCreds.accessKey.trim(),
        secretKey: coupangCreds.secretKey.trim(),
      };
      result.coupang.attempted = true;
      try {
        const detail = await getCoupangSellerProduct(auth, wingPlan.externalProductId);
        if (!detail.ok) {
          result.coupang.ok = false;
          result.coupang.message = `쿠팡 상품(${wingPlan.externalProductId}) 조회 실패(${detail.status}): ${detail.message ?? '오류'}`;
        } else {
          const vids = detail.vendorItemIds ?? [];
          result.coupang.vendorItemCount = vids.length;
          if (vids.length === 0) {
            result.coupang.ok = true;
            result.coupang.message = `쿠팡 상품(${wingPlan.externalProductId}) 비공개/승인전 상태(${detail.statusName ?? '임시저장'}) — vendorItemId 미할당`;
          } else {
            const messages: string[] = [];
            let allOk = true;
            const detailItems = detail.items ?? [];
            const activeOptions = product.options.filter((o) => o.active && o.stockQty > 0);
            const optionList = activeOptions.length > 0 ? activeOptions : product.options;
            const cleanCatalogCode = product.catalogCode.replace(/\s+/g, '') || 'MS-STD';
            for (let idx = 0; idx < vids.length; idx += 1) {
              const vid = vids[idx]!;
              const detailItem = detailItems.find((it) => it.vendorItemId === vid) ?? detailItems[idx];
              const matchedOpt =
                optionList.find(
                  (o) =>
                    detailItem?.externalVendorSku &&
                    detailItem.externalVendorSku === `${cleanCatalogCode}-${o.optionCode}`.replace(/\s+/g, ''),
                ) ?? optionList[idx];
              const optDelta = matchedOpt?.sellingDeltaKrw ?? 0;
              const liveIsFreeShipping =
                String(detail.rawData?.deliveryChargeType ?? '').toUpperCase() === 'FREE';
              const freeShipCompensation =
                liveIsFreeShipping && wingPlan.customerShippingFeeKrw > 0
                  ? wingPlan.customerShippingFeeKrw
                  : 0;
              const optSalePrice = roundToTen(
                wingPlan.recommendedSellingPriceKrw + freeShipCompensation + optDelta,
              );
              const optStockQty = matchedOpt ? Math.max(0, matchedOpt.stockQty) : product.stockQty;
              if (action === 'OUT_OF_STOCK') {
                const qRes = await updateCoupangVendorItemQuantity(auth, vid, 0);
                const sRes = await stopCoupangVendorItemSale(auth, vid);
                if (!qRes.ok || !sRes.ok) allOk = false;
                messages.push(`${vid}:재고0+중지(${sRes.ok ? 'OK' : sRes.status})`);
              } else if (action === 'PAUSE_MARGIN') {
                const sRes = await stopCoupangVendorItemSale(auth, vid);
                if (!sRes.ok) allOk = false;
                messages.push(`${vid}:판매중지(${sRes.ok ? 'OK' : sRes.status})`);
              } else if (action === 'REPRICE') {
                const pRes = await updateCoupangVendorItemPrice(
                  auth,
                  vid,
                  optSalePrice,
                  true,
                );
                const qRes = await updateCoupangVendorItemQuantity(auth, vid, optStockQty);
                if (!pRes.ok || !qRes.ok) allOk = false;
                messages.push(
                  `${vid}:${optSalePrice}원(${pRes.ok ? 'OK' : pRes.status})`,
                );
              } else if (action === 'RESTOCK') {
                const qRes = await updateCoupangVendorItemQuantity(auth, vid, optStockQty);
                const rRes =
                  product.status === 'PUBLISHED'
                    ? await resumeCoupangVendorItemSale(auth, vid)
                    : { ok: true, status: 200 };
                if (!qRes.ok || !rRes.ok) allOk = false;
                messages.push(`${vid}:재고${optStockQty}+재개(${rRes.ok ? 'OK' : rRes.status})`);
              }
            }
            result.coupang.ok = allOk;
            result.coupang.message = `쿠팡 ${action} 역전송(${vids.length}옵션): ${messages.join(', ')}`;
          }
        }
      } catch (err) {
        result.coupang.ok = false;
        result.coupang.message = `쿠팡 ${action} 역전송 예외: ${err instanceof Error ? err.message : String(err)}`;
      }
    }

    const naverLive =
      naverCreds.mode === 'LIVE' &&
      naverCreds.enabled &&
      Boolean(naverCreds.clientId.trim()) &&
      Boolean(naverCreds.clientSecret.trim()) &&
      isRealExternalProductId('NAVER_SMARTSTORE', naverPlan?.externalProductId);

    if (naverLive && naverPlan?.externalProductId) {
      const auth = {
        clientId: naverCreds.clientId.trim(),
        clientSecret: naverCreds.clientSecret.trim(),
      };
      result.naver.attempted = true;
      try {
        const patch =
          action === 'OUT_OF_STOCK'
            ? {
                statusType: 'OUTOFSTOCK' as const,
                channelProductDisplayStatusType: 'SUSPENSION' as const,
                stockQuantity: 0,
              }
            : action === 'PAUSE_MARGIN'
              ? {
                  statusType: 'SUSPENSION' as const,
                  channelProductDisplayStatusType: 'SUSPENSION' as const,
                  naverShoppingRegistration: false,
                }
              : action === 'REPRICE'
                ? {
                    salePrice: naverPlan.recommendedSellingPriceKrw,
                    stockQuantity: product.stockQty,
                  }
                : product.status === 'PUBLISHED'
                  ? {
                      statusType: 'SALE' as const,
                      channelProductDisplayStatusType: 'ON' as const,
                      stockQuantity: product.stockQty,
                    }
                  : {
                      stockQuantity: product.stockQty,
                    };

        const navRes = await patchNaverOriginProductStatusAndStock(
          auth,
          naverPlan.externalProductId,
          patch,
        );
        result.naver.ok = navRes.ok;
        result.naver.message = navRes.message;
      } catch (err) {
        result.naver.ok = false;
        result.naver.message = `네이버 ${action} 역전송 예외: ${err instanceof Error ? err.message : String(err)}`;
      }
    }

    return result;
  }

  public async pushNaverTracking(
    creds: NaverSmartStoreCredentials,
    params: {
      productOrderIds: string[];
      courierName: string | null;
      trackingNumber: string;
    },
  ): Promise<{ ok: boolean; status: number; message: string }> {
    if (creds.mode !== 'LIVE' || !creds.enabled || !creds.clientId.trim()) {
      return { ok: true, status: 200, message: 'SANDBOX 네이버 송장 모의 등록 완료' };
    }
    const deliveryCompanyCode = mapKoreanCourierToNaverCode(params.courierName);
    return dispatchNaverProductOrders(
      { clientId: creds.clientId, clientSecret: creds.clientSecret },
      params.productOrderIds.filter(Boolean).map((productOrderId) => ({
        productOrderId,
        deliveryCompanyCode,
        trackingNumber: params.trackingNumber,
      })),
    );
  }
}
