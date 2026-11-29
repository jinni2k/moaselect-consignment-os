import {
  ALL_SALES_CHANNELS,
  CHANNEL_FEE_PROFILES,
  COUPANG_DISPLAY_CATEGORY_CODES,
  HIGH_CERT_RISK_KEYWORDS,
  HIGH_FRAGILITY_KEYWORDS,
  HIGH_SIZE_RETURN_KEYWORDS,
  IMPORTED_FOOD_CONTACT_KEYWORDS,
  KC_EMC_RISK_KEYWORDS,
  NAVER_LEAF_CATEGORY_IDS,
  getChannelCommissionRate,
} from '../constants.js';
import { auditItemAgainstChannelManual } from '../manuals/sellerManuals.js';
import type {
  ChannelListingPlan,
  ChannelRegistrationState,
  GateCheckResult,
  MarginPolicy,
  MerchandisingGrade,
  MerchandisingProfile,
  PlatformIntegrationConfig,
  ProductStatus,
  SalesChannel,
  ScoreBreakdown,
  SelectionEvaluation,
  StoreProduct,
  SupplierDirectoryEntry,
  SupplierItemRaw,
  SupplierSource,
} from '../types.js';
import { screenCompliance } from './complianceEngine.js';
import { solveBestShippingAndPrice } from './marginEngine.js';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function analyzeMerchandisingProfile(params: {
  item: SupplierItemRaw;
  sellingPriceKrw: number;
  netMarginRate: number;
  netProfitKrw: number;
  marketPriceRatio: number;
  channelPlans: ChannelListingPlan[];
  totalScore: number;
}): { profile: MerchandisingProfile; riskPenalty: number; sweetSpotBonus: number } {
  const { item, sellingPriceKrw, netMarginRate, netProfitKrw, marketPriceRatio, channelPlans } = params;
  const combined = `${item.title} ${item.detailDescription} ${item.keywords.join(' ')}`.toLowerCase();
  const strengths: string[] = [];
  const risks: string[] = [];
  let riskPenalty = 0;
  let sweetSpotBonus = 0;

  // 1. Price sweet-spot analysis (15,900 ~ 69,900 KRW ideal for impulse conversion + return cushion)
  let priceSweetSpot: MerchandisingProfile['priceSweetSpot'] = 'OPTIMAL';
  if (sellingPriceKrw < 15900) {
    priceSweetSpot = 'LOW_TICKET';
    risks.push(`저객단가(${sellingPriceKrw.toLocaleString()}원)로 반품 1건 발생 시 마진 잠식이 크다`);
    riskPenalty += 4;
  } else if (sellingPriceKrw > 69900) {
    priceSweetSpot = 'HIGH_TICKET';
    risks.push(`고객단가(${sellingPriceKrw.toLocaleString()}원) 구간으로 상세페이지 신뢰와 후기 보강이 필요하다`);
    riskPenalty += 2;
  } else {
    strengths.push('객단가 스위트스팟(1.6만~7만원)');
    sweetSpotBonus += 3;
  }

  // 2. Fragility, Size-fit, Imported Food-Contact MFDS, KC EMC, and Uncertified High-Risk Detection
  const fragileHit = HIGH_FRAGILITY_KEYWORDS.find((kw) => combined.includes(kw));
  const sizeHit = HIGH_SIZE_RETURN_KEYWORDS.find((kw) => combined.includes(kw));
  const certRiskHit = !item.kcCertNumber
    ? HIGH_CERT_RISK_KEYWORDS.find((kw) => combined.includes(kw))
    : undefined;
  const isDomesticOrigin = /대한민국|한국|국산|국내산/.test(String(item.originCountry ?? ''));
  const titleAndKeywordsLower = `${item.title} ${item.keywords.join(' ')}`.toLowerCase();
  const foodContactRiskHit = !isDomesticOrigin
    ? IMPORTED_FOOD_CONTACT_KEYWORDS.find((kw) => titleAndKeywordsLower.includes(kw))
    : undefined;
  const emcRiskHit = !item.kcCertNumber
    ? KC_EMC_RISK_KEYWORDS.find((kw) => titleAndKeywordsLower.includes(kw))
    : undefined;

  if (fragileHit) {
    risks.push(`파손 고위험 품목("${fragileHit}")으로 배송 파손 클레임 주의가 필요하다`);
    riskPenalty += 8;
  }
  if (sizeHit) {
    risks.push(`사이즈·핏 반품 고위험("${sizeHit}")으로 교환·반품률 상승 우려가 있다`);
    riskPenalty += 7;
  }
  if (certRiskHit) {
    risks.push(`인증 확인 필요 품목("${certRiskHit}")으로 KC·생활화학·전파법 서류 재확인이 필수다`);
    riskPenalty += 9;
  }
  if (foodContactRiskHit) {
    risks.push(
      `수입산 식품접촉용기("${foodContactRiskHit}")로 식약처 수입신고필증 및 한글표시사항 확인이 필요하다`,
    );
    riskPenalty += 8;
  }
  if (emcRiskHit) {
    risks.push(
      `전자파·전원 부품 의심 품목("${emcRiskHit}")으로 KC 전자파 적합등록 여부 확인이 필요하다`,
    );
    riskPenalty += 7;
  }

  // 3. Option complexity & price delta guard (11st / Coupang >50% option delta rule)
  if (item.options.length > 15) {
    risks.push(`옵션 과다(${item.options.length}개)로 품절 동기화 리스크가 높다`);
    riskPenalty += 3;
  } else if (item.options.length >= 1 && item.options.length <= 8) {
    strengths.push(`옵션 구성 간결(${item.options.length}종)`);
  }
  const hasExcessiveOptDelta = item.options.some(
    (o) => Math.abs(o.priceDeltaKrw * 1.45) > sellingPriceKrw * 0.5,
  );
  if (hasExcessiveOptDelta) {
    risks.push('옵션 추가금이 판매가의 50%를 초과해 오픈마켓 등록 거절 위험이 있다');
    riskPenalty += 5;
  }

  // 4. Positive merchandising signals
  if (netMarginRate >= 0.3 && netProfitKrw >= 7000) {
    strengths.push(`고마진 ${(netMarginRate * 100).toFixed(1)}% (${netProfitKrw.toLocaleString()}원)`);
  }
  if (item.avgDispatchDays <= 1.2) {
    strengths.push(`당일·익일 초고속 출고(${item.avgDispatchDays}일)`);
  }
  if (item.stockQty >= 100) {
    strengths.push(`안전재고 충분(${item.stockQty.toLocaleString()}개)`);
  }
  if (marketPriceRatio <= 0.96) {
    strengths.push('시중가 대비 가격우위(아이템위너 안전권)');
  }
  const syncedChannelCount = channelPlans.filter((cp) => cp.status === 'SYNCED').length;
  if (syncedChannelCount >= 6) {
    strengths.push(`멀티채널 ${syncedChannelCount}/7 동시 적합`);
  } else if (syncedChannelCount < 4) {
    risks.push(`등록 가능 채널 제한(${syncedChannelCount}/7)`);
    riskPenalty += 4;
  }
  if (!fragileHit && !sizeHit && !certRiskHit && !foodContactRiskHit && !emcRiskHit) {
    strengths.push('비파손·비사이즈 저반품 안전군');
  }

  const returnRiskLevel: MerchandisingProfile['returnRiskLevel'] =
    fragileHit || sizeHit || certRiskHit || foodContactRiskHit || emcRiskHit || item.supplierReturnRate > 0.08
      ? 'HIGH'
      : risks.length > 0 || item.supplierReturnRate > 0.04
        ? 'MEDIUM'
        : 'LOW';

  const adjustedScore = clamp(params.totalScore + sweetSpotBonus - riskPenalty, 0, 100);
  const grade: MerchandisingGrade =
    adjustedScore >= 86
      ? 'S'
      : adjustedScore >= 76
        ? 'A'
        : adjustedScore >= 68
          ? 'B'
          : adjustedScore >= 58
            ? 'C'
            : 'D';

  const sourcingTip =
    grade === 'S'
      ? '주력 위닝 후보 상품이다. 쿠팡 윙·스마트스토어 우선 등록과 상세 썸네일 최적화를 권장한다.'
      : grade === 'A'
        ? '마진과 반품 안전성이 우수한 주력 적합 상품이다. 7채널 동시 전개에 적합하다.'
        : grade === 'B'
          ? '기준 통과 상품이다. 옵션 재고 및 시중 최저가 추이를 주기적으로 모니터링한다.'
          : risks[0] ?? '수익성 또는 반품 리스크 보완 후 등록을 검토한다.';

  return {
    profile: {
      grade,
      priceSweetSpot,
      returnRiskLevel,
      syncedChannelCount,
      strengths: strengths.slice(0, 5),
      risks: risks.slice(0, 4),
      sourcingTip,
    },
    riskPenalty,
    sweetSpotBonus,
  };
}

