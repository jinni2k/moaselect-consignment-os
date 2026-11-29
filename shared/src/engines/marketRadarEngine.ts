import {
  HIGH_CERT_RISK_KEYWORDS,
  HIGH_FRAGILITY_KEYWORDS,
  HIGH_SIZE_RETURN_KEYWORDS,
} from '../constants.js';
import type {
  BundleStrategyAnalysis,
  ImageBinaryFormat,
  MarginPolicy,
  MarketCompetitorSample,
  MarketDemandSignal,
  MarketRadarBenchmarkPreset,
  ReverseSourcingMatch,
  SupplierItemRaw,
} from '../types.js';
import { sanitizeProductTitle, screenCompliance } from './complianceEngine.js';
import { calculateMarginBreakdown } from './marginEngine.js';

export const CURATED_MARKET_BENCHMARKS: readonly MarketRadarBenchmarkPreset[] = [
  {
    id: 'bath-shelf-nodrill',
    keyword: '무타공욕실선반',
    categoryName: '수납·정리',
    medianPriceKrw: 16900,
    lower30PriceKrw: 13900,
    highPriceKrw: 29900,
    estimatedMonthlySearch: 38400,
    estimatedCompetitors: 42000,
    smeSellerRatio: 0.78,
    rationale: '전월세·1인가구 상시 수요, 2개입 세트 구성 시 객단가 2.6만~3.4만원 구간 고마진 형성.',
  },
  {
    id: 'bath-toilet-rack',
    keyword: '변기위수납선반',
    categoryName: '수납·정리',
    medianPriceKrw: 21900,
    lower30PriceKrw: 17900,
    highPriceKrw: 34900,
    estimatedMonthlySearch: 14200,
    estimatedCompetitors: 18500,
    smeSellerRatio: 0.82,
    rationale: '경쟁강도 1.3 수준 저경쟁 롱테일, 중소 판매자배송 비중 높고 비파손·비인증 품목.',
  },
  {
    id: 'gap-trolley-storage',
    keyword: '틈새수납장',
    categoryName: '수납·정리',
    medianPriceKrw: 24900,
    lower30PriceKrw: 19900,
    highPriceKrw: 45900,
    estimatedMonthlySearch: 44600,
    estimatedCompetitors: 68000,
    smeSellerRatio: 0.74,
    rationale: '주방·세탁실 공간활용 수요 안정, 슬림 3~4단 트롤리 구간 객단가와 마진 방어 우수.',
  },
  {
    id: 'drawer-divider-box',
    keyword: '서랍정리함',
    categoryName: '수납·정리',
    medianPriceKrw: 18900,
    lower30PriceKrw: 14900,
    highPriceKrw: 29900,
    estimatedMonthlySearch: 32500,
    estimatedCompetitors: 54000,
    smeSellerRatio: 0.81,
    rationale: '단품 대신 2개·4개 모듈 세트 구성 시 배송비 절감 및 쿠팡 단품 아이템위너 분리 효과 탁월.',
  },
  {
    id: 'car-trunk-organizer',
    keyword: '트렁크정리함',
    categoryName: '차량용품',
    medianPriceKrw: 27900,
    lower30PriceKrw: 22900,
    highPriceKrw: 42900,
    estimatedMonthlySearch: 41200,
    estimatedCompetitors: 58000,
    smeSellerRatio: 0.76,
    rationale: '접이식·가죽 퀄팅형 2.5만~3.5만원 주력 시세, 계절 편차 적고 파손 반품 거의 없음.',
  },
  {
    id: 'car-gap-pocket',
    keyword: '차량틈새수납포켓',
    categoryName: '차량용품',
    medianPriceKrw: 17900,
    lower30PriceKrw: 14900,
    highPriceKrw: 26900,
    estimatedMonthlySearch: 12800,
    estimatedCompetitors: 19400,
    smeSellerRatio: 0.84,
    rationale: '운전석+조수석 2개입 세트 구매 비중이 절대적이라 세트 객단가와 마진이 높음.',
  },
  {
    id: 'desk-laptop-stand',
    keyword: '노트북거치대',
    categoryName: '디지털·PC주변',
    medianPriceKrw: 22900,
    lower30PriceKrw: 17900,
    highPriceKrw: 36900,
    estimatedMonthlySearch: 48500,
    estimatedCompetitors: 71000,
    smeSellerRatio: 0.72,
    rationale: '알루미늄 회전·각도조절형 2만원대 중심, 비전기·금속 소재라 파손과 사이즈 반품 극소.',
  },
  {
    id: 'desk-monitor-stand',
    keyword: '모니터받침대',
    categoryName: '디지털·PC주변',
    medianPriceKrw: 23900,
    lower30PriceKrw: 18900,
    highPriceKrw: 35900,
    estimatedMonthlySearch: 39100,
    estimatedCompetitors: 56000,
    smeSellerRatio: 0.75,
    rationale: '서랍형·메탈형 2만원대 실거래 안정, 유리 소재 제외 시 파손 반품 리스크 최소화.',
  },
  {
    id: 'camping-folding-box',
    keyword: '캠핑폴딩박스',
    categoryName: '캠핑·아웃도어',
    medianPriceKrw: 28900,
    lower30PriceKrw: 23900,
    highPriceKrw: 44900,
    estimatedMonthlySearch: 26400,
    estimatedCompetitors: 34000,
    smeSellerRatio: 0.79,
    rationale: '우드상판 겸용 폴딩박스 2.5만~4만원대, 취미 소비 지불 의향이 높아 마진율 우수.',
  },
  {
    id: 'bath-dryer-holder',
    keyword: '무타공드라이기거치대',
    categoryName: '수납·정리',
    medianPriceKrw: 15900,
    lower30PriceKrw: 12900,
    highPriceKrw: 24900,
    estimatedMonthlySearch: 16800,
    estimatedCompetitors: 21500,
    smeSellerRatio: 0.85,
    rationale: '경쟁강도 1.28 저경쟁 롱테일, 2개입 세트(욕실+파우더룸) 구성 시 순이익 극대화.',
  },
  {
    id: 'kitchen-sink-rack',
    keyword: '싱크대정리선반',
    categoryName: '주방·생활용품',
    medianPriceKrw: 19900,
    lower30PriceKrw: 15900,
    highPriceKrw: 31900,
    estimatedMonthlySearch: 21300,
    estimatedCompetitors: 31000,
    smeSellerRatio: 0.80,
    rationale: '식품 직접 접촉이 없는 주방 수납 철제·스텐 선반으로 식약처 수입신고 리스크 없음.',
  },
  {
    id: 'home-foam-roller',
    keyword: '요가폼롤러',
    categoryName: '건강·피트니스',
    medianPriceKrw: 18900,
    lower30PriceKrw: 14900,
    highPriceKrw: 29900,
    estimatedMonthlySearch: 24700,
    estimatedCompetitors: 33000,
    smeSellerRatio: 0.77,
    rationale: '비파손 EPP·EVA 소재 중심, 경도·길이 옵션 간결해 반품률이 낮고 사계절 수요 지속.',
  },
];

