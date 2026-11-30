import {
  CATEGORY_RETURN_RESERVE_RATES,
  CHANNEL_FEE_PROFILES,
  getChannelCommissionRate,
} from '../constants.js';
import type {
  MarginBreakdown,
  MarginInput,
  MarginPolicy,
  PsychologicalEnding,
  SalesChannel,
} from '../types.js';

function roundWon(value: number): number {
  return Math.round(value);
}

export function applyPsychologicalEnding(
  rawPriceKrw: number,
  ending: PsychologicalEnding,
): number {
  const ceil100 = Math.ceil(rawPriceKrw / 100) * 100;
  if (ending === 'NONE') {
    return Math.ceil(rawPriceKrw);
  }
  if (ending === 'ROUND_100') {
    return ceil100;
  }
  // END_900: always round UP to the next price ending in 900 (e.g., 19,100 -> 19,900; 19,900 -> 19,900)
  const baseThousand = Math.floor(ceil100 / 1000) * 1000;
  const candidate = baseThousand + 900;
  return candidate >= ceil100 ? candidate : baseThousand + 1900;
}

function getEffectiveRates(
  channel: SalesChannel,
  policy: MarginPolicy,
  categoryName?: string,
  channelFeeRateOverride?: number,
  shippingCommissionRateOverride?: number,
  pgFeeRateOverride?: number,
): {
  effectivePgRateOnTotal: number;
  effectiveChannelRateOnGoods: number;
  effectiveShippingCommissionRate: number;
  returnReserveRate: number;
  marketingRate: number;
  settlementLockupDays: number;
} {
  const profile = CHANNEL_FEE_PROFILES[channel];

  // Own mall charges PG fee (VAT exclusive * 1.1) + optional channel fee.
  // Coupang Wing charges category commission (VAT exclusive * 1.1) on goods + 3.3% (VAT inclusive) on paid customer shipping.
  // Naver SmartStore charges 5.63% (VAT inclusive) on goods + 3.63% (VAT inclusive) on paid customer shipping.
  const baseChannelRate =
    channelFeeRateOverride ??
    (channel === 'OWN_MALL'
      ? policy.channelFeeRate
      : getChannelCommissionRate(channel, categoryName));

  const effectiveChannelRateOnGoods =
    channel === 'NAVER_SMARTSTORE' || channel === 'KAKAO_TALKSTORE'
      ? baseChannelRate
      : baseChannelRate * 1.1;

  const effectivePgRateOnTotal = profile.pgFeeIncludedInChannelFee
    ? 0
    : (pgFeeRateOverride ?? policy.pgFeeRate) * 1.1;

  const effectiveShippingCommissionRate =
    shippingCommissionRateOverride ?? profile.shippingCommissionRate;

  const returnReserveRate =
    (categoryName ? CATEGORY_RETURN_RESERVE_RATES[categoryName] : undefined) ??
    policy.returnReserveRate;

  const marketingRate = policy.marketingAllowanceRate;
  const settlementLockupDays =
    profile.autoConfirmDaysAfterDelivery + profile.settlementDaysAfterConfirm;

  return {
    effectivePgRateOnTotal,
    effectiveChannelRateOnGoods,
    effectiveShippingCommissionRate,
    returnReserveRate,
    marketingRate,
    settlementLockupDays,
  };
}

function computeLinearProfitParams(params: {
  supplyPriceKrw: number;
  supplierShippingFeeKrw: number;
  customerShippingFeeKrw: number;
  taxInvoiceAvailable: boolean;
  channel: SalesChannel;
  policy: MarginPolicy;
  categoryName?: string;
  channelFeeRateOverride?: number;
  shippingCommissionRateOverride?: number;
  pgFeeRateOverride?: number;
}): { netSlope: number; constantNet: number } {
  const directCost = params.supplyPriceKrw + params.supplierShippingFeeKrw;
  const S = params.customerShippingFeeKrw;
  const rates = getEffectiveRates(
    params.channel,
    params.policy,
    params.categoryName,
    params.channelFeeRateOverride,
    params.shippingCommissionRateOverride,
    params.pgFeeRateOverride,
  );

  const vatFactor = params.policy.taxRegime === 'GENERAL' ? 1 / 11 : 0.015;
  const feeVatCreditFactor = params.policy.taxRegime === 'GENERAL' ? 1 / 11 : 0;

  const pg = rates.effectivePgRateOnTotal;
  const ch = rates.effectiveChannelRateOnGoods;
  const shipComm = rates.effectiveShippingCommissionRate;
  const ret = rates.returnReserveRate;
  const mkt = rates.marketingRate;

  const varCostPerP =
    pg +
    ch +
    ret +
    mkt +
    vatFactor -
    feeVatCreditFactor * (pg + ch + mkt);

  const shipVarCost =
    (pg + shipComm + ret + mkt + vatFactor - feeVatCreditFactor * (pg + shipComm + mkt)) * S;
  const supplyVatCredit =
    params.policy.taxRegime === 'GENERAL'
      ? params.taxInvoiceAvailable
        ? directCost / 11
        : 0
      : params.taxInvoiceAvailable
        ? directCost * 0.005
        : 0;

  return {
    netSlope: Math.max(0.05, 1 - varCostPerP),
    constantNet: S - shipVarCost - directCost + supplyVatCredit,
  };
}