export function summarizeProductMerchandising(product: StoreProduct): MerchandisingProfile {
  if (product.merchandising) {
    return product.merchandising;
  }
  const marketRatio =
    product.marketReferencePriceKrw > 0
      ? product.sellingPriceKrw / product.marketReferencePriceKrw
      : 1;
  const pseudoItem: SupplierItemRaw = {
    supplierSource: product.supplierSource,
    supplierItemNo: product.supplierItemNo,
    market: product.market,
    title: product.title,
    categoryCode: product.categoryCode,
    categoryName: product.categoryName,
    supplyPriceKrw: product.supplyPriceKrw,
    marketReferencePriceKrw: product.marketReferencePriceKrw,
    minOrderQty: 1,
    stockQty: product.stockQty,
    canUseImage: true,
    taxInvoiceAvailable: product.taxInvoiceAvailable,
    kcCertRequired: Boolean(product.kcCertNumber),
    kcCertNumber: product.kcCertNumber,
    originCountry: product.originCountry,
    shippingType: product.supplierShippingFeeKrw === 0 ? 'FREE' : 'PAID',
    supplierShippingFeeKrw: product.supplierShippingFeeKrw,
    canMergeShipping: product.canMergeShipping,
    remoteAreaShippingFeeKrw: product.remoteAreaShippingFeeKrw,
    returnShippingFeeKrw: product.returnShippingFeeKrw,
    supplierId: product.supplierId,
    supplierName: product.supplierName,
    supplierGrade: (['PLATINUM', 'GOLD', 'SILVER', 'BASIC'].includes(product.supplierGrade)
      ? product.supplierGrade
      : 'GOLD') as SupplierItemRaw['supplierGrade'],
    avgDispatchDays: product.avgDispatchDays,
    supplierReturnRate: product.supplierReturnRate,
    demandScore: 84,
    thumbnailUrl: product.thumbnailUrl,
    imageUrls: product.imageUrls,
    detailDescription: product.description,
    options: product.options.map((o) => ({
      optionCode: o.optionCode,
      optionName: o.optionName,
      priceDeltaKrw: o.supplyDeltaKrw,
      stockQty: o.stockQty,
      active: o.active,
    })),
    keywords: product.keywords,
    sourceUrl: product.sourceUrl,
    fetchedAt: product.lastSyncedAt,
  };
  return analyzeMerchandisingProfile({
    item: pseudoItem,
    sellingPriceKrw: product.sellingPriceKrw,
    netMarginRate: product.netMarginRate,
    netProfitKrw: product.netProfitKrw,
    marketPriceRatio: marketRatio,
    channelPlans: product.channelPlans,
    totalScore: product.selectionScore,
  }).profile;
}

