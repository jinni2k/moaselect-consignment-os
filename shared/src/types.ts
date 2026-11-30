export type TaxRegime = 'GENERAL' | 'SIMPLIFIED';
export type PsychologicalEnding = 'NONE' | 'ROUND_100' | 'END_900';
export type DomeggookMarket = 'supply' | 'dome';
export type SupplierSource =
  | 'DOMEGGOOK'
  | 'OWNERCLAN'
  | 'ONCHANNEL'
  | 'DOMETOPIA'
  | 'ZENTRADE';
export type AdapterMode = 'SANDBOX' | 'LIVE';
export type ChannelUploadMode = 'DRY_RUN' | 'PRIVATE_DRAFT' | 'LIVE_PUBLIC';
export type SalesChannel =
  | 'OWN_MALL'
  | 'COUPANG_WING'
  | 'NAVER_SMARTSTORE'
  | 'ELEVEN_ST'
  | 'GMARKET_AUCTION'
  | 'KAKAO_TALKSTORE'
  | 'LOTTE_ON';
export type ManualDomain = SalesChannel | 'DOMEGGOOK' | 'KR_COMMERCE_LAW';

export type ManualCategory =
  | 'COMMISSION_AND_SETTLEMENT'
  | 'PRODUCT_REGISTRATION'
  | 'IMAGE_AND_NOTICE'
  | 'ORDER_AND_SLA'
  | 'ITEM_WINNER_AND_PRICING'
  | 'CLAIMS_AND_RETURNS'
  | 'LEGAL_AND_IP'
  | 'API_PROTOCOL';

export type ProductStatus =
  | 'PUBLISHED'
  | 'REVIEW_QUEUE'
  | 'PAUSED_MARGIN_BREACH'
  | 'OUT_OF_STOCK'
  | 'RETIRED'
  | 'REJECTED';

export type ChannelListingStatus =
  | 'SYNCED'
  | 'BLOCKED_MANUAL_RULE'
  | 'BLOCKED_MARGIN'
  | 'PAUSED'
  | 'OUT_OF_STOCK';

export type IntegrationConnectionState =
  | 'LIVE_CONNECTED'
  | 'PARTIAL_APPROVAL_PENDING'
  | 'CONFIGURED_UNVERIFIED'
  | 'NOT_CONNECTED';

export type ChannelRegistrationState =
  | 'LIVE_PUBLISHED'
  | 'LIVE_PRIVATE_DRAFT'
  | 'ELIGIBLE_NOT_UPLOADED'
  | 'CHANNEL_NOT_CONNECTED'
  | 'BLOCKED';

export interface SinglePlatformHealthResult {
  ok: boolean;
  state: IntegrationConnectionState;
  configured: boolean;
  enabled: boolean;
  message: string;
  checkedAt: string;
}

export type OrderStatus =
  | 'PAID'
  | 'MARGIN_HOLD'
  | 'AWAITING_EMONEY'
  | 'SUPPLIER_ORDERED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'PURCHASE_CONFIRMED'
  | 'CANCELLED'
  | 'RETURN_REQUESTED'
  | 'RETURN_COLLECTING'
  | 'REFUNDED'
  | 'EXCHANGE_IN_PROGRESS';

export type ClaimType = 'CANCEL' | 'RETURN' | 'EXCHANGE';

export type ClaimReason =
  | 'CHANGE_OF_MIND'
  | 'DEFECTIVE'
  | 'WRONG_ITEM'
  | 'SHIPPING_DAMAGE'
  | 'DELAYED_SHIPPING'
  | 'SUPPLIER_STOCKOUT_ERROR';

export type ClaimFault = 'CUSTOMER' | 'SUPPLIER';

export type ClaimStatus =
  | 'REQUESTED'
  | 'AUTO_APPROVED'
  | 'SUPPLIER_CLAIM_OPEN'
  | 'PICKUP_SCHEDULED'
  | 'COMPLETED'
  | 'ESCALATED';