const MAJOR_MALL_RE =
  /(쿠팡|신세계|롯데|현대|이마트|SSG|CJ온스타일|GS샵|홈플러스|코스트코|하이마트|삼성|LG|다이슨|공식몰|공식스토어)/i;

function roundEnding900(price: number): number {
  const rounded100 = Math.ceil(Math.max(1000, price) / 100) * 100;
  const base1000 = Math.floor(rounded100 / 1000) * 1000;
  const candidate = base1000 + 900;
  return candidate >= rounded100 ? candidate : base1000 + 1900;
}

export function stripHtmlTagsForMarket(raw: string): string {
  return raw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

export function computeCompetitorPriceStats(params: {
  keyword: string;
  categoryName: string;
  totalCompetitors: number;
  monthlySearchVolume?: number | null;
  competitors: MarketCompetitorSample[];
  source: MarketDemandSignal['source'];
}): MarketDemandSignal {
  const valid = params.competitors
    .filter((c) => Number.isFinite(c.priceKrw) && c.priceKrw >= 2000 && c.priceKrw <= 500000)
    .sort((a, b) => a.priceKrw - b.priceKrw);

  // Trim top/bottom 10% price outliers so accessory parts or overpriced listings do not skew real market price
  const trimCount = valid.length >= 10 ? Math.floor(valid.length * 0.1) : 0;
  const trimmed = trimCount > 0 ? valid.slice(trimCount, valid.length - trimCount) : valid;
  const prices = trimmed.map((c) => c.priceKrw);

  const medianPriceKrw =
    prices.length > 0 ? prices[Math.floor(prices.length * 0.5)]! : 19900;
  const lower30PriceKrw =
    prices.length > 0 ? prices[Math.floor(prices.length * 0.3)]! : 15900;
  const highPriceKrw =
    prices.length > 0 ? prices[Math.min(prices.length - 1, Math.floor(prices.length * 0.85))]! : 29900;

  const smeCount = params.competitors.filter((c) => !c.isMajorMall).length;
  const smeSellerRatio =
    params.competitors.length > 0
      ? Number((smeCount / params.competitors.length).toFixed(2))
      : 0.78;

  const brandedCount = params.competitors.filter((c) => c.brand.trim().length > 0).length;
  const brandDominanceRatio =
    params.competitors.length > 0
      ? Number((brandedCount / params.competitors.length).toFixed(2))
      : 0.3;

  const monthlySearch = params.monthlySearchVolume ?? null;
  const competitionRatio =
    monthlySearch && monthlySearch > 0
      ? Number((params.totalCompetitors / monthlySearch).toFixed(2))
      : null;

  let entryVerdict: MarketDemandSignal['entryVerdict'] = 'COMPETITIVE_OK';
  let verdictReason = `실거래 중앙가 ${medianPriceKrw.toLocaleString()}원, 중소 셀러 비중 ${Math.round(smeSellerRatio * 100)}%로 진입 가능 구간`;

  if (smeSellerRatio < 0.4 || brandDominanceRatio > 0.78) {
    entryVerdict = 'RED_OCEAN';
    verdictReason = `대형몰·공식 브랜드 편중(중소 비중 ${Math.round(smeSellerRatio * 100)}%, 브랜드율 ${Math.round(brandDominanceRatio * 100)}%)으로 위탁 진입 불리`;
  } else if (medianPriceKrw < 12000) {
    entryVerdict = 'RED_OCEAN';
    verdictReason = `실거래 중앙가(${medianPriceKrw.toLocaleString()}원)가 저단가 구간이라 단품 위탁 마진 확보 곤란(세트화 필요)`;
  } else if (
    (competitionRatio !== null && competitionRatio <= 2.5 && smeSellerRatio >= 0.65) ||
    (competitionRatio === null && smeSellerRatio >= 0.75 && medianPriceKrw >= 18000)
  ) {
    entryVerdict = 'BLUE_OCEAN';
    verdictReason = `중소 셀러 비중 ${Math.round(smeSellerRatio * 100)}%, 실거래 중앙가 ${medianPriceKrw.toLocaleString()}원${competitionRatio !== null ? `, 경쟁강도 ${competitionRatio}` : ''} 우수 니치`;
  }

  return {
    keyword: params.keyword,
    categoryName: params.categoryName,
    source: params.source,
    totalCompetitors: params.totalCompetitors,
    monthlySearchVolume: monthlySearch,
    competitionRatio,
    medianPriceKrw,
    lower30PriceKrw,
    highPriceKrw,
    smeSellerRatio,
    brandDominanceRatio,
    entryVerdict,
    verdictReason,
    topCompetitors: params.competitors.slice(0, 8),
    checkedAt: new Date().toISOString(),
  };
}

export function buildBenchmarkMarketSignal(params: {
  keyword: string;
  customMarketPriceKrw?: number;
  monthlySearchVolume?: number;
  totalCompetitors?: number;
}): MarketDemandSignal {
  const cleanKw = params.keyword.trim();
  const compactKw = cleanKw.replace(/\s+/g, '').toLowerCase();
  const matched = CURATED_MARKET_BENCHMARKS.find(
    (b) =>
      b.keyword.toLowerCase() === compactKw ||
      compactKw.includes(b.keyword.toLowerCase()) ||
      b.keyword.toLowerCase().includes(compactKw),
  );

  const isUserOverride =
    typeof params.customMarketPriceKrw === 'number' && params.customMarketPriceKrw >= 1000;
  const median = isUserOverride
    ? params.customMarketPriceKrw!
    : matched?.medianPriceKrw ?? 21900;
  const lower30 = isUserOverride
    ? roundEnding900(median * 0.85)
    : matched?.lower30PriceKrw ?? roundEnding900(median * 0.85);
  const high = isUserOverride
    ? roundEnding900(median * 1.4)
    : matched?.highPriceKrw ?? roundEnding900(median * 1.4);
  const monthlySearch = params.monthlySearchVolume ?? matched?.estimatedMonthlySearch ?? null;
  const totalComp = params.totalCompetitors ?? matched?.estimatedCompetitors ?? 35000;
  const smeRatio = matched?.smeSellerRatio ?? 0.78;
  const compRatio =
    monthlySearch && monthlySearch > 0 ? Number((totalComp / monthlySearch).toFixed(2)) : null;

  const entryVerdict: MarketDemandSignal['entryVerdict'] =
    median < 12000
      ? 'RED_OCEAN'
      : compRatio !== null && compRatio <= 2.5 && smeRatio >= 0.7
        ? 'BLUE_OCEAN'
        : 'COMPETITIVE_OK';

  return {
    keyword: cleanKw,
    categoryName: matched?.categoryName ?? '수납·정리',
    source: isUserOverride ? 'USER_BENCHMARK' : 'CURATED_BENCHMARK',
    totalCompetitors: totalComp,
    monthlySearchVolume: monthlySearch,
    competitionRatio: compRatio,
    medianPriceKrw: median,
    lower30PriceKrw: lower30,
    highPriceKrw: high,
    smeSellerRatio: smeRatio,
    brandDominanceRatio: Number((1 - smeRatio).toFixed(2)),
    entryVerdict,
    verdictReason: isUserOverride
      ? `사용자 입력 타 셀러 실거래가 ${median.toLocaleString()}원 기준 역산 적용`
      : matched
        ? matched.rationale
        : `일반 리빙·수납 시장 벤치마크 중앙가 ${median.toLocaleString()}원 적용 (네이버 쇼핑 Open API 키 등록 시 실시간 상위 40개 시세 자동 반영)`,
    topCompetitors: [],
    checkedAt: new Date().toISOString(),
  };
}

export function buildSeoOptimizedTitle(
  rawTitle: string,
  targetKeyword: string,
  bundleQty: 1 | 2 = 1,
): string {
  const cleanBase = sanitizeProductTitle(rawTitle)
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanKw = targetKeyword.trim();
  const hasKw =
    cleanKw.length >= 2 &&
    cleanBase.replace(/\s+/g, '').toLowerCase().includes(cleanKw.replace(/\s+/g, '').toLowerCase());
  const prefix = hasKw ? cleanBase : `${cleanKw} ${cleanBase}`.trim();
  const suffix = bundleQty === 2 ? ' 2개입 세트' : '';
  const combined = `${prefix}${suffix}`.replace(/\s+/g, ' ').trim();
  return combined.length > 50 ? `${combined.slice(0, 50 - suffix.length).trim()}${suffix}` : combined;
}

export function evaluateReverseSourcingMatch(params: {
  item: SupplierItemRaw;
  signal: MarketDemandSignal;
  policy: MarginPolicy;
  imageFormat: ImageBinaryFormat;
  popularityRankHa: number | null;
  rankingPosRd: number | null;
  alreadyInCatalog: boolean;
}): ReverseSourcingMatch {
  const { item, signal, policy, imageFormat, popularityRankHa, rankingPosRd, alreadyInCatalog } =
    params;
  const crossRankHit = popularityRankHa !== null && rankingPosRd !== null;
  const reasons: string[] = [];

  // Compliance & physical risk screen
  const compliance = screenCompliance(item);
  const combinedText = `${item.title} ${item.detailDescription} ${item.keywords.join(' ')}`.toLowerCase();
  const fragileHit = HIGH_FRAGILITY_KEYWORDS.find((k) => combinedText.includes(k));
  const sizeHit = HIGH_SIZE_RETURN_KEYWORDS.find((k) => combinedText.includes(k));
  const certHit = !item.kcCertNumber
    ? HIGH_CERT_RISK_KEYWORDS.find((k) => combinedText.includes(k))
    : undefined;

  // Target realistic selling price = Real competitor median price (competitive without race-to-bottom)
  const targetSinglePrice = roundEnding900(signal.medianPriceKrw);
  const singleCustomerShip =
    targetSinglePrice >= policy.freeShippingThresholdKrw ? 0 : policy.customerShippingFeeKrw;

  const cpSingle = calculateMarginBreakdown({
    sellingPriceKrw: targetSinglePrice,
    customerShippingFeeKrw: singleCustomerShip,
    supplyPriceKrw: item.supplyPriceKrw,
    supplierShippingFeeKrw: item.supplierShippingFeeKrw,
    marketReferencePriceKrw: signal.medianPriceKrw,
    taxInvoiceAvailable: item.taxInvoiceAvailable,
    categoryName: item.categoryName,
    salesChannel: 'COUPANG_WING',
    policy,
  });

  const nvSingle = calculateMarginBreakdown({
    sellingPriceKrw: targetSinglePrice,
    customerShippingFeeKrw: singleCustomerShip,
    supplyPriceKrw: item.supplyPriceKrw,
    supplierShippingFeeKrw: item.supplierShippingFeeKrw,
    marketReferencePriceKrw: signal.medianPriceKrw,
    taxInvoiceAvailable: item.taxInvoiceAvailable,
    categoryName: item.categoryName,
    salesChannel: 'NAVER_SMARTSTORE',
    policy,
  });

  const singlePassesMargin =
    cpSingle.netMarginRate >= policy.hardFloorMarginRate &&
    cpSingle.netProfitKrw >= policy.hardFloorProfitKrw &&
    nvSingle.netMarginRate >= policy.minNetMarginRate &&
    nvSingle.netProfitKrw >= policy.minNetProfitKrw;

  // 2-Pack Anti-Item-Winner Bundle analysis (saves 1x supplier shipping when canMergeShipping=true!)
  let bundle2Pack: BundleStrategyAnalysis | null = null;
  if (item.canMergeShipping && item.supplyPriceKrw <= 18000) {
    const bundleSupply = item.supplyPriceKrw * 2;
    const bundlePrice = roundEnding900(
      Math.max(signal.medianPriceKrw * 1.75, bundleSupply * 2.1),
    );
    const bundleCustShip =
      bundlePrice >= policy.freeShippingThresholdKrw ? 0 : policy.customerShippingFeeKrw;
    const cpBundle = calculateMarginBreakdown({
      sellingPriceKrw: bundlePrice,
      customerShippingFeeKrw: bundleCustShip,
      supplyPriceKrw: bundleSupply,
      supplierShippingFeeKrw: item.supplierShippingFeeKrw,
      marketReferencePriceKrw: signal.medianPriceKrw * 2,
      taxInvoiceAvailable: item.taxInvoiceAvailable,
      categoryName: item.categoryName,
      salesChannel: 'COUPANG_WING',
      policy,
    });
    const nvBundle = calculateMarginBreakdown({
      sellingPriceKrw: bundlePrice,
      customerShippingFeeKrw: bundleCustShip,
      supplyPriceKrw: bundleSupply,
      supplierShippingFeeKrw: item.supplierShippingFeeKrw,
      marketReferencePriceKrw: signal.medianPriceKrw * 2,
      taxInvoiceAvailable: item.taxInvoiceAvailable,
      categoryName: item.categoryName,
      salesChannel: 'NAVER_SMARTSTORE',
      policy,
    });
    const passesBundle =
      cpBundle.netMarginRate >= policy.minNetMarginRate &&
      cpBundle.netProfitKrw >= 6000 &&
      nvBundle.netMarginRate >= policy.minNetMarginRate &&
      nvBundle.netProfitKrw >= 6000;

    bundle2Pack = {
      bundleQty: 2,
      effectiveSupplyCostKrw: bundleSupply + item.supplierShippingFeeKrw,
      recommendedPriceKrw: bundlePrice,
      coupangNetProfitKrw: cpBundle.netProfitKrw,
      coupangNetMarginRate: cpBundle.netMarginRate,
      naverNetProfitKrw: nvBundle.netProfitKrw,
      naverNetMarginRate: nvBundle.netMarginRate,
      passesMargin: passesBundle,
    };
  }

  // Hard risk flags
  const imageBad = imageFormat === 'GIF' || imageFormat === 'WEBP';
  const logisticsBad =
    item.minOrderQty !== 1 ||
    item.stockQty < policy.minStockThreshold ||
    item.avgDispatchDays > policy.maxSupplierLeadDays ||
    !item.taxInvoiceAvailable ||
    !item.canUseImage;
  const hardRisk = !compliance.passed || Boolean(fragileHit || sizeHit || certHit) || imageBad || logisticsBad;

  if (imageBad) reasons.push(`대표이미지 포맷 부적합(${imageFormat} 자동 차단)`);
  if (!compliance.passed) reasons.push(`컴플라이언스 차단(${compliance.issues[0]?.ruleCode ?? 'BLOCK'})`);
  if (fragileHit) reasons.push(`파손 고위험 품목(${fragileHit})`);
  if (sizeHit) reasons.push(`사이즈 반품 고위험(${sizeHit})`);
  if (certHit) reasons.push(`인증 확인 필요 품목(${certHit})`);
  if (item.minOrderQty !== 1) reasons.push(`MOQ ${item.minOrderQty}개(낱개 위탁 불가)`);
  if (item.stockQty < policy.minStockThreshold) reasons.push(`안전재고 부족(${item.stockQty}개)`);
  if (item.avgDispatchDays > policy.maxSupplierLeadDays) reasons.push(`출고 지연 위험(${item.avgDispatchDays}일)`);
  if (item.options.length > 8) reasons.push(`옵션 과다(${item.options.length}종)`);

  if (crossRankHit) {
    reasons.push(`도매매 인기순 #${popularityRankHa} + 랭킹순 #${rankingPosRd} 동시 상위 검증`);
  } else if (popularityRankHa !== null) {
    reasons.push(`도매매 타 셀러 인기순 #${popularityRankHa}`);
  }
  if (item.avgDispatchDays <= 1.0 && item.stockQty >= 100) {
    reasons.push(`초고속 출고(${item.avgDispatchDays}일) 및 안전재고(${item.stockQty.toLocaleString()}개)`);
  }

  let recommendedStrategy: ReverseSourcingMatch['recommendedStrategy'] = 'SKIP';
  let overallVerdict: ReverseSourcingMatch['overallVerdict'] = 'REJECT_RED_OCEAN';

  if (hardRisk) {
    recommendedStrategy = 'SKIP';
    overallVerdict = 'REJECT_IMAGE_OR_RISK';
  } else if (singlePassesMargin && targetSinglePrice >= 15900) {
    recommendedStrategy = 'SINGLE';
    overallVerdict = 'STRONG_BUY';
    reasons.push(
      `실거래가 ${targetSinglePrice.toLocaleString()}원 기준 쿠팡 순이익 ${cpSingle.netProfitKrw.toLocaleString()}원 / 네이버 ${nvSingle.netProfitKrw.toLocaleString()}원`,
    );
  } else if (bundle2Pack?.passesMargin) {
    recommendedStrategy = 'BUNDLE_2PK';
    overallVerdict = 'BUNDLE_RECOMMENDED';
    reasons.push(
      `단품 저가경쟁 회피 -> 2개입 세트(${bundle2Pack.recommendedPriceKrw.toLocaleString()}원) 구성 시 쿠팡 순이익 ${bundle2Pack.coupangNetProfitKrw.toLocaleString()}원 / 네이버 ${bundle2Pack.naverNetProfitKrw.toLocaleString()}원`,
    );
  } else if (cpSingle.netProfitKrw >= 2500 || nvSingle.netProfitKrw >= 3500) {
    recommendedStrategy = 'SKIP';
    overallVerdict = 'WATCH';
    reasons.push(
      `실거래가(${targetSinglePrice.toLocaleString()}원) 기준 마진 경계선(쿠팡 ${cpSingle.netProfitKrw.toLocaleString()}원 / 네이버 ${nvSingle.netProfitKrw.toLocaleString()}원)`,
    );
  } else {
    recommendedStrategy = 'SKIP';
    overallVerdict = 'REJECT_RED_OCEAN';
    reasons.push(
      `타 셀러 실거래가(${targetSinglePrice.toLocaleString()}원) 대비 원가 과다(쿠팡 순이익 ${cpSingle.netProfitKrw.toLocaleString()}원 -> 역마진·레드오션 탈락)`,
    );
  }

  // Composite score (0~100)
  let score = 40;
  if (overallVerdict === 'STRONG_BUY') score += 32;
  else if (overallVerdict === 'BUNDLE_RECOMMENDED') score += 28;
  else if (overallVerdict === 'WATCH') score += 12;
  else score -= 25;

  if (crossRankHit) score += 14;
  else if (popularityRankHa !== null && popularityRankHa <= 10) score += 8;
  if (item.avgDispatchDays <= 0.8) score += 6;
  if (item.stockQty >= 500) score += 5;
  if (item.options.length >= 1 && item.options.length <= 5) score += 4;
  if (imageFormat === 'JPEG' || imageFormat === 'PNG') score += 4;
  if (signal.entryVerdict === 'BLUE_OCEAN') score += 5;
  if (signal.entryVerdict === 'RED_OCEAN') score -= 12;
  if (item.options.length > 8) score -= 8;

  const overallScore = Math.max(0, Math.min(100, Math.round(score)));
  const seoSuggestedTitle = buildSeoOptimizedTitle(
    item.title,
    signal.keyword,
    recommendedStrategy === 'BUNDLE_2PK' ? 2 : 1,
  );

  return {
    supplierItemNo: item.supplierItemNo,
    title: sanitizeProductTitle(item.title),
    seoSuggestedTitle,
    categoryName: item.categoryName,
    supplyPriceKrw: item.supplyPriceKrw,
    supplierShippingFeeKrw: item.supplierShippingFeeKrw,
    stockQty: item.stockQty,
    avgDispatchDays: item.avgDispatchDays,
    canMergeShipping: item.canMergeShipping,
    optionCount: item.options.length,
    originCountry: item.originCountry,
    supplierName: item.supplierName,
    thumbnailUrl: item.thumbnailUrl,
    sourceUrl: item.sourceUrl,
    imageFormat,
    popularityRankHa,
    rankingPosRd,
    crossRankHit,
    realMarketPriceKrw: targetSinglePrice,
    singleUnit: {
      targetSellingPriceKrw: targetSinglePrice,
      coupangNetProfitKrw: cpSingle.netProfitKrw,
      coupangNetMarginRate: cpSingle.netMarginRate,
      naverNetProfitKrw: nvSingle.netProfitKrw,
      naverNetMarginRate: nvSingle.netMarginRate,
      passesMargin: singlePassesMargin,
    },
    bundle2Pack,
    recommendedStrategy,
    overallVerdict,
    overallScore,
    reasons: reasons.slice(0, 6),
    alreadyInCatalog,
  };
}

export interface ParsedMarketCsvRow {
  keyword: string;
  monthlySearchVolume?: number;
  totalCompetitors?: number;
  customMarketPriceKrw?: number;
}

/**
 * Parses CSV or tab-separated market research rows exported from
 * ItemScout, PandaRank, BlackKiwi, or manual Naver/Coupang checks.
 * Format: keyword[, monthlySearchVolume[, totalCompetitors[, realMarketPriceKrw]]]
 */
export function parseMarketResearchCsv(csvText: string): ParsedMarketCsvRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const out: ParsedMarketCsvRow[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const cols = line
      .split(/[,\t]/)
      .map((c) => c.replace(/^["']|["']$/g, '').trim());
    const kw = cols[0] ?? '';
    if (!kw || /^(키워드|keyword|상품명|검색어)$/i.test(kw)) continue;
    if (seen.has(kw.toLowerCase())) continue;
    seen.add(kw.toLowerCase());

    const parseNum = (v?: string): number | undefined => {
      if (!v) return undefined;
      const n = Number(v.replace(/[^\d.]/g, ''));
      return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
    };

    out.push({
      keyword: kw.slice(0, 80),
      monthlySearchVolume: parseNum(cols[1]),
      totalCompetitors: parseNum(cols[2]),
      customMarketPriceKrw: parseNum(cols[3]),
    });
    if (out.length >= 10) break;
  }

  return out;
}

export function isMajorRetailMall(mallName: string): boolean {
  return MAJOR_MALL_RE.test(mallName);
}