export function buildChannelListingPlans(
  item: SupplierItemRaw,
  policy: MarginPolicy,
  compliancePassed: boolean,
  config: {
    coupangOutboundCode?: string;
    coupangReturnCenterCode?: string;
  } = {},
): ChannelListingPlan[] {
  const channels: readonly SalesChannel[] = ALL_SALES_CHANNELS;

  return channels.map((channel) => {
    const profile = CHANNEL_FEE_PROFILES[channel];
    const solved = solveBestShippingAndPrice({
      supplyPriceKrw: item.supplyPriceKrw,
      supplierShippingFeeKrw: item.supplierShippingFeeKrw,
      marketReferencePriceKrw: item.marketReferencePriceKrw,
      taxInvoiceAvailable: item.taxInvoiceAvailable,
      categoryName: item.categoryName,
      salesChannel: channel,
      policy,
    });

    const manualChecks = auditItemAgainstChannelManual(item, channel, config);
    const failedManual = manualChecks.filter((c) => !c.passed);
    const blockedReasons: string[] = [];

    if (!compliancePassed) {
      blockedReasons.push('법규·지식재산권·KC인증 컴플라이언스 탈락');
    }
    if (!solved.margin.isMarginSafe && solved.margin.breachReason) {
      blockedReasons.push(solved.margin.breachReason);
    }
    for (const check of failedManual) {
      blockedReasons.push(`[${check.ruleId}] ${check.detail}`);
    }

    const itemWinnerRisk: ChannelListingPlan['itemWinnerRisk'] =
      solved.margin.marketPriceRatio <= 0.98
        ? 'SAFE'
        : solved.margin.marketPriceRatio <= policy.maxMarketPriceRatio
          ? 'WATCH'
          : 'UNCOMPETITIVE';

    let status: ChannelListingPlan['status'] = 'SYNCED';
    if (item.stockQty <= 0) {
      status = 'OUT_OF_STOCK';
    } else if (!compliancePassed || failedManual.length > 0) {
      status = 'BLOCKED_MANUAL_RULE';
    } else if (!solved.margin.isMarginSafe) {
      status = 'BLOCKED_MARGIN';
    }

    const displayCategoryCode =
      channel === 'COUPANG_WING'
        ? (COUPANG_DISPLAY_CATEGORY_CODES[item.categoryName] ?? '77832')
        : channel === 'NAVER_SMARTSTORE'
          ? (NAVER_LEAF_CATEGORY_IDS[item.categoryName] ?? '50004540')
          : item.categoryCode;

    const isOwnMall = channel === 'OWN_MALL';

    return {
      channel,
      channelLabel: profile.label,
      status,
      // Never fabricate synthetic external marketplace IDs or URLs before an actual live upload succeeds.
      externalProductId: isOwnMall && status === 'SYNCED' ? `OWN-${item.supplierItemNo}` : null,
      externalProductUrl: isOwnMall && status === 'SYNCED' ? `/product/${item.supplierItemNo}` : null,
      apiConnected: isOwnMall,
      liveRegistered: false,
      registrationState:
        status !== 'SYNCED'
          ? 'BLOCKED'
          : isOwnMall
            ? 'ELIGIBLE_NOT_UPLOADED'
            : 'CHANNEL_NOT_CONNECTED',
      displayCategoryCode,
      recommendedSellingPriceKrw: solved.sellingPriceKrw,
      customerShippingFeeKrw: solved.customerShippingFeeKrw,
      commissionRate: getChannelCommissionRate(channel, item.categoryName),
      shippingCommissionRate: profile.shippingCommissionRate,
      estimatedNetProfitKrw: solved.margin.netProfitKrw,
      estimatedNetMarginRate: solved.margin.netMarginRate,
      settlementLockupDays: solved.margin.settlementLockupDays,
      itemWinnerRisk,
      manualChecks,
      blockedReasons,
    };
  });
}