export function calculateMarginBreakdown(input: MarginInput): MarginBreakdown {
  const channel: SalesChannel = input.salesChannel ?? 'OWN_MALL';
  const { policy } = input;
  const sellingPriceKrw = Math.max(0, roundWon(input.sellingPriceKrw));
  const customerShippingFeeKrw = Math.max(0, roundWon(input.customerShippingFeeKrw));
  const totalRevenueKrw = sellingPriceKrw + customerShippingFeeKrw;
  const supplyPriceKrw = Math.max(0, roundWon(input.supplyPriceKrw));
  const supplierShippingFeeKrw = Math.max(0, roundWon(input.supplierShippingFeeKrw));
  const directCostKrw = supplyPriceKrw + supplierShippingFeeKrw;

  const rates = getEffectiveRates(
    channel,
    policy,
    input.categoryName,
    input.channelFeeRateOverride,
    input.shippingCommissionRateOverride,
    input.pgFeeRateOverride,
  );

  const pgFeeKrw = roundWon(totalRevenueKrw * rates.effectivePgRateOnTotal);
  const channelFeeKrw = roundWon(sellingPriceKrw * rates.effectiveChannelRateOnGoods);
  const shippingCommissionFeeKrw = roundWon(
    customerShippingFeeKrw * rates.effectiveShippingCommissionRate,
  );
  const returnReserveKrw = roundWon(totalRevenueKrw * rates.returnReserveRate);
  const marketingAllowanceKrw = roundWon(totalRevenueKrw * rates.marketingRate);

  let vatOutputKrw = 0;
  let vatInputKrw = 0;

  if (policy.taxRegime === 'GENERAL') {
    vatOutputKrw = roundWon(totalRevenueKrw / 11);
    const deductibleSupply = input.taxInvoiceAvailable ? directCostKrw : 0;
    const deductibleFees =
      pgFeeKrw + channelFeeKrw + shippingCommissionFeeKrw + marketingAllowanceKrw;
    vatInputKrw = roundWon((deductibleSupply + deductibleFees) / 11);
  } else {
    vatOutputKrw = roundWon(totalRevenueKrw * 0.1 * 0.15);
    vatInputKrw = input.taxInvoiceAvailable ? roundWon(directCostKrw * 0.005) : 0;
  }

  const vatPayableKrw = Math.max(0, vatOutputKrw - vatInputKrw);
  const totalCostKrw =
    directCostKrw +
    pgFeeKrw +
    channelFeeKrw +
    shippingCommissionFeeKrw +
    vatPayableKrw +
    returnReserveKrw +
    marketingAllowanceKrw;

  const netProfitKrw = totalRevenueKrw - totalCostKrw;
  const netMarginRate = totalRevenueKrw > 0 ? netProfitKrw / totalRevenueKrw : 0;
  const roiOnDirectCost = directCostKrw > 0 ? netProfitKrw / directCostKrw : 0;

  const { netSlope, constantNet } = computeLinearProfitParams({
    supplyPriceKrw,
    supplierShippingFeeKrw,
    customerShippingFeeKrw,
    taxInvoiceAvailable: input.taxInvoiceAvailable,
    channel,
    policy,
    categoryName: input.categoryName,
    channelFeeRateOverride: input.channelFeeRateOverride,
    shippingCommissionRateOverride: input.shippingCommissionRateOverride,
    pgFeeRateOverride: input.pgFeeRateOverride,
  });
  const breakEvenSellingPriceKrw = Math.max(0, Math.ceil(-constantNet / netSlope));

  const marketRefTotal = Math.max(1, input.marketReferencePriceKrw);
  const marketPriceRatio = Number((sellingPriceKrw / marketRefTotal).toFixed(4));

  const isAboveHardFloor =
    netMarginRate >= policy.hardFloorMarginRate &&
    netProfitKrw >= policy.hardFloorProfitKrw;

  let breachReason: string | null = null;
  if (!input.taxInvoiceAvailable && policy.taxRegime === 'GENERAL') {
    breachReason = '세금계산서 미발행 공급사(매입세액 불공제)';
  } else if (netMarginRate < policy.hardFloorMarginRate) {
    breachReason = `순마진율(${(netMarginRate * 100).toFixed(1)}%)이 절대 하한선(${(policy.hardFloorMarginRate * 100).toFixed(1)}%) 미만`;
  } else if (netProfitKrw < policy.hardFloorProfitKrw) {
    breachReason = `건당 순이익(${netProfitKrw.toLocaleString()}원)이 절대 하한선(${policy.hardFloorProfitKrw.toLocaleString()}원) 미만`;
  } else if (netMarginRate < policy.minNetMarginRate) {
    breachReason = `순마진율(${(netMarginRate * 100).toFixed(1)}%)이 목표 최소 기준(${(policy.minNetMarginRate * 100).toFixed(1)}%) 미만`;
  } else if (netProfitKrw < policy.minNetProfitKrw) {
    breachReason = `건당 순이익(${netProfitKrw.toLocaleString()}원)이 최소 이익 기준(${policy.minNetProfitKrw.toLocaleString()}원) 미만`;
  } else if (marketPriceRatio > policy.maxMarketPriceRatio) {
    breachReason = `시중가 대비 비율(${(marketPriceRatio * 100).toFixed(1)}%)이 허용 상한(${(policy.maxMarketPriceRatio * 100).toFixed(1)}%) 초과`;
  }

  const isMarginSafe =
    breachReason === null &&
    netMarginRate >= policy.minNetMarginRate &&
    netProfitKrw >= policy.minNetProfitKrw &&
    marketPriceRatio <= policy.maxMarketPriceRatio;

  return {
    salesChannel: channel,
    sellingPriceKrw,
    customerShippingFeeKrw,
    totalRevenueKrw,
    supplyPriceKrw,
    supplierShippingFeeKrw,
    directCostKrw,
    pgFeeKrw,
    channelFeeKrw,
    shippingCommissionFeeKrw,
    vatOutputKrw,
    vatInputKrw,
    vatPayableKrw,
    returnReserveKrw,
    marketingAllowanceKrw,
    totalCostKrw,
    netProfitKrw,
    netMarginRate: Number(netMarginRate.toFixed(4)),
    roiOnDirectCost: Number(roiOnDirectCost.toFixed(4)),
    breakEvenSellingPriceKrw,
    marketPriceRatio,
    settlementLockupDays: rates.settlementLockupDays,
    isMarginSafe,
    isAboveHardFloor,
    breachReason,
  };
}

