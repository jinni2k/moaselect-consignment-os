import crypto from 'node:crypto';
import {
  NAVER_LEAF_CATEGORY_IDS,
  buildStoreProductRichDetail,
  normalizeBuyerOriginCountry,
  sanitizeBuyerFacingText,
  type AdapterMode,
  type ChannelListingPlan,
  type ChannelUploadMode,
  type StoreProduct,
} from '../../../shared/src/index.js';
import {
  checkNaverCommerceHealth,
  confirmNaverProductOrders,
  dispatchNaverProductOrders,
  fetchNaverChangedOrders,
  fetchNaverSellerSummary,
  mapKoreanCourierToNaverCode,
  registerNaverSmartStoreProductLive,
  type NaverCommerceHealthResult,
  type NaverOrdersPollResult,
} from './naverCommerceApi.js';
import {
  acknowledgeCoupangOrdersheets,
  buildCoupangWingHmacAuthorization,
  checkCoupangWingHealth,
  createCoupangSellerProduct,
  fetchCoupangCategoryMeta,
  fetchCoupangOrdersheets,
  getCoupangSellerProduct,
  mapKoreanCourierToCoupangCode,
  predictCoupangCategory,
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
      const unit = attr.basicUnit && attr.basicUnit !== '없음' ? attr.basicUnit : (attr.usableUnits[0] ?? '개');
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
  const safeTitle = product.title.slice(0, 100);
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

  const { html: coupangRichHtml } = buildStoreProductRichDetail(product, {
    target: 'COUPANG',
    representativeImageUrl: product.thumbnailUrl,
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
        searchTags: product.keywords.map((k) => sanitizeBuyerFacingText(k)).filter(Boolean).slice(0, 10),
        attributes: buildCoupangItemAttributes(opt.optionName, idx, options?.categoryMeta),
        certifications,
        images: [
          {
            imageOrder: 0,
            imageType: 'REPRESENTATION',
            vendorPath: product.thumbnailUrl,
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
  const numericCat = /^\d{6,12}$/.test(plan.displayCategoryCode)
    ? plan.displayCategoryCode
    : (NAVER_LEAF_CATEGORY_IDS[product.categoryName] ?? '50004540');
  const asPhone = creds?.asContactPhone?.trim() || process.env.SELLER_CS_PHONE?.trim() || '';
  const asPhoneDigits = asPhone.replace(/\D/g, '') || asPhone;
  const safeTitle = product.title.slice(0, 100);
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
  const { html: naverRichHtml } = buildStoreProductRichDetail(product, {
    target: 'NAVER',
    representativeImageUrl: product.thumbnailUrl,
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
        itemName: safeTitle,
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
        optionName1: sanitizeBuyerFacingText(o.optionName).slice(0, 25),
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
        representativeImage: { url: product.thumbnailUrl },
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

      const payload = buildCoupangWingProductPayload(product, plan, effectiveCreds, {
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

      const created = await createCoupangSellerProduct(auth, payload);
      if (!created.ok || !created.sellerProductId) {
        return {
          synced: false,
          externalProductId: null,
          externalStatus: null,
          uploadMode,
          mode: 'LIVE',
          payload,
          message: `쿠팡 윙 LIVE API 응답 오류(${created.status}): ${created.message}`,
        };
      }

      const verified = await getCoupangSellerProduct(auth, created.sellerProductId).catch(
        () => null,
      );
      const statusName = verified?.statusName ?? (uploadMode === 'PRIVATE_DRAFT' ? '임시저장' : '심사중');

      return {
        synced: true,
        externalProductId: created.sellerProductId,
        externalProductUrl: `https://wing.coupang.com/tenants/seller-web/vendor-inventory/modify?productId=${created.sellerProductId}`,
        externalStatus: statusName,
        displayStatus: statusName,
        uploadMode,
        mode: 'LIVE',
        payload,
        message:
          uploadMode === 'PRIVATE_DRAFT'
            ? `쿠팡 윙 비공개 임시저장 등록 완료 (등록상품ID ${created.sellerProductId}, 상태 ${statusName}, 카테고리 ${targetCatCode})`
            : `쿠팡 윙 LIVE 상품 등록 완료 (등록상품ID ${created.sellerProductId}, 상태 ${statusName})`,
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

      const liveRes = await registerNaverSmartStoreProductLive(
        { clientId: creds.clientId, clientSecret: creds.clientSecret },
        payload,
        product.thumbnailUrl,
        { privateDraft: uploadMode === 'PRIVATE_DRAFT' },
      );
      const extId =
        liveRes.smartstoreChannelProductNo ?? liveRes.originProductNo ?? null;
      return {
        synced: liveRes.ok,
        externalProductId: extId,
        originProductNo: liveRes.originProductNo ?? null,
        externalProductUrl: liveRes.originProductNo
          ? `https://sell.smartstore.naver.com/#/products/edit/${liveRes.originProductNo}`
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