const SYNTHETIC_EXTERNAL_ID_PATTERN = /^(CPW|NVS|11S|ESM|KKO|LON)-/i;

export function isRealExternalProductId(
  channel: SalesChannel,
  externalProductId: string | null | undefined,
): boolean {
  const trimmed = (externalProductId ?? '').trim();
  if (!trimmed) return false;
  if (channel === 'OWN_MALL') return true;
  if (trimmed === 'DRY_RUN') return false;
  return !SYNTHETIC_EXTERNAL_ID_PATTERN.test(trimmed);
}

export function preserveRealExternalChannelIds(
  nextPlans: ChannelListingPlan[],
  previousPlans?: readonly ChannelListingPlan[] | null,
): ChannelListingPlan[] {
  if (!previousPlans || previousPlans.length === 0) {
    return nextPlans;
  }
  const prevByChannel = new Map<SalesChannel, ChannelListingPlan>();
  for (const prev of previousPlans) {
    prevByChannel.set(prev.channel, prev);
  }
  return nextPlans.map((plan) => {
    if (plan.channel === 'OWN_MALL') return plan;
    if (isRealExternalProductId(plan.channel, plan.externalProductId)) return plan;
    const prev = prevByChannel.get(plan.channel);
    if (prev && isRealExternalProductId(plan.channel, prev.externalProductId)) {
      return {
        ...plan,
        externalProductId: prev.externalProductId,
        externalProductUrl: prev.externalProductUrl ?? plan.externalProductUrl,
        liveRegistered: true,
      };
    }
    return plan;
  });
}