export type CsCategory =
  | 'SHIPPING'
  | 'CANCEL_RETURN'
  | 'PRODUCT_OPTION'
  | 'TAX_RECEIPT'
  | 'OTHER';

export type CsStatus = 'OPEN' | 'AUTO_ANSWERED' | 'ESCALATED' | 'CLOSED';

export interface MarginPolicy {
  taxRegime: TaxRegime;
  targetNetMarginRate: number;
  minNetMarginRate: number;
  hardFloorMarginRate: number;
  minNetProfitKrw: number;
  hardFloorProfitKrw: number;
  pgFeeRate: number;
  channelFeeRate: number;
  returnReserveRate: number;
  marketingAllowanceRate: number;
  customerShippingFeeKrw: number;
  freeShippingThresholdKrw: number;
  remoteAreaSurchargeKrw: number;
  maxMarketPriceRatio: number;
  psychologicalEnding: PsychologicalEnding;
  minStockThreshold: number;
  maxSupplierLeadDays: number;
  maxReturnRateThreshold: number;
  minEmoneyBalanceKrw: number;
  autoRepriceEnabled: boolean;
  autoPauseOnMarginBreach: boolean;
  autoPublishPassingItems: boolean;
  autoDispatchOrders: boolean;
  autoHandleClaims: boolean;
  autoRespondCs: boolean;
  autoPruneLowPerformers: boolean;
}

export interface ChannelFeeProfile {
  channel: SalesChannel;
  label: string;
  baseCommissionRate: number;
  shippingCommissionRate: number;
  pgFeeIncludedInChannelFee: boolean;
  monthlyFixedFeeKrw: number;
  monthlyFixedFeeSalesThresholdKrw: number;
  settlementDaysAfterConfirm: number;
  autoConfirmDaysAfterDelivery: number;
  csResponseSlaHours: number;
  dispatchSlaBusinessDays: number;
  categoryRates: Record<string, number>;
}

export interface SellerManualRule {
  ruleId: string;
  domain: ManualDomain;
  category: ManualCategory;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  title: string;
  summary: string;
  exactSpecification: string;
  penaltyOnViolation: string;
  automationEnforcement: string;
  apiReference: string;
  checklistSteps: string[];
}

export interface ManualRuleAuditItem {
  ruleId: string;
  domain: ManualDomain;
  title: string;
  passed: boolean;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  detail: string;
  autoFixAction: string | null;
}

export interface ChannelListingPlan {
  channel: SalesChannel;
  channelLabel: string;
  status: ChannelListingStatus;
  externalProductId: string | null;
  externalProductUrl: string | null;
  apiConnected?: boolean;
  liveRegistered?: boolean;
  registrationState?: ChannelRegistrationState;
  displayCategoryCode: string;
  recommendedSellingPriceKrw: number;
  customerShippingFeeKrw: number;
  commissionRate: number;
  shippingCommissionRate: number;
  estimatedNetProfitKrw: number;
  estimatedNetMarginRate: number;
  settlementLockupDays: number;
  itemWinnerRisk: 'SAFE' | 'WATCH' | 'UNCOMPETITIVE';
  manualChecks: ManualRuleAuditItem[];
  blockedReasons: string[];
}

export interface SupplierProductOption {
  optionCode: string;
  optionName: string;
  priceDeltaKrw: number;
  stockQty: number;
  active: boolean;
}