export interface SolvePriceParams {
  supplyPriceKrw: number;
  supplierShippingFeeKrw: number;
  customerShippingFeeKrw: number;
  taxInvoiceAvailable: boolean;
  categoryName?: string;
  salesChannel?: SalesChannel;
  policy: MarginPolicy;
  targetMarginRate?: number;
  minProfitKrw?: number;
  ending?: PsychologicalEnding;
  channelFeeRateOverride?: number;
}

export function solvePriceForTarget(params: SolvePriceParams): number {
  const channel: SalesChannel = params.salesChannel ?? 'OWN_MALL';
  const { policy } = params;
  const targetMarginRate = params.targetMarginRate ?? policy.targetNetMarginRate;
  const minProfitKrw = params.minProfitKrw ?? policy.minNetProfitKrw;
  const ending = params.ending ?? policy.psychologicalEnding;

  const S = params.customerShippingFeeKrw;
  const { netSlope, constantNet } = computeLinearProfitParams({
    supplyPriceKrw: params.supplyPriceKrw,
    supplierShippingFeeKrw: params.supplierShippingFeeKrw,
    customerShippingFeeKrw: S,
    taxInvoiceAvailable: params.taxInvoiceAvailable,
    channel,
    policy,
    categoryName: params.categoryName,
    channelFeeRateOverride: params.channelFeeRateOverride,
  });

  const denomMargin = Math.max(0.05, netSlope - targetMarginRate);
  const priceForMargin = (targetMarginRate * S - constantNet) / denomMargin;
  const priceForProfit = (minProfitKrw - constantNet) / netSlope;

  const rawMinPrice = Math.max(params.supplyPriceKrw + 500, priceForMargin, priceForProfit);
  let candidate = applyPsychologicalEnding(rawMinPrice, ending);

  // Verify discrete rounding meets both constraints; nudge up if needed
  const step = ending === 'NONE' ? 10 : ending === 'ROUND_100' ? 100 : 1000;
  for (let i = 0; i < 15; i += 1) {
    const check = calculateMarginBreakdown({
      sellingPriceKrw: candidate,
      customerShippingFeeKrw: S,
      supplyPriceKrw: params.supplyPriceKrw,
      supplierShippingFeeKrw: params.supplierShippingFeeKrw,
      marketReferencePriceKrw: candidate,
      taxInvoiceAvailable: params.taxInvoiceAvailable,
      categoryName: params.categoryName,
      salesChannel: channel,
      channelFeeRateOverride: params.channelFeeRateOverride,
      policy,
    });
    if (check.netMarginRate >= targetMarginRate && check.netProfitKrw >= minProfitKrw) {
      break;
    }
    candidate += step;
  }

  return candidate;
}