export function isSalesChannelApiConnected(
  channel: SalesChannel,
  config: PlatformIntegrationConfig,
): boolean {
  switch (channel) {
    case 'OWN_MALL':
      return true;
    case 'COUPANG_WING':
      return Boolean(
        config.coupangWingEnabled &&
          config.coupangAccessKeyConfigured &&
          config.coupangVendorId?.trim(),
      );
    case 'NAVER_SMARTSTORE':
      return Boolean(config.naverSmartStoreEnabled && config.naverClientIdConfigured);
    case 'ELEVEN_ST':
      return Boolean(config.elevenStEnabled && config.elevenStApiKeyConfigured);
    case 'GMARKET_AUCTION':
      return Boolean(
        config.gmarketAuctionEnabled && config.esmApiKeyConfigured && config.esmMasterId?.trim(),
      );
    case 'KAKAO_TALKSTORE':
      return Boolean(
        config.kakaoTalkStoreEnabled &&
          config.kakaoApiKeyConfigured &&
          config.kakaoSellerId?.trim(),
      );
    case 'LOTTE_ON':
      return Boolean(
        config.lotteOnEnabled && config.lotteOnApiKeyConfigured && config.lotteOnSellerId?.trim(),
      );
    default:
      return false;
  }
}

export function isSupplierSourceConfigured(
  source: SupplierSource,
  config: PlatformIntegrationConfig,
): boolean {
  switch (source) {
    case 'DOMEGGOOK':
      return Boolean(config.apiKeyConfigured);
    case 'OWNERCLAN':
      return Boolean(config.ownerclanEnabled && config.ownerclanTokenConfigured);
    case 'ONCHANNEL':
      return Boolean(config.onchannelEnabled && config.onchannelApiKeyConfigured);
    case 'DOMETOPIA':
      return Boolean(config.dometopiaEnabled && config.dometopiaApiKeyConfigured);
    case 'ZENTRADE':
      return Boolean(config.zentradeEnabled && config.zentradeApiKeyConfigured);
    default:
      return false;
  }
}

export function resolveSupplierDirectoryWithConfig(
  baseSuppliers: readonly SupplierDirectoryEntry[],
  config: PlatformIntegrationConfig,
  phantomIncidents?: ReadonlyMap<SupplierSource, number>,
): SupplierDirectoryEntry[] {
  return baseSuppliers.map((entry) => {
    const incidents = phantomIncidents?.get(entry.source) ?? entry.phantomStockoutIncidents ?? 0;

    if (entry.source === 'DOMEGGOOK') {
      if (!config.apiKeyConfigured) {
        return {
          ...entry,
          connected: false,
          connectionState: 'NOT_CONNECTED',
          connectionMessage: '도매꾹 Open API 키 미등록 (API 통합 설정에서 키 등록 필요)',
          phantomStockoutIncidents: incidents,
        };
      }
      if (config.domeggookPrivateApiApproved) {
        return {
          ...entry,
          connected: true,
          connectionState: 'LIVE_CONNECTED',
          connectionMessage: 'Open API 상품조회 + Private API 자동발주·이머니 실연동 완료',
          phantomStockoutIncidents: incidents,
        };
      }
      return {
        ...entry,
        connected: true,
        connectionState: 'PARTIAL_APPROVAL_PENDING',
        connectionMessage:
          'Open API 상품·재고 실연동 완료 (Private API 자동발주·이머니 조회는 도매꾹 승인 대기)',
        phantomStockoutIncidents: incidents,
      };
    }

    const enabledMap: Record<Exclude<SupplierSource, 'DOMEGGOOK'>, boolean> = {
      OWNERCLAN: Boolean(config.ownerclanEnabled),
      ONCHANNEL: Boolean(config.onchannelEnabled),
      DOMETOPIA: Boolean(config.dometopiaEnabled),
      ZENTRADE: Boolean(config.zentradeEnabled),
    };
    const keyConfiguredMap: Record<Exclude<SupplierSource, 'DOMEGGOOK'>, boolean> = {
      OWNERCLAN: Boolean(config.ownerclanTokenConfigured),
      ONCHANNEL: Boolean(config.onchannelApiKeyConfigured),
      DOMETOPIA: Boolean(config.dometopiaApiKeyConfigured),
      ZENTRADE: Boolean(config.zentradeApiKeyConfigured),
    };

    const isEnabled = enabledMap[entry.source];
    const hasKey = keyConfiguredMap[entry.source];

    if (isEnabled && hasKey) {
      return {
        ...entry,
        connected: true,
        connectionState: 'CONFIGURED_UNVERIFIED',
        connectionMessage: 'API 키 등록·활성화됨 (API 통합 설정에서 실시간 연결 점검 가능)',
        phantomStockoutIncidents: incidents,
      };
    }

    if (hasKey && !isEnabled) {
      return {
        ...entry,
        connected: false,
        connectionState: 'NOT_CONNECTED',
        connectionMessage: 'API 키는 저장되었으나 연동 사용 스위치가 꺼져 있음',
        phantomStockoutIncidents: incidents,
      };
    }

    return {
      ...entry,
      connected: false,
      connectionState: 'NOT_CONNECTED',
      connectionMessage: 'API 계정·키 미등록 (API 통합 설정 탭에서 직접 등록 가능)',
      phantomStockoutIncidents: incidents,
    };
  });
}