export interface SupplierItemRaw {
  supplierSource?: SupplierSource;
  supplierItemNo: string;
  market: DomeggookMarket;
  title: string;
  categoryCode: string;
  categoryName: string;
  supplyPriceKrw: number;
  marketReferencePriceKrw: number;
  minOrderQty: number;
  stockQty: number;
  canUseImage: boolean;
  taxInvoiceAvailable: boolean;
  kcCertRequired: boolean;
  kcCertNumber: string | null;
  originCountry: string;
  shippingType: 'FREE' | 'PAID' | 'CONDITIONAL';
  supplierShippingFeeKrw: number;
  canMergeShipping: boolean;
  remoteAreaShippingFeeKrw: number;
  returnShippingFeeKrw: number;
  supplierId: string;
  supplierName: string;
  supplierGrade: 'PLATINUM' | 'GOLD' | 'SILVER' | 'STANDARD';
  avgDispatchDays: number;
  supplierReturnRate: number;
  demandScore: number;
  thumbnailUrl: string;
  imageUrls: string[];
  detailImageUrls?: string[];
  videoUrls?: string[];
  rawSpecEntries?: Array<{ label: string; value: string }>;
  imageWidthPx?: number;
  imageHeightPx?: number;
  hasWhiteBackground?: boolean;
  hasImageWatermark?: boolean;
  detailDescription: string;
  options: SupplierProductOption[];
  keywords: string[];
  sourceUrl: string;
  fetchedAt: string;
}

export interface MarginInput {
  sellingPriceKrw: number;
  customerShippingFeeKrw: number;
  supplyPriceKrw: number;
  supplierShippingFeeKrw: number;
  marketReferencePriceKrw: number;
  taxInvoiceAvailable: boolean;
  categoryName?: string;
  salesChannel?: SalesChannel;
  channelFeeRateOverride?: number;
  shippingCommissionRateOverride?: number;
  pgFeeRateOverride?: number;
  policy: MarginPolicy;
}

export interface MarginBreakdown {
  salesChannel: SalesChannel;
  sellingPriceKrw: number;
  customerShippingFeeKrw: number;
  totalRevenueKrw: number;
  supplyPriceKrw: number;
  supplierShippingFeeKrw: number;
  directCostKrw: number;
  pgFeeKrw: number;
  channelFeeKrw: number;
  shippingCommissionFeeKrw: number;
  vatOutputKrw: number;
  vatInputKrw: number;
  vatPayableKrw: number;
  returnReserveKrw: number;
  marketingAllowanceKrw: number;
  totalCostKrw: number;
  netProfitKrw: number;
  netMarginRate: number;
  roiOnDirectCost: number;
  breakEvenSellingPriceKrw: number;
  marketPriceRatio: number;
  settlementLockupDays: number;
  isMarginSafe: boolean;
  isAboveHardFloor: boolean;
  breachReason: string | null;
}

export interface ComplianceIssue {
  severity: 'BLOCK' | 'SANITIZE' | 'WARN';
  ruleCode:
    | 'PROHIBITED_CLAIM_WORD'
    | 'IP_BRAND_RISK'
    | 'KC_CERT_MISSING'
    | 'RESTRICTED_CATEGORY'
    | 'IMAGE_RIGHTS_DENIED'
    | 'NO_TAX_INVOICE';
  matchedTerm: string;
  message: string;
}

export interface ComplianceResult {
  passed: boolean;
  issues: ComplianceIssue[];
  sanitizedTitle: string;
  sanitizedDescription: string;
  legalNoticeHtml: string;
}

export interface GateCheckResult {
  gate:
    | 'CONSIGNMENT_ELIGIBILITY'
    | 'COMPLIANCE_AND_IP'
    | 'SUPPLIER_RELIABILITY'
    | 'MARGIN_AND_COMPETITIVENESS'
    | 'PROFITABILITY_SCORE';
  passed: boolean;
  code: string;
  message: string;
}

export interface ScoreBreakdown {
  marginRateScore: number;
  absoluteProfitScore: number;
  priceCompetitivenessScore: number;
  supplierReliabilityScore: number;
  demandScore: number;
  shippingScore: number;
}

export type MerchandisingGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface MerchandisingProfile {
  grade: MerchandisingGrade;
  priceSweetSpot: 'OPTIMAL' | 'LOW_TICKET' | 'HIGH_TICKET';
  returnRiskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  syncedChannelCount: number;
  strengths: string[];
  risks: string[];
  sourcingTip: string;
}

