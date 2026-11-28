import {
  ALL_SALES_CHANNELS,
  CHANNEL_FEE_PROFILES,
  COUPANG_DISPLAY_CATEGORY_CODES,
  NAVER_LEAF_CATEGORY_IDS,
  getChannelCommissionRate,
} from '../constants.js';
import { auditItemAgainstChannelManual } from '../manuals/sellerManuals.js';
import type {
  ChannelListingPlan,
  GateCheckResult,
  MarginPolicy,
  SalesChannel,
  ScoreBreakdown,
  SelectionEvaluation,
  SupplierItemRaw,
} from '../types.js';
import { screenCompliance } from './complianceEngine.js';
import { solveBestShippingAndPrice } from './marginEngine.js';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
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

    const prefixMap: Record<SalesChannel, string> = {
      OWN_MALL: 'OWN',
      COUPANG_WING: 'CPW',
      NAVER_SMARTSTORE: 'NVS',
      ELEVEN_ST: '11S',
      GMARKET_AUCTION: 'ESM',
      KAKAO_TALKSTORE: 'KKO',
      LOTTE_ON: 'LON',
    };

    const urlMap: Record<SalesChannel, string> = {
      OWN_MALL: `/product/${item.supplierItemNo}`,
      COUPANG_WING: `https://wing.coupang.com/tenants/seller-web/vendor-inventory/modify?productId=${item.supplierItemNo}`,
      NAVER_SMARTSTORE: `https://sell.smartstore.naver.com/#/products/origin-list?q=${item.supplierItemNo}`,
      ELEVEN_ST: `https://soffice.11st.co.kr/product/ProductList.tmall?prdNo=${item.supplierItemNo}`,
      GMARKET_AUCTION: `https://www.esmplus.com/Home/Home?itemNo=${item.supplierItemNo}`,
      KAKAO_TALKSTORE: `https://store-sell.kakao.com/products?q=${item.supplierItemNo}`,
      LOTTE_ON: `https://store.lotteon.com/cm/main/index_SO.wsp?itemNo=${item.supplierItemNo}`,
    };

    return {
      channel,
      channelLabel: profile.label,
      status,
      externalProductId:
        status === 'SYNCED' ? `${prefixMap[channel]}-${item.supplierItemNo}` : null,
      externalProductUrl: status === 'SYNCED' ? urlMap[channel] : null,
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

export function evaluateSupplierItem(
  item: SupplierItemRaw,
  policy: MarginPolicy,
  config: {
    coupangOutboundCode?: string;
    coupangReturnCenterCode?: string;
  } = {},
): SelectionEvaluation {
  const gateResults: GateCheckResult[] = [];

  // Gate 1: Consignment Eligibility (includes minimum supply price >= 4,000 KRW to filter 500 KRW bolts/trinkets where shipping > cost)
  const moqOk = item.minOrderQty === 1;
  const stockOk = item.stockQty >= policy.minStockThreshold;
  const minSupplyOk = item.supplyPriceKrw >= 4000;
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

  const totalScore =
    marginRateScore +
    absoluteProfitScore +
    priceCompetitivenessScore +
    supplierReliabilityScore +
    demandScore +
    shippingScore;

  const scorePassed = totalScore >= 68;
  gateResults.push({
    gate: 'PROFITABILITY_SCORE',
    passed: scorePassed,
    code: scorePassed ? 'HIGH_SCORE' : 'LOW_SCORE',
    message: `종합 수익성 점수 ${totalScore}/100점 (합격 기준 68점 이상)`,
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
    gateResults,
    compliance,
    recommendedSellingPriceKrw: solvedOwn.sellingPriceKrw,
    margin: solvedOwn.margin,
    channelPlans,
    evaluatedAt: new Date().toISOString(),
  };
}