export function enrichChannelListingPlanTruth(
  plan: ChannelListingPlan,
  config: PlatformIntegrationConfig,
  productStatus: ProductStatus,
): ChannelListingPlan {
  const apiConnected = isSalesChannelApiConnected(plan.channel, config);
  const isOwnMall = plan.channel === 'OWN_MALL';
  const hasRealId = isRealExternalProductId(plan.channel, plan.externalProductId);
  const liveRegistered = isOwnMall
    ? productStatus === 'PUBLISHED' && plan.status === 'SYNCED'
    : hasRealId;

  let registrationState: ChannelRegistrationState;
  if (plan.status !== 'SYNCED') {
    registrationState = 'BLOCKED';
  } else if (isOwnMall) {
    registrationState = productStatus === 'PUBLISHED' ? 'LIVE_PUBLISHED' : 'LIVE_PRIVATE_DRAFT';
  } else if (liveRegistered) {
    registrationState = productStatus === 'PUBLISHED' ? 'LIVE_PUBLISHED' : 'LIVE_PRIVATE_DRAFT';
  } else if (apiConnected) {
    registrationState = 'ELIGIBLE_NOT_UPLOADED';
  } else {
    registrationState = 'CHANNEL_NOT_CONNECTED';
  }

  return {
    ...plan,
    channelLabel: CHANNEL_FEE_PROFILES[plan.channel]?.label ?? plan.channelLabel,
    externalProductId: isOwnMall || hasRealId ? plan.externalProductId : null,
    externalProductUrl: isOwnMall || hasRealId ? plan.externalProductUrl : null,
    apiConnected,
    liveRegistered,
    registrationState,
  };
}

export function buildPublicChannelBadges(
  product: StoreProduct,
  config: PlatformIntegrationConfig,
): Array<{
  channel: SalesChannel;
  label: string;
  priceKrw: number;
  url: string | null;
}> {
  if (product.status !== 'PUBLISHED') {
    return [];
  }
  return product.channelPlans
    .map((cp) => enrichChannelListingPlanTruth(cp, config, product.status))
    .filter((cp) => {
      if (cp.channel === 'OWN_MALL') return cp.status === 'SYNCED';
      return cp.liveRegistered === true && cp.apiConnected === true && cp.status === 'SYNCED';
    })
    .map((cp) => ({
      channel: cp.channel,
      label: CHANNEL_FEE_PROFILES[cp.channel]?.label ?? cp.channelLabel,
      priceKrw: cp.recommendedSellingPriceKrw,
      url: cp.externalProductUrl,
    }));
}

