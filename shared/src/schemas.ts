import { z } from 'zod';

export const taxRegimeSchema = z.enum(['GENERAL', 'SIMPLIFIED']);
export const psychologicalEndingSchema = z.enum(['NONE', 'ROUND_100', 'END_900']);
export const domeggookMarketSchema = z.enum(['supply', 'dome']);
export const adapterModeSchema = z.enum(['SANDBOX', 'LIVE']);
export const channelUploadModeSchema = z.enum(['DRY_RUN', 'PRIVATE_DRAFT', 'LIVE_PUBLIC']);
export const salesChannelSchema = z.enum([
  'OWN_MALL',
  'COUPANG_WING',
  'NAVER_SMARTSTORE',
  'ELEVEN_ST',
  'GMARKET_AUCTION',
  'KAKAO_TALKSTORE',
  'LOTTE_ON',
]);

export const marginPolicySchema = z.object({
  taxRegime: taxRegimeSchema,
  targetNetMarginRate: z.number().min(0.05).max(0.75),
  minNetMarginRate: z.number().min(0.03).max(0.7),
  hardFloorMarginRate: z.number().min(0.01).max(0.65),
  minNetProfitKrw: z.number().int().min(500).max(500000),
  hardFloorProfitKrw: z.number().int().min(100).max(500000),
  pgFeeRate: z.number().min(0).max(0.15),
  channelFeeRate: z.number().min(0).max(0.35),
  returnReserveRate: z.number().min(0).max(0.25),
  marketingAllowanceRate: z.number().min(0).max(0.35),
  customerShippingFeeKrw: z.number().int().min(0).max(20000),
  freeShippingThresholdKrw: z.number().int().min(0).max(500000),
  remoteAreaSurchargeKrw: z.number().int().min(0).max(20000),
  maxMarketPriceRatio: z.number().min(0.8).max(1.5),
  psychologicalEnding: psychologicalEndingSchema,
  minStockThreshold: z.number().int().min(1).max(10000),
  maxSupplierLeadDays: z.number().min(0.5).max(14),
  maxReturnRateThreshold: z.number().min(0.01).max(0.5),
  minEmoneyBalanceKrw: z.number().int().min(0).max(100000000),
  autoRepriceEnabled: z.boolean(),
  autoPauseOnMarginBreach: z.boolean(),
  autoPublishPassingItems: z.boolean(),
  autoDispatchOrders: z.boolean(),
  autoHandleClaims: z.boolean(),
  autoRespondCs: z.boolean(),
  autoPruneLowPerformers: z.boolean(),
});

export const marginPolicyPatchSchema = marginPolicySchema.partial();

export const createOrderSchema = z.object({
  idempotencyKey: z.string().min(8).max(128).optional(),
  salesChannel: salesChannelSchema.default('OWN_MALL'),
  customerName: z.string().trim().min(2).max(50),
  customerPhone: z
    .string()
    .trim()
    .regex(/^[0-9-]{9,15}$/, '유효한 연락처 형식을 입력하세요.'),
  customerEmail: z.string().trim().email('유효한 이메일 주소를 입력하세요.'),
  postalCode: z
    .string()
    .trim()
    .regex(/^[0-9]{5}$/, '5자리 우편번호를 입력하세요.'),
  address: z.string().trim().min(4).max(200),
  addressDetail: z.string().trim().max(150).default(''),
  deliveryMemo: z.string().trim().max(200).default('문 앞에 놓아주세요'),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        optionCode: z.string().min(1),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .min(1, '최소 1개 이상의 상품을 주문해야 합니다.'),
});

export const createClaimSchema = z.object({
  orderNumber: z.string().trim().min(6),
  customerPhone: z.string().trim().min(9),
  type: z.enum(['CANCEL', 'RETURN', 'EXCHANGE']),
  reason: z.enum([
    'CHANGE_OF_MIND',
    'DEFECTIVE',
    'WRONG_ITEM',
    'SHIPPING_DAMAGE',
    'DELAYED_SHIPPING',
    'SUPPLIER_STOCKOUT_ERROR',
  ]),
  customerDetail: z.string().trim().min(4).max(1000),
});

export const createCsTicketSchema = z.object({
  orderNumber: z.string().trim().max(64).optional().nullable(),
  productId: z.string().trim().max(64).optional().nullable(),
  customerName: z.string().trim().min(2).max(50),
  customerEmail: z.string().trim().email(),
  subject: z.string().trim().min(2).max(120),
  message: z.string().trim().min(4).max(2000),
});

export const supplierSourceSchema = z.enum([
  'DOMEGGOOK',
  'OWNERCLAN',
  'ONCHANNEL',
  'DOMETOPIA',
  'ZENTRADE',
]);

export const sourcingRunSchema = z.object({
  supplierSource: supplierSourceSchema.default('DOMEGGOOK'),
  keyword: z.string().trim().max(100).optional(),
  categoryCode: z.string().trim().max(32).optional(),
  supplierItemUrlOrNo: z.string().trim().max(300).optional(),
  limit: z.number().int().min(1).max(100).default(24),
  initialStatus: z.enum(['PUBLISHED', 'REVIEW_QUEUE']).optional(),
});

export const sourcingCsvImportSchema = z.object({
  supplierSource: supplierSourceSchema,
  csvText: z.string().min(10, '상품 CSV/엑셀 데이터를 입력하세요.').max(500000),
  initialStatus: z.enum(['PUBLISHED', 'REVIEW_QUEUE']).default('REVIEW_QUEUE'),
});