export interface WinningNichePreset {
  id: string;
  label: string;
  categoryName: string;
  keywords: string[];
  targetMarginLabel: string;
  returnRisk: 'LOW' | 'MEDIUM';
  rationale: string;
}

export interface DomeggookAssetResult {
  ok: boolean;
  source: 'LIVE_PRIVATE_API' | 'SANDBOX' | 'PENDING_APPROVAL' | 'ERROR';
  pendingPrivateApiApproval?: boolean;
  emoneyTotalKrw: number;
  emoneyCashKrw: number;
  emoneyCardKrw: number;
  pointKrw: number;
  sessionId?: string;
  checkedAt: string;
  message: string;
}

export interface AdminAccountRecord {
  username: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuthStatus {
  accountExists: boolean;
  username: string | null;
  authenticated: boolean;
  authMethod: 'SESSION' | 'API_KEY' | 'NONE';
  sessionExpiresAt: string | null;
}

export interface SelectionEvaluation {
  verdict: 'PUBLISHED' | 'REVIEW_QUEUE' | 'REJECTED';
  totalScore: number;
  scoreBreakdown: ScoreBreakdown;
  merchandising?: MerchandisingProfile;
  gateResults: GateCheckResult[];
  compliance: ComplianceResult;
  recommendedSellingPriceKrw: number;
  margin: MarginBreakdown;
  channelPlans: ChannelListingPlan[];
  evaluatedAt: string;
}

export interface StoreProductOption {
  optionCode: string;
  optionName: string;
  supplyDeltaKrw: number;
  sellingDeltaKrw: number;
  stockQty: number;
  active: boolean;
}

export interface StoreProduct {
  id: string;
  catalogCode: string;
  supplierSource: SupplierSource;
  supplierItemNo: string;
  market: DomeggookMarket;
  sourceUrl: string;
  originalTitle: string;
  title: string;
  categoryCode: string;
  categoryName: string;
  status: ProductStatus;
  statusReason: string;
  supplyPriceKrw: number;
  supplierShippingFeeKrw: number;
  marketReferencePriceKrw: number;
  sellingPriceKrw: number;
  customerShippingFeeKrw: number;
  returnShippingFeeKrw: number;
  remoteAreaShippingFeeKrw: number;
  netProfitKrw: number;
  netMarginRate: number;
  selectionScore: number;
  merchandising?: MerchandisingProfile;
  stockQty: number;
  canMergeShipping: boolean;
  taxInvoiceAvailable: boolean;
  kcCertNumber: string | null;
  originCountry: string;
  supplierId: string;
  supplierName: string;
  supplierGrade: string;
  avgDispatchDays: number;
  supplierReturnRate: number;
  thumbnailUrl: string;
  imageUrls: string[];
  detailImageUrls?: string[];
  videoUrls?: string[];
  detailHtml?: string;
  pageBlueprint?: ProductPageBlueprint;
  description: string;
  legalNotice: string;
  options: StoreProductOption[];
  keywords: string[];
  channelPlans: ChannelListingPlan[];
  salesCount: number;
  returnCount: number;
  marginBreachCount: number;
  lastSyncedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  supplierItemNo: string;
  productTitle: string;
  optionCode: string;
  optionName: string;
  quantity: number;
  unitSellingPriceKrw: number;
  unitSupplyPriceKrw: number;
  lineRevenueKrw: number;
  lineSupplyCostKrw: number;
  thumbnailUrl: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  salesChannel: SalesChannel;
  idempotencyKey: string;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  postalCode: string;
  address: string;
  addressDetail: string;
  deliveryMemo: string;
  isRemoteArea: boolean;
  itemsSubtotalKrw: number;
  customerShippingFeeKrw: number;
  remoteAreaSurchargeKrw: number;
  totalPaidKrw: number;
  supplySubtotalKrw: number;
  supplierShippingFeeKrw: number;
  estimatedPgFeeKrw: number;
  estimatedChannelFeeKrw: number;
  estimatedVatPayableKrw: number;
  estimatedNetProfitKrw: number;
  estimatedNetMarginRate: number;
  supplierOrderNo: string | null;
  externalChannelOrderNo: string | null;
  externalShipmentId?: string | null;
  externalVendorItemIds?: string[];
  externalProductOrderIds?: string[];
  marketplaceAcknowledgedAt?: string | null;
  marketplaceTrackingPushedAt?: string | null;
  courierName: string | null;
  trackingNumber: string | null;
  slaDispatchDeadlineAt: string;
  dispatchedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  confirmedAt: string | null;
  delayAlertSent: boolean;
  notes: string;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ClaimRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  type: ClaimType;
  reason: ClaimReason;
  fault: ClaimFault;
  status: ClaimStatus;
  customerDetail: string;
  deductedShippingFeeKrw: number;
  refundAmountKrw: number;
  supplierLossKrw: number;
  supplierClaimRef: string | null;
  replacementOrderId: string | null;
  resolutionNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface CsTicketRecord {
  id: string;
  orderNumber: string | null;
  productId: string | null;
  customerName: string;
  customerEmail: string;
  category: CsCategory;
  subject: string;
  message: string;
  status: CsStatus;
  autoReply: string | null;
  confidenceScore: number;
  slaDeadlineAt: string;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerEntryRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  salesChannel: SalesChannel;
  entryType: 'SALE' | 'CLAIM_ADJUSTMENT' | 'EMONEY_TOPUP' | 'SUPPLIER_DISPATCH';
  grossRevenueKrw: number;
  supplyCostKrw: number;
  shippingCostKrw: number;
  pgFeeKrw: number;
  channelFeeKrw: number;
  vatPayableKrw: number;
  claimLossKrw: number;
  netProfitKrw: number;
  taxInvoiceStatus: 'ISSUED' | 'PENDING' | 'NOT_APPLICABLE';
  settled: boolean;
  memo: string;
  createdAt: string;
}

export interface AutopilotEventRecord {
  id: string;
  procedureCode:
    | 'P1_SOURCING'
    | 'P2_MARGIN_GUARD'
    | 'P3_AUTO_DISPATCH'
    | 'P4_TRACKING_SYNC'
    | 'P5_AUTO_CONFIRM'
    | 'P6_AUTO_CANCEL'
    | 'P7_AUTO_CLAIM'
    | 'P8_AUTO_CS'
    | 'P9_LEDGER_TAX'
    | 'P10_CATALOG_PRUNE'
    | 'P11_CHANNEL_SYNC'
    | 'SYSTEM';
  severity: 'INFO' | 'SUCCESS' | 'WARN' | 'CRITICAL';
  title: string;
  detail: string;
  entityType: string | null;
  entityId: string | null;
  createdAt: string;
}

export interface PlatformIntegrationConfig {
  mode: AdapterMode;
  endpoint: string;
  market: DomeggookMarket;
  apiKeyConfigured: boolean;
  userId: string;
  hasPassword: boolean;
  domeggookPrivateApiApproved?: boolean;
  emoneyBalanceKrw: number;
  // Additional 4 Wholesale Suppliers
  ownerclanEnabled?: boolean;
  ownerclanUserId?: string;
  ownerclanTokenConfigured?: boolean;
  onchannelEnabled?: boolean;
  onchannelUserId?: string;
  onchannelApiKeyConfigured?: boolean;
  dometopiaEnabled?: boolean;
  dometopiaUserId?: string;
  dometopiaApiKeyConfigured?: boolean;
  zentradeEnabled?: boolean;
  zentradeUserId?: string;
  zentradeApiKeyConfigured?: boolean;
  // Primary 2 External Sales Channels
  coupangWingEnabled: boolean;
  coupangVendorId: string;
  coupangAccessKeyConfigured: boolean;
  coupangOutboundCode: string;
  coupangReturnCenterCode: string;
  naverSmartStoreEnabled: boolean;
  naverClientIdConfigured: boolean;
  // Additional 4 External Sales Channels
  elevenStEnabled?: boolean;
  elevenStApiKeyConfigured?: boolean;
  gmarketAuctionEnabled?: boolean;
  esmMasterId?: string;
  esmApiKeyConfigured?: boolean;
  kakaoTalkStoreEnabled?: boolean;
  kakaoSellerId?: string;
  kakaoApiKeyConfigured?: boolean;
  lotteOnEnabled?: boolean;
  lotteOnSellerId?: string;
  lotteOnApiKeyConfigured?: boolean;
  // Autopilot
  autopilotEnabled: boolean;
  autopilotIntervalSec: number;
  lastHealthCheckAt: string | null;
  lastHealthStatus: 'OK' | 'DEGRADED' | 'DISCONNECTED';
}

export interface SupplierDirectoryEntry {
  source: SupplierSource;
  name: string;
  url: string;
  apiPortalUrl?: string;
  apiProtocol: string;
  stockSyncSupport: 'REALTIME_API' | 'POLLING_API' | 'WEBHOOK_AND_API';
  strengths: string;
  stockoutRiskNote: string;
  defaultShippingFeeKrw: number;
  taxInvoiceSupported: boolean;
  connected: boolean;
  connectionState?: IntegrationConnectionState;
  connectionMessage?: string;
  requiredCredentialFields?: string[];
  phantomStockoutIncidents: number;
}

export interface SellerHealthScorecard {
  hasRealOrderData?: boolean;
  realOrderCount?: number;
  hasRealCsData?: boolean;
  realCsTicketCount?: number;
  onTimeDispatchRate: number;
  orderFulfillmentRate: number;
  csWithin24hRate: number;
  manualRuleComplianceRate: number;
  estimatedWingSellerScore: number;
  cashflowLockupKrw: number;
  emoneyCoverageRatio: number;
  riskAlerts: string[];
}

export type ImageBinaryFormat = 'JPEG' | 'PNG' | 'GIF' | 'WEBP' | 'UNKNOWN';

export interface MarketCompetitorSample {
  title: string;
  mallName: string;
  priceKrw: number;
  brand: string;
  category: string;
  link: string;
  isMajorMall: boolean;
}

export interface MarketDemandSignal {
  keyword: string;
  categoryName: string;
  source: 'NAVER_SHOPPING_API' | 'ENURI_LIVE_MARKET' | 'USER_BENCHMARK' | 'CURATED_BENCHMARK';
  totalCompetitors: number;
  monthlySearchVolume: number | null;
  competitionRatio: number | null;
  medianPriceKrw: number;
  lower30PriceKrw: number;
  highPriceKrw: number;
  smeSellerRatio: number;
  brandDominanceRatio: number;
  entryVerdict: 'BLUE_OCEAN' | 'COMPETITIVE_OK' | 'RED_OCEAN';
  verdictReason: string;
  topCompetitors: MarketCompetitorSample[];
  checkedAt: string;
}

export interface MarketRadarBenchmarkPreset {
  id: string;
  keyword: string;
  categoryName: string;
  medianPriceKrw: number;
  lower30PriceKrw: number;
  highPriceKrw: number;
  estimatedMonthlySearch: number;
  estimatedCompetitors: number;
  smeSellerRatio: number;
  rationale: string;
}

export interface BundleStrategyAnalysis {
  bundleQty: number;
  effectiveSupplyCostKrw: number;
  recommendedPriceKrw: number;
  coupangNetProfitKrw: number;
  coupangNetMarginRate: number;
  naverNetProfitKrw: number;
  naverNetMarginRate: number;
  passesMargin: boolean;
}

export interface ReverseSourcingMatch {
  supplierItemNo: string;
  title: string;
  seoSuggestedTitle: string;
  categoryName: string;
  supplyPriceKrw: number;
  supplierShippingFeeKrw: number;
  stockQty: number;
  avgDispatchDays: number;
  canMergeShipping: boolean;
  optionCount: number;
  originCountry: string;
  supplierName: string;
  thumbnailUrl: string;
  sourceUrl: string;
  imageFormat: ImageBinaryFormat;
  popularityRankHa: number | null;
  rankingPosRd: number | null;
  crossRankHit: boolean;
  realMarketPriceKrw: number;
  singleUnit: {
    targetSellingPriceKrw: number;
    coupangNetProfitKrw: number;
    coupangNetMarginRate: number;
    naverNetProfitKrw: number;
    naverNetMarginRate: number;
    passesMargin: boolean;
  };
  bundle2Pack: BundleStrategyAnalysis | null;
  recommendedStrategy: 'SINGLE' | 'BUNDLE_2PK' | 'SKIP';
  overallVerdict:
    | 'STRONG_BUY'
    | 'BUNDLE_RECOMMENDED'
    | 'WATCH'
    | 'REJECT_RED_OCEAN'
    | 'REJECT_IMAGE_OR_RISK';
  overallScore: number;
  reasons: string[];
  alreadyInCatalog: boolean;
}

export interface MarketRadarReport {
  keyword: string;
  signal: MarketDemandSignal;
  matches: ReverseSourcingMatch[];
  naverOpenApiConfigured: boolean;
  scannedAt: string;
}

export interface ProductPageMediaAsset {
  type: 'IMAGE' | 'VIDEO_MP4' | 'VIDEO_EMBED';
  url: string;
  posterUrl?: string;
  caption?: string;
}

export interface ProductPageSpecRow {
  label: string;
  value: string;
}

export interface ProductPageBlueprint {
  eyebrow: string;
  headline: string;
  subheadline: string;
  keyMetrics: Array<{ label: string; value: string }>;
  highlights: Array<{ title: string; body: string }>;
  optionComparisons: Array<{
    optionName: string;
    priceKrw: number;
    priceDeltaKrw: number;
    available: boolean;
  }>;
  specRows: ProductPageSpecRow[];
  careAndInstallTips: string[];
  marketBenchmarkSummary: string | null;
  media: ProductPageMediaAsset[];
  hasVideo: boolean;
  detailImageCount: number;
  generatedAt: string;
}

export type OrderSimulationStageId =
  | 'S01_MARKET_ORDER_RECEIVED'
  | 'S02_PRODUCT_AND_OPTION_MATCH'
  | 'S03_LIVE_STOCK_AND_MARGIN_GUARD'
  | 'S04_EMONEY_SUFFICIENCY_CHECK'
  | 'S05_SUPPLIER_AUTO_DISPATCH'
  | 'S06_MARKETPLACE_ACKNOWLEDGE'
  | 'S07_TRACKING_POLL_AND_PUSH'
  | 'S08_DELIVERY_AND_CONFIRM'
  | 'S09_VAT_PROFIT_LEDGER_SETTLE'
  | 'S10_EXCEPTION_ZERO_COST_GUARD';

export interface OrderSimulationStageEvent {
  stageIndex: number;
  totalStages: number;
  stageId: OrderSimulationStageId;
  title: string;
  status: 'RUNNING' | 'PASSED' | 'FAILED' | 'SKIPPED';
  durationMs: number;
  summary: string;
  evidence: Record<string, string | number | boolean | null>;
  timestamp: string;
}

export interface OrderSimulationReport {
  simulationId: string;
  channel: SalesChannel;
  productId: string;
  catalogCode: string;
  productTitle: string;
  optionCode: string;
  optionName: string;
  quantity: number;
  totalPaidKrw: number;
  directCostKrw: number;
  channelFeeKrw: number;
  vatPayableKrw: number;
  realizedNetProfitKrw: number;
  realizedNetMarginRate: number;
  emoneyBeforeKrw: number;
  emoneyAfterKrw: number;
  supplierOrderNo: string | null;
  courierName: string | null;
  trackingNumber: string | null;
  stockoutGuardVerified: boolean;
  allPassed: boolean;
  startedAt: string;
  completedAt: string;
  stages: OrderSimulationStageEvent[];
}