export function applyCompetitiveCeilingEnding(
  maxPriceKrw: number,
  ending: PsychologicalEnding,
): number {
  const floor100 = Math.floor(Math.max(100, maxPriceKrw) / 100) * 100;
  if (ending === 'NONE') {
    return Math.floor(Math.max(100, maxPriceKrw));
  }
  if (ending === 'ROUND_100') {
    return floor100;
  }
  // END_900: largest ...900 price <= maxPriceKrw (e.g., 32,480 -> 31,900; 53,830 -> 52,900)
  const baseThousand = Math.floor(floor100 / 1000) * 1000;
  const candidate = baseThousand + 900;
  if (candidate <= floor100) {
    return candidate;
  }
  return Math.max(900, baseThousand - 100);
}

export function solveBestShippingAndPrice(params: {
  supplyPriceKrw: number;
  supplierShippingFeeKrw: number;
  marketReferencePriceKrw: number;
  taxInvoiceAvailable: boolean;
  categoryName?: string;
  salesChannel: SalesChannel;
  policy: MarginPolicy;
  channelFeeRateOverride?: number;
}): {
  sellingPriceKrw: number;
  customerShippingFeeKrw: number;
  margin: MarginBreakdown;
} {
  const paidShippingPrice = solvePriceForTarget({
    supplyPriceKrw: params.supplyPriceKrw,
    supplierShippingFeeKrw: params.supplierShippingFeeKrw,
    customerShippingFeeKrw: params.policy.customerShippingFeeKrw,
    taxInvoiceAvailable: params.taxInvoiceAvailable,
    categoryName: params.categoryName,
    salesChannel: params.salesChannel,
    policy: params.policy,
    channelFeeRateOverride: params.channelFeeRateOverride,
  });

  const freeShippingNearThreshold = Math.max(
    0,
    params.policy.freeShippingThresholdKrw -
      (params.policy.psychologicalEnding === 'END_900' ? 100 : 0),
  );
  const effectiveCustomerShipping =
    paidShippingPrice >= params.policy.freeShippingThresholdKrw ||
    (params.supplierShippingFeeKrw === 0 &&
      paidShippingPrice + params.policy.customerShippingFeeKrw >=
        freeShippingNearThreshold)
      ? 0
      : params.policy.customerShippingFeeKrw;

  let finalPrice =
    effectiveCustomerShipping === 0
      ? solvePriceForTarget({
          supplyPriceKrw: params.supplyPriceKrw,
          supplierShippingFeeKrw: params.supplierShippingFeeKrw,
          customerShippingFeeKrw: 0,
          taxInvoiceAvailable: params.taxInvoiceAvailable,
          categoryName: params.categoryName,
          salesChannel: params.salesChannel,
          policy: params.policy,
          channelFeeRateOverride: params.channelFeeRateOverride,
        })
      : paidShippingPrice;

  let margin = calculateMarginBreakdown({
    sellingPriceKrw: finalPrice,
    customerShippingFeeKrw: effectiveCustomerShipping,
    supplyPriceKrw: params.supplyPriceKrw,
    supplierShippingFeeKrw: params.supplierShippingFeeKrw,
    marketReferencePriceKrw: params.marketReferencePriceKrw,
    taxInvoiceAvailable: params.taxInvoiceAvailable,
    categoryName: params.categoryName,
    salesChannel: params.salesChannel,
    channelFeeRateOverride: params.channelFeeRateOverride,
    policy: params.policy,
  });

  // Competitive step-down: if target margin pushes price above real market price,
  // try stepping down to beat/match marketReferencePriceKrw while still clearing minNetMarginRate & minNetProfitKrw.
  if (
    params.marketReferencePriceKrw > 0 &&
    finalPrice > params.marketReferencePriceKrw
  ) {
    const minSafePrice = solvePriceForTarget({
      supplyPriceKrw: params.supplyPriceKrw,
      supplierShippingFeeKrw: params.supplierShippingFeeKrw,
      customerShippingFeeKrw: effectiveCustomerShipping,
      taxInvoiceAvailable: params.taxInvoiceAvailable,
      categoryName: params.categoryName,
      salesChannel: params.salesChannel,
      policy: params.policy,
      targetMarginRate: params.policy.minNetMarginRate,
      minProfitKrw: params.policy.minNetProfitKrw,
      channelFeeRateOverride: params.channelFeeRateOverride,
    });
    const maxAllowedMarket = Math.floor(
      params.marketReferencePriceKrw * params.policy.maxMarketPriceRatio,
    );
    if (minSafePrice <= maxAllowedMarket) {
      const underWinner = applyCompetitiveCeilingEnding(
        params.marketReferencePriceKrw,
        params.policy.psychologicalEnding,
      );
      const competitivePrice = Math.max(
        minSafePrice,
        Math.min(finalPrice, underWinner >= minSafePrice ? underWinner : minSafePrice),
      );
      const competitiveMargin = calculateMarginBreakdown({
        sellingPriceKrw: competitivePrice,
        customerShippingFeeKrw: effectiveCustomerShipping,
        supplyPriceKrw: params.supplyPriceKrw,
        supplierShippingFeeKrw: params.supplierShippingFeeKrw,
        marketReferencePriceKrw: params.marketReferencePriceKrw,
        taxInvoiceAvailable: params.taxInvoiceAvailable,
        categoryName: params.categoryName,
        salesChannel: params.salesChannel,
        channelFeeRateOverride: params.channelFeeRateOverride,
        policy: params.policy,
      });
      if (competitiveMargin.isMarginSafe) {
        finalPrice = competitivePrice;
        margin = competitiveMargin;
      }
    }
  }

  return {
    sellingPriceKrw: finalPrice,
    customerShippingFeeKrw: effectiveCustomerShipping,
    margin,
  };
}