export const channelSyncRequestSchema = z.object({
  productId: z.string().trim().min(1).optional(),
  productIds: z.array(z.string().trim().min(1)).min(1).optional(),
  uploadMode: channelUploadModeSchema.default('DRY_RUN'),
  channels: z.array(z.enum(['COUPANG_WING', 'NAVER_SMARTSTORE'])).min(1).optional(),
});

export const marginSimulateSchema = z.object({
  supplyPriceKrw: z.number().int().min(100).max(10000000),
  supplierShippingFeeKrw: z.number().int().min(0).max(50000),
  marketReferencePriceKrw: z.number().int().min(100).max(20000000),
  sellingPriceKrw: z.number().int().min(100).max(20000000).optional(),
  customerShippingFeeKrw: z.number().int().min(0).max(50000).optional(),
  taxInvoiceAvailable: z.boolean().default(true),
  categoryName: z.string().optional(),
  salesChannel: salesChannelSchema.default('OWN_MALL'),
  channelFeeRateOverride: z.number().min(0).max(0.35).optional(),
});

export const integrationConfigUpdateSchema = z.object({
  mode: adapterModeSchema.optional(),
  endpoint: z.string().url().optional(),
  market: domeggookMarketSchema.optional(),
  apiKey: z.string().trim().max(200).optional(),
  userId: z.string().trim().max(100).optional(),
  userPw: z.string().max(200).optional(),
  // Additional 4 Wholesale Suppliers
  ownerclanEnabled: z.boolean().optional(),
  ownerclanUserId: z.string().trim().max(100).optional(),
  ownerclanApiToken: z.string().trim().max(2000).optional(),
  onchannelEnabled: z.boolean().optional(),
  onchannelUserId: z.string().trim().max(100).optional(),
  onchannelApiKey: z.string().trim().max(2000).optional(),
  dometopiaEnabled: z.boolean().optional(),
  dometopiaUserId: z.string().trim().max(100).optional(),
  dometopiaApiKey: z.string().trim().max(200).optional(),
  zentradeEnabled: z.boolean().optional(),
  zentradeUserId: z.string().trim().max(100).optional(),
  zentradeApiKey: z.string().trim().max(200).optional(),
  // Primary 2 External Sales Channels
  coupangWingEnabled: z.boolean().optional(),
  coupangVendorId: z.string().trim().max(64).optional(),
  coupangAccessKey: z.string().trim().max(200).optional(),
  coupangSecretKey: z.string().trim().max(200).optional(),
  coupangOutboundCode: z.string().trim().max(64).optional(),
  coupangReturnCenterCode: z.string().trim().max(64).optional(),
  naverSmartStoreEnabled: z.boolean().optional(),
  naverClientId: z.string().trim().max(200).optional(),
  naverClientSecret: z.string().trim().max(200).optional(),
  // Additional 4 External Sales Channels
  elevenStEnabled: z.boolean().optional(),
  elevenStApiKey: z.string().trim().max(200).optional(),
  gmarketAuctionEnabled: z.boolean().optional(),
  esmMasterId: z.string().trim().max(100).optional(),
  esmApiKey: z.string().trim().max(200).optional(),
  esmSecretKey: z.string().trim().max(200).optional(),
  kakaoTalkStoreEnabled: z.boolean().optional(),
  kakaoSellerId: z.string().trim().max(100).optional(),
  kakaoApiKey: z.string().trim().max(200).optional(),
  lotteOnEnabled: z.boolean().optional(),
  lotteOnSellerId: z.string().trim().max(100).optional(),
  lotteOnApiKey: z.string().trim().max(200).optional(),
  // Autopilot
  autopilotEnabled: z.boolean().optional(),
  autopilotIntervalSec: z.number().int().min(5).max(3600).optional(),
});

export const emoneyTopupSchema = z.object({
  amountKrw: z.number().int().min(10000).max(50000000),
  memo: z.string().trim().max(200).default('운영 예치금 충전'),
});

export const simulatorShockSchema = z.object({
  supplierItemNo: z.string().min(1),
  action: z.enum([
    'PRICE_HIKE',
    'OUT_OF_STOCK',
    'RESTOCK',
    'SHIPPING_HIKE',
    'PHANTOM_STOCKOUT',
  ]),
  value: z.number().optional(),
});

export const marketRadarAnalyzeSchema = z.object({
  keyword: z.string().trim().min(1).max(80).optional(),
  csvText: z.string().max(20000).optional(),
  customMarketPriceKrw: z.number().int().min(1000).max(5000000).optional(),
  monthlySearchVolume: z.number().int().min(0).max(50000000).optional(),
  totalCompetitors: z.number().int().min(0).max(50000000).optional(),
  limit: z.number().int().min(1).max(20).default(10),
});

export const marketRadarImportSchema = z.object({
  supplierItemNo: z.string().trim().min(5).max(30),
  realMarketPriceKrw: z.number().int().min(1000).max(5000000).optional(),
  seoTitle: z.string().trim().min(2).max(100).optional(),
  bundleQty: z.union([z.literal(1), z.literal(2)]).default(1),
  initialStatus: z.enum(['REVIEW_QUEUE', 'PUBLISHED']).default('REVIEW_QUEUE'),
});

export const productDetailRebuildSchema = z.object({
  videoUrls: z.array(z.string().trim().url()).max(4).optional(),
  marketKeywordHint: z.string().trim().max(80).optional(),
});

export const orderSimulationSchema = z.object({
  productId: z.string().trim().min(1).optional(),
  channel: salesChannelSchema.default('COUPANG_WING'),
  optionCode: z.string().trim().max(60).optional(),
  quantity: z.number().int().min(1).max(10).default(1),
  includeStockoutGuardTest: z.boolean().default(true),
  stepDelayMs: z.number().int().min(0).max(800).default(180),
});