export function evaluateSupplierItem(
  item: SupplierItemRaw,
  policy: MarginPolicy,
  config: {
    coupangOutboundCode?: string;
    coupangReturnCenterCode?: string;
  } = {},
): SelectionEvaluation {
  const gateResults: GateCheckResult[] = [];

  // Gate 1: Consignment Eligibility (minimum supply price >= 5,000 KRW filters ultra-cheap trinkets where shipping > cost)
  const moqOk = item.minOrderQty === 1;
  const stockOk = item.stockQty >= policy.minStockThreshold;
  const minSupplyOk = item.supplyPriceKrw >= 5000;
  const gate1Ok = moqOk && stockOk && minSupplyOk && item.canUseImage && item.taxInvoiceAvailable;
  gateResults.push({
    gate: 'CONSIGNMENT_ELIGIBILITY',
    passed: gate1Ok,
    code: gate1Ok
      ? 'ELIGIBLE'
      : !moqOk
        ? 'MOQ_GT_ONE'
        : !minSupplyOk
          ? 'LOW_UNIT_SUPPLY_PRICE'
          : !stockOk
            ? 'LOW_STOCK'
            : 'RIGHTS_OR_TAX_FAIL',
    message: gate1Ok
      ? `낱개 위탁 가능(MOQ=1), 도매가 ${item.supplyPriceKrw.toLocaleString()}원, 재고 ${item.stockQty}개, 이미지 허용 및 세금계산서 발행 가능`
      : `위탁 부적격(MOQ=${item.minOrderQty}, 도매가=${item.supplyPriceKrw.toLocaleString()}원, 재고=${item.stockQty}, 이미지허용=${String(item.canUseImage)}, 세금계산서=${String(item.taxInvoiceAvailable)})`,
  });

  // Gate 2: Legal, IP, KC Compliance
  const compliance = screenCompliance(item);
  gateResults.push({
    gate: 'COMPLIANCE_AND_IP',
    passed: compliance.passed,
    code: compliance.passed ? 'COMPLIANT' : (compliance.issues[0]?.ruleCode ?? 'COMPLIANCE_BLOCK'),
    message: compliance.passed
      ? '금지어·지식재산권·KC인증 전 항목 통과'
      : compliance.issues.map((i) => i.message).join(' / '),
  });

  // Gate 3: Supplier Reliability
  const leadOk = item.avgDispatchDays <= policy.maxSupplierLeadDays;
  const returnOk = item.supplierReturnRate <= policy.maxReturnRateThreshold;
  const gate3Ok = leadOk && returnOk;
  gateResults.push({
    gate: 'SUPPLIER_RELIABILITY',
    passed: gate3Ok,
    code: gate3Ok ? 'RELIABLE_SUPPLIER' : !leadOk ? 'SLOW_DISPATCH' : 'HIGH_RETURN_RATE',
    message: gate3Ok
      ? `공급사 ${item.supplierName} (${item.supplierGrade}, 평균출고 ${item.avgDispatchDays}일, 반품률 ${(item.supplierReturnRate * 100).toFixed(1)}%)`
      : `공급사 리스크 초과(평균출고 ${item.avgDispatchDays}일, 반품률 ${(item.supplierReturnRate * 100).toFixed(1)}%)`,
  });

  // Gate 4: Precision Margin & Market Competitiveness (Primary store channel OWN_MALL)
  const solvedOwn = solveBestShippingAndPrice({
    supplyPriceKrw: item.supplyPriceKrw,
    supplierShippingFeeKrw: item.supplierShippingFeeKrw,
    marketReferencePriceKrw: item.marketReferencePriceKrw,
    taxInvoiceAvailable: item.taxInvoiceAvailable,
    categoryName: item.categoryName,
    salesChannel: 'OWN_MALL',
    policy,
  });

  const gate4Ok = solvedOwn.margin.isMarginSafe;
  gateResults.push({
    gate: 'MARGIN_AND_COMPETITIVENESS',
    passed: gate4Ok,
    code: gate4Ok ? 'MARGIN_VERIFIED' : 'MARGIN_OR_MARKET_BREACH',
    message: gate4Ok
      ? `권장가 ${solvedOwn.sellingPriceKrw.toLocaleString()}원, 실질 순이익 ${solvedOwn.margin.netProfitKrw.toLocaleString()}원 (${(solvedOwn.margin.netMarginRate * 100).toFixed(1)}%), 시중가 대비 ${(solvedOwn.margin.marketPriceRatio * 100).toFixed(1)}%`
      : (solvedOwn.margin.breachReason ?? '마진 또는 시중가 경쟁력 기준 미달'),
  });

  // Multi-channel plans (OWN_MALL, COUPANG_WING, NAVER_SMARTSTORE)
  const channelPlans = buildChannelListingPlans(item, policy, compliance.passed, config);

  // Gate 5: Weighted Profitability Score (0 ~ 100)
  const marginRateScore = clamp(
    Math.round((solvedOwn.margin.netMarginRate / 0.35) * 30),
    0,
    30,
  );
  const absoluteProfitScore = clamp(
    Math.round((solvedOwn.margin.netProfitKrw / 15000) * 25),
    0,
    25,
  );
  const priceCompetitivenessScore = clamp(
    Math.round(((1.12 - solvedOwn.margin.marketPriceRatio) / 0.25) * 15),
    0,
    15,
  );
  const gradeBonus =
    item.supplierGrade === 'PLATINUM'
      ? 15
      : item.supplierGrade === 'GOLD'
        ? 12
        : item.supplierGrade === 'SILVER'
          ? 9
          : 6;
  const supplierReliabilityScore = clamp(
    Math.round(gradeBonus - item.supplierReturnRate * 40 - Math.max(0, item.avgDispatchDays - 1) * 2),
    0,
    15,
  );
  const demandScore = clamp(Math.round((item.demandScore / 100) * 10), 0, 10);
  const shippingScore = clamp(
    (item.supplierShippingFeeKrw === 0 ? 3 : item.supplierShippingFeeKrw <= 3000 ? 2 : 1) +
      (item.canMergeShipping ? 2 : 0),
    0,
    5,
  );

  const scoreBreakdown: ScoreBreakdown = {
    marginRateScore,
    absoluteProfitScore,
    priceCompetitivenessScore,
    supplierReliabilityScore,
    demandScore,
    shippingScore,
  };

  const rawTotalScore =
    marginRateScore +
    absoluteProfitScore +
    priceCompetitivenessScore +
    supplierReliabilityScore +
    demandScore +
    shippingScore;

  const { profile: merchandising, riskPenalty, sweetSpotBonus } = analyzeMerchandisingProfile({
    item,
    sellingPriceKrw: solvedOwn.sellingPriceKrw,
    netMarginRate: solvedOwn.margin.netMarginRate,
    netProfitKrw: solvedOwn.margin.netProfitKrw,
    marketPriceRatio: solvedOwn.margin.marketPriceRatio,
    channelPlans,
    totalScore: rawTotalScore,
  });

  const totalScore = clamp(rawTotalScore + sweetSpotBonus - riskPenalty, 0, 100);

  const scorePassed = totalScore >= 68;
  gateResults.push({
    gate: 'PROFITABILITY_SCORE',
    passed: scorePassed,
    code: scorePassed ? 'HIGH_SCORE' : 'LOW_SCORE',
    message: `종합 MD 수익성·리스크 점수 ${totalScore}/100점 [${merchandising.grade}등급] (합격 기준 68점 이상${riskPenalty > 0 ? `, 리스크 감점 -${riskPenalty}` : ''})`,
  });

  const hardGatesPassed = gate1Ok && compliance.passed && gate3Ok && gate4Ok;

  let verdict: SelectionEvaluation['verdict'] = 'REJECTED';
  if (hardGatesPassed && totalScore >= 68) {
    verdict = policy.autoPublishPassingItems ? 'PUBLISHED' : 'REVIEW_QUEUE';
  } else if (hardGatesPassed && totalScore >= 55) {
    verdict = 'REVIEW_QUEUE';
  }

  return {
    verdict,
    totalScore,
    scoreBreakdown,
    merchandising,
    gateResults,
    compliance,
    recommendedSellingPriceKrw: solvedOwn.sellingPriceKrw,
    margin: solvedOwn.margin,
    channelPlans,
    evaluatedAt: new Date().toISOString(),
  };
}