export function compareMultiChannelMargins(params: {
  supplyPriceKrw: number;
  supplierShippingFeeKrw: number;
  marketReferencePriceKrw: number;
  taxInvoiceAvailable: boolean;
  categoryName?: string;
  policy: MarginPolicy;
}): Record<SalesChannel, { sellingPriceKrw: number; customerShippingFeeKrw: number; margin: MarginBreakdown }> {
  return {
    OWN_MALL: solveBestShippingAndPrice({ ...params, salesChannel: 'OWN_MALL' }),
    COUPANG_WING: solveBestShippingAndPrice({ ...params, salesChannel: 'COUPANG_WING' }),
    NAVER_SMARTSTORE: solveBestShippingAndPrice({ ...params, salesChannel: 'NAVER_SMARTSTORE' }),
    ELEVEN_ST: solveBestShippingAndPrice({ ...params, salesChannel: 'ELEVEN_ST' }),
    GMARKET_AUCTION: solveBestShippingAndPrice({ ...params, salesChannel: 'GMARKET_AUCTION' }),
    KAKAO_TALKSTORE: solveBestShippingAndPrice({ ...params, salesChannel: 'KAKAO_TALKSTORE' }),
    LOTTE_ON: solveBestShippingAndPrice({ ...params, salesChannel: 'LOTTE_ON' }),
  };
}
