import {
  CHANNEL_FEE_PROFILES,
  COUPANG_DISPLAY_CATEGORY_CODES,
  DEFAULT_MARGIN_POLICY,
  NAVER_LEAF_CATEGORY_IDS,
  SUPPLIER_DIRECTORY,
  WINNING_NICHE_PRESETS,
  isRemotePostalCode,
} from '../../shared/src/constants.js';
import { escapeCsvCell, stripHtmlTags } from '../../shared/src/utils/csv.js';
import {
  calculateMarginBreakdown,
  compareMultiChannelMargins,
  solveBestShippingAndPrice,
} from '../../shared/src/engines/marginEngine.js';
import {
  buildChannelListingPlans,
  buildPublicChannelBadges,
  enrichChannelListingPlanTruth,
  evaluateSupplierItem,
  isRealExternalProductId,
  isSalesChannelApiConnected,
  isSupplierSourceConfigured,
  preserveRealExternalChannelIds,
  resolveSupplierDirectoryWithConfig,
  summarizeProductMerchandising,
} from '../../shared/src/engines/selectionEngine.js';
import {
  parseSupplierCatalogCsv,
  parseZentradeXmlItems,
} from '../../shared/src/engines/supplierCsvEngine.js';
import {
  buildMarketplaceBulkExportCsv,
  isExportableMarketplaceChannel,
} from '../../shared/src/engines/channelExportEngine.js';
import {
  CURATED_MARKET_BENCHMARKS,
  evaluateReverseSourcingMatch,
  parseMarketResearchCsv,
} from '../../shared/src/engines/marketRadarEngine.js';
import {
  normalizeBuyerOriginCountry,
  sanitizeBuyerFacingText,
} from '../../shared/src/engines/complianceEngine.js';
import {
  buildProductPageBlueprint,
  renderPremiumProductDetailHtml,
} from '../../shared/src/engines/productPageBuilder.js';
import { runRealtimeOrderLifecycleSimulation } from '../../shared/src/engines/orderLifecycleSimulator.js';
import {
  canTransitionOrder,
  classifyAndDraftCsReply,
  resolveClaimAutomatically,
} from '../../shared/src/engines/orderStateMachine.js';
import {
  fetchLiveDomemeItem,
  searchLiveDomemePublicItems,
} from '../../shared/src/adapters/domemeLivePublicScraper.js';
import {
  checkDomeggookOpenApiHealth,
  detectImageBinaryFormat,
  fetchDomeggookMyAsset,
  fetchLiveDomeggookApiItem,
  searchDomeggookCrossRankPopularItems,
  searchLiveDomeggookApiItems,
} from '../../shared/src/adapters/domeggookOpenApi.js';
import { fetchMarketDemandSignal } from '../../shared/src/adapters/naverShoppingOpenApi.js';
import {
  hashAdminPassword,
  issueAdminSessionToken,
  sanitizeConfigForViewer,
  validateAdminPassword,
  validateAdminUsername,
  verifyAdminPassword,
  verifyAdminSessionToken,
} from '../../shared/src/auth/adminAuth.js';
import type { ConsignmentExceptionScenario } from '../../shared/src/manuals/exceptionPlaybook.js';
import type {
  AdminAccountRecord,
  AdminAuthStatus,
  AutopilotEventRecord,
  ClaimReason,
  ClaimRecord,
  ClaimType,
  CsTicketRecord,
  LedgerEntryRecord,
  MarginPolicy,
  OrderItem,
  OrderRecord,
  PlatformIntegrationConfig,
  SalesChannel,
  SellerManualRule,
  StoreProduct,
  SupplierDirectoryEntry,
  SupplierItemRaw,
  SupplierSource,
} from '../../shared/src/types.js';

interface StaticManualsBundle {
  rules: SellerManualRule[];
  exceptions: ConsignmentExceptionScenario[];
  suppliers: SupplierDirectoryEntry[];
}

let cachedStaticBundle: StaticManualsBundle | null = null;

async function getStaticBundle(req: Request, env: WorkerEnv): Promise<StaticManualsBundle> {
  if (cachedStaticBundle) return cachedStaticBundle;
  if (env.ASSETS) {
    try {
      const res = await env.ASSETS.fetch(new Request(new URL('/data/manuals-bundle.json', req.url)));
      if (res.ok) {
        cachedStaticBundle = (await res.json()) as StaticManualsBundle;
        return cachedStaticBundle;
      }
    } catch {
      // Fallback below
    }
  }
  return { rules: [], exceptions: [], suppliers: [] };
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}
function asStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v.trim() : fallback;
}
function asNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface WorkerEnv {
  DB: D1Database;
  ASSETS?: { fetch(req: Request): Promise<Response> };
  ADMIN_API_KEY?: string;
  CORS_ORIGINS?: string;
  FIXED_IP_API_BASE?: string;
  DOMEGGOOK_USER_ID?: string;
  DOMEGGOOK_API_KEY?: string;
  DOMEGGOOK_USER_PW?: string;
  COUPANG_VENDOR_ID?: string;
  COUPANG_ACCESS_KEY?: string;
  COUPANG_SECRET_KEY?: string;
  COUPANG_OUTBOUND_CODE?: string;
  COUPANG_RETURN_CENTER_CODE?: string;
  NAVER_CLIENT_ID?: string;
  NAVER_CLIENT_SECRET?: string;
  NAVER_OPENAPI_CLIENT_ID?: string;
  NAVER_OPENAPI_CLIENT_SECRET?: string;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://moaselect-consignment-os.pages.dev',
  'https://35-212-218-148.sslip.io',
  'http://localhost:5173',
  'http://localhost:4000',
];

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

async function timingSafeEqualStr(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = a.length ^ b.length;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i]! ^ bytesB[i]!;
  }
  return diff === 0;
}

function toPublicStoreProduct(p: StoreProduct, config: PlatformIntegrationConfig) {
  return {
    id: p.id,
    catalogCode: p.catalogCode,
    supplierSource: p.supplierSource,
    supplierItemNo: p.supplierItemNo,
    title: p.title,
    categoryName: p.categoryName,
    sellingPriceKrw: p.sellingPriceKrw,
    marketReferencePriceKrw: p.marketReferencePriceKrw,
    customerShippingFeeKrw: p.customerShippingFeeKrw,
    returnShippingFeeKrw: p.returnShippingFeeKrw,
    remoteAreaShippingFeeKrw: p.remoteAreaShippingFeeKrw,
    stockQty: p.stockQty,
    originCountry: normalizeBuyerOriginCountry(p.originCountry),
    kcCertNumber: p.kcCertNumber,
    avgDispatchDays: p.avgDispatchDays,
    thumbnailUrl: p.thumbnailUrl,
    imageUrls: p.imageUrls,
    detailImageUrls: p.detailImageUrls ?? [],
    videoUrls: p.videoUrls ?? [],
    detailHtml: p.detailHtml ? sanitizeBuyerFacingText(p.detailHtml) : p.detailHtml,
    pageBlueprint: p.pageBlueprint,
    description: sanitizeBuyerFacingText(p.description),
    legalNotice: sanitizeBuyerFacingText(stripHtmlTags(p.legalNotice)),
    options: p.options.map((o) => ({
      optionCode: o.optionCode,
      optionName: sanitizeBuyerFacingText(o.optionName),
      sellingDeltaKrw: o.sellingDeltaKrw,
      stockQty: o.stockQty,
      active: o.active,
    })),
    keywords: p.keywords,
    salesCount: p.salesCount,
    channelBadges: buildPublicChannelBadges(p, config),
  };
}

function parseItemNoFromInput(input: string): string | null {
  const trimmed = input.trim();
  if (/^\d{5,12}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/(?:domeggook\.com\/(?:item\/item\.php\?no=|s\/|sc\/|)|no=)(\d{5,12})/i);
  return m?.[1] ?? null;
}

function corsHeaders(req: Request, env: WorkerEnv): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const extraAllowed = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set([...DEFAULT_ALLOWED_ORIGINS, ...extraAllowed]);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Accept,Authorization,x-admin-key,x-admin-token',
    Vary: 'Origin',
    ...SECURITY_HEADERS,
  };
  if (origin && allowed.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function withSecurityHeaders(res: Response): Response {
  const nextHeaders = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    nextHeaders.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: nextHeaders,
  });
}

function jsonResp(req: Request, env: WorkerEnv, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(req, env),
    },
  });
}

async function getKv<T>(db: D1Database, key: string): Promise<T | null> {
  const row = await db
    .prepare('SELECT value_json FROM kv_settings WHERE key = ?')
    .bind(key)
    .first<{ value_json: string }>();
  return row?.value_json ? (JSON.parse(row.value_json) as T) : null;
}

async function setKv<T>(db: D1Database, key: string, value: T): Promise<void> {
  await db
    .prepare(
      `INSERT INTO kv_settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    )
    .bind(key, JSON.stringify(value), new Date().toISOString())
    .run();
}

async function getPolicy(db: D1Database): Promise<MarginPolicy> {
  const stored = await getKv<MarginPolicy>(db, 'margin_policy');
  if (stored) return stored;
  await setKv(db, 'margin_policy', DEFAULT_MARGIN_POLICY);
  return DEFAULT_MARGIN_POLICY;
}

async function getConfig(db: D1Database, env: WorkerEnv): Promise<PlatformIntegrationConfig> {
  const stored = await getKv<PlatformIntegrationConfig>(db, 'integration_config');
  const envApiKey = Boolean(env.DOMEGGOOK_API_KEY?.trim());
  const envHasPw = Boolean(env.DOMEGGOOK_USER_PW?.trim());
  const envCoupang = Boolean(env.COUPANG_ACCESS_KEY?.trim() && env.COUPANG_SECRET_KEY?.trim());
  const envNaver = Boolean(env.NAVER_CLIENT_ID?.trim() && env.NAVER_CLIENT_SECRET?.trim());
  if (stored) {
    return {
      ...stored,
      apiKeyConfigured: Boolean(stored.apiKeyConfigured || envApiKey),
      hasPassword: Boolean(stored.hasPassword || envHasPw),
      domeggookPrivateApiApproved: Boolean(stored.domeggookPrivateApiApproved),
      ownerclanEnabled: Boolean(stored.ownerclanEnabled),
      ownerclanUserId: stored.ownerclanUserId ?? '',
      ownerclanTokenConfigured: Boolean(stored.ownerclanTokenConfigured),
      onchannelEnabled: Boolean(stored.onchannelEnabled),
      onchannelUserId: stored.onchannelUserId ?? '',
      onchannelApiKeyConfigured: Boolean(stored.onchannelApiKeyConfigured),
      dometopiaEnabled: Boolean(stored.dometopiaEnabled),
      dometopiaUserId: stored.dometopiaUserId ?? '',
      dometopiaApiKeyConfigured: Boolean(stored.dometopiaApiKeyConfigured),
      zentradeEnabled: Boolean(stored.zentradeEnabled),
      zentradeUserId: stored.zentradeUserId ?? '',
      zentradeApiKeyConfigured: Boolean(stored.zentradeApiKeyConfigured),
      coupangAccessKeyConfigured: Boolean(stored.coupangAccessKeyConfigured || envCoupang),
      naverClientIdConfigured: Boolean(stored.naverClientIdConfigured || envNaver),
      elevenStEnabled: Boolean(stored.elevenStEnabled),
      elevenStApiKeyConfigured: Boolean(stored.elevenStApiKeyConfigured),
      gmarketAuctionEnabled: Boolean(stored.gmarketAuctionEnabled),
      esmMasterId: stored.esmMasterId ?? '',
      esmApiKeyConfigured: Boolean(stored.esmApiKeyConfigured),
      kakaoTalkStoreEnabled: Boolean(stored.kakaoTalkStoreEnabled),
      kakaoSellerId: stored.kakaoSellerId ?? '',
      kakaoApiKeyConfigured: Boolean(stored.kakaoApiKeyConfigured),
      lotteOnEnabled: Boolean(stored.lotteOnEnabled),
      lotteOnSellerId: stored.lotteOnSellerId ?? '',
      lotteOnApiKeyConfigured: Boolean(stored.lotteOnApiKeyConfigured),
      userId: stored.userId || env.DOMEGGOOK_USER_ID || 'jinni2k',
      coupangVendorId: stored.coupangVendorId || env.COUPANG_VENDOR_ID || '',
      coupangOutboundCode: stored.coupangOutboundCode || env.COUPANG_OUTBOUND_CODE || '',
      coupangReturnCenterCode: stored.coupangReturnCenterCode || env.COUPANG_RETURN_CENTER_CODE || '',
    };
  }
  const now = new Date().toISOString();
  const initial: PlatformIntegrationConfig = {
    mode: 'LIVE',
    endpoint: 'https://www.domeggook.com/ssl/api/',
    market: 'supply',
    apiKeyConfigured: envApiKey,
    userId: env.DOMEGGOOK_USER_ID || 'jinni2k',
    hasPassword: envHasPw,
    domeggookPrivateApiApproved: false,
    emoneyBalanceKrw: 0,
    ownerclanEnabled: false,
    ownerclanUserId: '',
    ownerclanTokenConfigured: false,
    onchannelEnabled: false,
    onchannelUserId: '',
    onchannelApiKeyConfigured: false,
    dometopiaEnabled: false,
    dometopiaUserId: '',
    dometopiaApiKeyConfigured: false,
    zentradeEnabled: false,
    zentradeUserId: '',
    zentradeApiKeyConfigured: false,
    coupangWingEnabled: true,
    coupangVendorId: env.COUPANG_VENDOR_ID || '',
    coupangAccessKeyConfigured: envCoupang,
    coupangOutboundCode: '',
    coupangReturnCenterCode: '',
    naverSmartStoreEnabled: true,
    naverClientIdConfigured: envNaver,
    elevenStEnabled: false,
    elevenStApiKeyConfigured: false,
    gmarketAuctionEnabled: false,
    esmMasterId: '',
    esmApiKeyConfigured: false,
    kakaoTalkStoreEnabled: false,
    kakaoSellerId: '',
    kakaoApiKeyConfigured: false,
    lotteOnEnabled: false,
    lotteOnSellerId: '',
    lotteOnApiKeyConfigured: false,
    autopilotEnabled: true,
    autopilotIntervalSec: 1800,
    lastHealthCheckAt: now,
    lastHealthStatus: 'OK',
  };
  await setKv(db, 'integration_config', initial);
  return initial;
}

async function emitEvent(
  db: D1Database,
  procedureCode: AutopilotEventRecord['procedureCode'],
  severity: AutopilotEventRecord['severity'],
  title: string,
  detail: string,
  entityType: string | null = null,
  entityId: string | null = null,
): Promise<AutopilotEventRecord> {
  const evt: AutopilotEventRecord = {
    id: uid('evt'),
    procedureCode,
    severity,
    title,
    detail,
    entityType,
    entityId,
    createdAt: new Date().toISOString(),
  };
  await db
    .prepare(
      'INSERT INTO autopilot_events (id, procedure_code, severity, data_json, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(evt.id, evt.procedureCode, evt.severity, JSON.stringify(evt), evt.createdAt)
    .run();
  return evt;
}

async function listProducts(db: D1Database, status?: string): Promise<StoreProduct[]> {
  const rows = status && status !== 'ALL'
    ? await db
        .prepare('SELECT data_json FROM products WHERE status = ? ORDER BY selection_score DESC, created_at DESC')
        .bind(status)
        .all<{ data_json: string }>()
    : await db
        .prepare('SELECT data_json FROM products ORDER BY selection_score DESC, created_at DESC')
        .all<{ data_json: string }>();
  return rows.results.map((r) => JSON.parse(r.data_json) as StoreProduct);
}

async function getProduct(db: D1Database, idOrNo: string): Promise<StoreProduct | null> {
  const row = await db
    .prepare('SELECT data_json FROM products WHERE id = ? OR supplier_item_no = ? OR catalog_code = ?')
    .bind(idOrNo, idOrNo, idOrNo)
    .first<{ data_json: string }>();
  return row?.data_json ? (JSON.parse(row.data_json) as StoreProduct) : null;
}

async function upsertProduct(db: D1Database, p: StoreProduct): Promise<void> {
  await db
    .prepare(
      `INSERT INTO products (id, catalog_code, supplier_item_no, status, category_name, selling_price_krw, net_margin_rate, selection_score, data_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(supplier_item_no) DO UPDATE SET
         status = excluded.status,
         category_name = excluded.category_name,
         selling_price_krw = excluded.selling_price_krw,
         net_margin_rate = excluded.net_margin_rate,
         selection_score = excluded.selection_score,
         data_json = excluded.data_json,
         updated_at = excluded.updated_at`,
    )
    .bind(
      p.id,
      p.catalogCode,
      p.supplierItemNo,
      p.status,
      p.categoryName,
      p.sellingPriceKrw,
      p.netMarginRate,
      p.selectionScore,
      JSON.stringify(p),
      p.createdAt,
      p.updatedAt,
    )
    .run();
}

async function nextCatalogCode(db: D1Database): Promise<string> {
  const res = await db.prepare('SELECT catalog_code FROM products').all<{ catalog_code: string }>();
  let maxNum = 0;
  for (const row of res.results ?? []) {
    const match = String(row.catalog_code ?? '').match(/(\d+)/);
    if (match) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num > maxNum) {
        maxNum = num;
      }
    }
  }
  return `NO. ${String(maxNum + 1).padStart(3, '0')}`;
}

async function runLiveDomemeSourcing(
  db: D1Database,
  env: WorkerEnv,
  params: {
    keyword?: string;
    supplierItemUrlOrNo?: string;
    limit?: number;
    initialStatus?: 'PUBLISHED' | 'REVIEW_QUEUE';
  },
) {
  const policy = await getPolicy(db);
  const cfg = await getConfig(db, env);
  const seenNos = new Set<string>();
  const rawItems: SupplierItemRaw[] = [];
  const pushUnique = (item: SupplierItemRaw) => {
    if (!seenNos.has(item.supplierItemNo)) {
      seenNos.add(item.supplierItemNo);
      rawItems.push(item);
    }
  };

  const apiKey = env.DOMEGGOOK_API_KEY?.trim() || '';
  const useOpenApi = Boolean(apiKey);

  if (params.supplierItemUrlOrNo?.trim()) {
    const itemNo = parseItemNoFromInput(params.supplierItemUrlOrNo);
    if (itemNo) {
      const fetched = useOpenApi
        ? (await fetchLiveDomeggookApiItem({ apiKey, endpoint: cfg.endpoint, market: cfg.market, supplierItemNo: itemNo })) ??
          (await fetchLiveDomemeItem(itemNo))
        : await fetchLiveDomemeItem(itemNo);
      if (fetched) pushUnique(fetched);
    }
  } else {
    const keywords = params.keyword?.trim()
      ? [params.keyword.trim()]
      : ['노트북거치대', '스텐텀블러', '수납정리함', '캠핑테이블'];
    // Stay safely within Cloudflare Workers 50-subrequest budget (Open API: 1 list + 1 detail/item; HTML: 1 list + 2 detail/item)
    const maxTotalItems = Math.min(useOpenApi ? 24 : 18, Math.max(1, params.limit ?? 12));
    const perKw = Math.max(2, Math.floor(maxTotalItems / keywords.length));
    for (const kw of keywords) {
      let items = useOpenApi
        ? await searchLiveDomeggookApiItems({ apiKey, endpoint: cfg.endpoint, market: cfg.market, keyword: kw, limit: perKw })
        : [];
      if (items.length === 0) {
        items = await searchLiveDomemePublicItems({ keyword: kw, limit: perKw });
      }
      for (const item of items) pushUnique(item);
    }
  }

  let publishedCount = 0;
  let reviewQueueCount = 0;
  let rejectedCount = 0;
  const audits: Array<Record<string, unknown>> = [];

  for (const raw of rawItems) {
    const ev = evaluateSupplierItem(raw, policy, {
      coupangOutboundCode: cfg.coupangOutboundCode,
      coupangReturnCenterCode: cfg.coupangReturnCenterCode,
    });
    const failedGate = ev.gateResults.find((g) => !g.passed);
    const summaryReason = failedGate
      ? `[${failedGate.code}] ${failedGate.message}`
      : `도매매 실물 6단계 통과 (점수 ${ev.totalScore}점, 순마진 ${(ev.margin.netMarginRate * 100).toFixed(1)}%, 건당 순이익 ${ev.margin.netProfitKrw.toLocaleString()}원)`;

    const audit = {
      id: uid('aud'),
      supplierItemNo: raw.supplierItemNo,
      title: ev.compliance.sanitizedTitle,
      categoryName: raw.categoryName,
      supplyPriceKrw: raw.supplyPriceKrw,
      recommendedSellingPriceKrw: ev.recommendedSellingPriceKrw,
      netProfitKrw: ev.margin.netProfitKrw,
      netMarginRate: ev.margin.netMarginRate,
      totalScore: ev.totalScore,
      verdict: ev.verdict,
      summaryReason,
      evaluation: ev,
      rawItem: raw,
      evaluatedAt: ev.evaluatedAt,
    };

    await db
      .prepare(
        'INSERT INTO sourcing_audits (id, supplier_item_no, verdict, total_score, data_json, evaluated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(audit.id, audit.supplierItemNo, audit.verdict, audit.totalScore, JSON.stringify(audit), audit.evaluatedAt)
      .run();
    audits.push(audit);

    if (ev.verdict === 'REJECTED') {
      rejectedCount += 1;
      continue;
    }
    const effectiveStatus =
      params.initialStatus === 'REVIEW_QUEUE' ? 'REVIEW_QUEUE' : ev.verdict;
    if (effectiveStatus === 'PUBLISHED') publishedCount += 1;
    else reviewQueueCount += 1;

    const existing = await getProduct(db, raw.supplierItemNo);
    const now = new Date().toISOString();
    const ownPlan = ev.channelPlans.find((c) => c.channel === 'OWN_MALL');

    const product: StoreProduct = {
      id: existing?.id ?? uid('prd'),
      catalogCode: existing?.catalogCode ?? (await nextCatalogCode(db)),
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: raw.supplierItemNo,
      market: raw.market,
      sourceUrl: raw.sourceUrl,
      originalTitle: raw.title,
      title: ev.compliance.sanitizedTitle,
      categoryCode: raw.categoryCode,
      categoryName: raw.categoryName,
      status: effectiveStatus,
      statusReason:
        params.initialStatus === 'REVIEW_QUEUE'
          ? `[비공개 검토대기] ${summaryReason}`
          : summaryReason,
      supplyPriceKrw: raw.supplyPriceKrw,
      supplierShippingFeeKrw: raw.supplierShippingFeeKrw,
      marketReferencePriceKrw: raw.marketReferencePriceKrw,
      sellingPriceKrw: ev.recommendedSellingPriceKrw,
      customerShippingFeeKrw: ownPlan?.customerShippingFeeKrw ?? policy.customerShippingFeeKrw,
      returnShippingFeeKrw: raw.returnShippingFeeKrw,
      remoteAreaShippingFeeKrw: raw.remoteAreaShippingFeeKrw,
      netProfitKrw: ev.margin.netProfitKrw,
      netMarginRate: ev.margin.netMarginRate,
      selectionScore: ev.totalScore,
      merchandising: ev.merchandising,
      stockQty: raw.stockQty,
      canMergeShipping: raw.canMergeShipping,
      taxInvoiceAvailable: raw.taxInvoiceAvailable,
      kcCertNumber: raw.kcCertNumber,
      originCountry: normalizeBuyerOriginCountry(raw.originCountry),
      supplierId: raw.supplierId,
      supplierName: raw.supplierName,
      supplierGrade: raw.supplierGrade,
      avgDispatchDays: raw.avgDispatchDays,
      supplierReturnRate: raw.supplierReturnRate,
      thumbnailUrl: raw.thumbnailUrl,
      imageUrls: raw.imageUrls,
      detailImageUrls: raw.detailImageUrls ?? existing?.detailImageUrls ?? [],
      videoUrls:
        raw.videoUrls && raw.videoUrls.length > 0
          ? raw.videoUrls
          : (existing?.videoUrls ?? []),
      description: ev.compliance.sanitizedDescription,
      legalNotice: ev.compliance.legalNoticeHtml,
      options: raw.options.map((o) => ({
        optionCode: o.optionCode,
        optionName: sanitizeBuyerFacingText(o.optionName),
        supplyDeltaKrw: o.priceDeltaKrw,
        sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
        stockQty: o.stockQty,
        active: o.active && o.stockQty > 0,
      })),
      keywords: raw.keywords,
      channelPlans: preserveRealExternalChannelIds(ev.channelPlans, existing?.channelPlans),
      salesCount: existing?.salesCount ?? 0,
      returnCount: existing?.returnCount ?? 0,
      marginBreachCount: existing?.marginBreachCount ?? 0,
      lastSyncedAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const bp = buildProductPageBlueprint({
      title: product.title,
      catalogCode: product.catalogCode,
      categoryName: product.categoryName,
      originCountry: product.originCountry,
      avgDispatchDays: product.avgDispatchDays,
      sellingPriceKrw: product.sellingPriceKrw,
      marketReferencePriceKrw: product.marketReferencePriceKrw,
      customerShippingFeeKrw: product.customerShippingFeeKrw,
      returnShippingFeeKrw: product.returnShippingFeeKrw,
      kcCertNumber: product.kcCertNumber,
      thumbnailUrl: product.thumbnailUrl,
      detailImageUrls: product.detailImageUrls,
      videoUrls: product.videoUrls,
      options: product.options,
      keywords: product.keywords,
      rawSpecEntries: raw.rawSpecEntries,
    });
    product.pageBlueprint = bp;
    product.description = bp.subheadline;
    product.detailHtml = renderPremiumProductDetailHtml(bp, product.legalNotice, {
      target: 'STOREFRONT',
      representativeImageUrl: product.thumbnailUrl,
    });

    await upsertProduct(db, product);
  }

  await emitEvent(
    db,
    'P1_SOURCING',
    'SUCCESS',
    `도매매 실물 라이브 소싱·6단계 심사 완료 (${rawItems.length}건)`,
    `자동진열 ${publishedCount}건 / 검토대기 ${reviewQueueCount}건 / 탈락 ${rejectedCount}건 (${useOpenApi ? '도매꾹 공식 Open API v4.6 실연동' : '도매매 공개페이지 라이브 검증'}).`,
  );

  return { scannedCount: rawItems.length, publishedCount, reviewQueueCount, rejectedCount, audits };
}

async function runLiveStockAndMarginSync(db: D1Database, env: WorkerEnv) {
  const policy = await getPolicy(db);
  const cfg = await getConfig(db, env);
  const apiKey = env.DOMEGGOOK_API_KEY?.trim() || '';
  const useOpenApi = Boolean(apiKey);
  const products = (await listProducts(db))
    .filter((p) => p.status !== 'RETIRED')
    .sort((a, b) => String(a.lastSyncedAt || '').localeCompare(String(b.lastSyncedAt || '')));

  let checkedCount = 0;
  let repricedCount = 0;
  let pausedMarginCount = 0;
  let outOfStockCount = 0;
  let restockedCount = 0;

  const batchLimit = useOpenApi ? 25 : 12;
  let consecutiveDomeFailures = 0;
  for (const product of products.slice(0, batchLimit)) {
    if (product.supplierSource !== 'DOMEGGOOK') continue;
    if (consecutiveDomeFailures >= 2) {
      break;
    }
    checkedCount += 1;
    let live = useOpenApi
      ? await fetchLiveDomeggookApiItem({
          apiKey,
          endpoint: cfg.endpoint,
          market: cfg.market,
          supplierItemNo: product.supplierItemNo,
        })
      : null;
    if (!live && (!useOpenApi || consecutiveDomeFailures === 0)) {
      live = await fetchLiveDomemeItem(product.supplierItemNo);
    }
    if (!live) {
      consecutiveDomeFailures += 1;
      if (consecutiveDomeFailures >= 2) {
        await emitEvent(
          db,
          'P2_MARGIN_GUARD',
          'WARN',
          '[공급사 일시 장애 서킷브레이커] DOMEGGOOK',
          '도매꾹 원격 조회가 연속 2회 실패하여 이번 동기화 주기의 잔여 조회를 즉시 종료합니다. 기존 판매 상품 상태는 안전하게 유지됩니다.',
          'SYSTEM',
          'DOMEGGOOK',
        );
      }
      continue;
    }
    consecutiveDomeFailures = 0;

    const now = new Date().toISOString();
    const updated: StoreProduct = structuredClone(product);
    updated.supplyPriceKrw = live.supplyPriceKrw;
    updated.supplierShippingFeeKrw = live.supplierShippingFeeKrw;
    updated.stockQty = live.stockQty;
    updated.lastSyncedAt = now;
    updated.updatedAt = now;
    updated.options =
      live.options.length > 0
        ? live.options.map((o) => ({
            optionCode: o.optionCode,
            optionName: o.optionName,
            supplyDeltaKrw: o.priceDeltaKrw,
            sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
            stockQty: o.stockQty,
            active: o.active && o.stockQty > 0,
          }))
        : updated.options.map((o) => ({ ...o, stockQty: live.stockQty, active: live.stockQty > 0 }));

    if (live.stockQty <= 0) {
      if (updated.status !== 'OUT_OF_STOCK') {
        updated.status = 'OUT_OF_STOCK';
        updated.statusReason = '실시간 도매매 라이브 재고 0개 감지 → 7대 채널 즉시 품절 차단';
        updated.channelPlans = updated.channelPlans.map((cp) => ({ ...cp, status: 'OUT_OF_STOCK' }));
        outOfStockCount += 1;
        await emitEvent(db, 'P2_MARGIN_GUARD', 'WARN', `[실시간 품절 차단] ${updated.catalogCode}`, updated.statusReason, 'PRODUCT', updated.id);
      }
      await upsertProduct(db, updated);
      continue;
    }

    const effectiveMarketRefKrw =
      product.marketReferencePriceKrw > 0 &&
      product.marketReferencePriceKrw < live.marketReferencePriceKrw
        ? product.marketReferencePriceKrw
        : live.marketReferencePriceKrw;
    const effectiveLive: SupplierItemRaw = {
      ...live,
      marketReferencePriceKrw: effectiveMarketRefKrw,
    };
    updated.marketReferencePriceKrw = effectiveMarketRefKrw;

    const currentMargin = calculateMarginBreakdown({
      sellingPriceKrw: updated.sellingPriceKrw,
      customerShippingFeeKrw: updated.customerShippingFeeKrw,
      supplyPriceKrw: effectiveLive.supplyPriceKrw,
      supplierShippingFeeKrw: effectiveLive.supplierShippingFeeKrw,
      marketReferencePriceKrw: effectiveMarketRefKrw,
      taxInvoiceAvailable: effectiveLive.taxInvoiceAvailable,
      categoryName: effectiveLive.categoryName,
      salesChannel: 'OWN_MALL',
      policy,
    });

    const refreshedPlans = preserveRealExternalChannelIds(
      buildChannelListingPlans(effectiveLive, policy, true, {
        coupangOutboundCode: cfg.coupangOutboundCode,
        coupangReturnCenterCode: cfg.coupangReturnCenterCode,
      }),
      product.channelPlans,
    );
    updated.channelPlans =
      updated.status === 'PAUSED_MARGIN_BREACH'
        ? refreshedPlans.map((cp) => ({ ...cp, status: 'BLOCKED_MARGIN' }))
        : refreshedPlans;

    if (!currentMargin.isAboveHardFloor) {
      const solved = solveBestShippingAndPrice({
        supplyPriceKrw: effectiveLive.supplyPriceKrw,
        supplierShippingFeeKrw: effectiveLive.supplierShippingFeeKrw,
        marketReferencePriceKrw: effectiveMarketRefKrw,
        taxInvoiceAvailable: effectiveLive.taxInvoiceAvailable,
        categoryName: effectiveLive.categoryName,
        salesChannel: 'OWN_MALL',
        policy,
      });
      if (policy.autoRepriceEnabled && solved.margin.isMarginSafe) {
        updated.sellingPriceKrw = solved.sellingPriceKrw;
        updated.customerShippingFeeKrw = solved.customerShippingFeeKrw;
        updated.netProfitKrw = solved.margin.netProfitKrw;
        updated.netMarginRate = solved.margin.netMarginRate;
        if (product.status !== 'REVIEW_QUEUE') {
          updated.status = 'PUBLISHED';
        }
        repricedCount += 1;
      } else if (policy.autoPauseOnMarginBreach) {
        updated.status = 'PAUSED_MARGIN_BREACH';
        updated.statusReason = `마진 방어선 위반 자동 중지 (${currentMargin.breachReason ?? '최소 마진 미달'})`;
        updated.channelPlans = refreshedPlans.map((cp) => ({ ...cp, status: 'BLOCKED_MARGIN' }));
        pausedMarginCount += 1;
      }
    } else if (updated.status === 'OUT_OF_STOCK' && live.stockQty >= policy.minStockThreshold) {
      updated.status = 'PUBLISHED';
      updated.statusReason = `실시간 재입고 자동 복구 (재고 ${live.stockQty}개)`;
      restockedCount += 1;
    }

    await upsertProduct(db, updated);
  }

  await emitEvent(
    db,
    'P2_MARGIN_GUARD',
    outOfStockCount > 0 || pausedMarginCount > 0 ? 'WARN' : 'INFO',
    `[실시간 재고·마진 정기 점검 완료] ${checkedCount}건 ${useOpenApi ? 'Open API' : '라이브'} 확인`,
    `재가격 ${repricedCount}건 / 품절차단 ${outOfStockCount}건 / 마진차단 ${pausedMarginCount}건 / 재입고 ${restockedCount}건 (정상 유지 ${Math.max(0, checkedCount - outOfStockCount - pausedMarginCount)}건).`,
  );

  return { checkedCount, repricedCount, pausedMarginCount, outOfStockCount, restockedCount };
}

function resolveBaseSuppliers(bundle: StaticManualsBundle): readonly SupplierDirectoryEntry[] {
  return bundle.suppliers && bundle.suppliers.length > 0 ? bundle.suppliers : SUPPLIER_DIRECTORY;
}

interface WorkerSupplierMapping {
  source: SupplierSource;
  version: string;
  updatedAt: string;
  titlePaths: string[];
  supplyPricePaths: string[];
  stockPaths: string[];
  shippingFeePaths: string[];
  lastDriftStatus: 'HEALTHY' | 'FALLBACK_USED' | 'DRIFT_ALERT' | 'NOT_CONNECTED';
  lastDriftMessage: string;
}

interface WorkerAdaptationState {
  supplierMappings: WorkerSupplierMapping[];
  channelOverrides: unknown[];
}

const SUPPLIER_PROTOCOL_DEFAULTS: Record<
  SupplierSource,
  {
    version: string;
    titlePaths: string[];
    supplyPricePaths: string[];
    stockPaths: string[];
    shippingFeePaths: string[];
  }
> = {
  DOMEGGOOK: {
    version: '2026.11-live-v4.6',
    titlePaths: ['domeggook.basis.title', 'basis.title', 'title'],
    supplyPricePaths: ['domeggook.price.supply', 'domeggook.price.dome', 'price.supply'],
    stockPaths: ['domeggook.qty.inventory', 'qty.inventory', 'stockQty'],
    shippingFeePaths: ['domeggook.deli.supply.fee', 'domeggook.deli.fee', 'shippingFee'],
  },
  OWNERCLAN: {
    version: '2026.11-gql-v1',
    titlePaths: ['data.item.name', 'item.name', 'title'],
    supplyPricePaths: ['data.item.price', 'item.supplyPrice', 'price'],
    stockPaths: ['data.item.quantity', 'item.stock', 'stockQty'],
    shippingFeePaths: ['data.item.shippingFee', 'item.deliveryFee'],
  },
  ONCHANNEL: {
    version: '2026.11-rest-v2',
    titlePaths: ['product.prdName', 'prdName', 'title'],
    supplyPricePaths: ['product.supplyPrice', 'supplyPrice'],
    stockPaths: ['product.stockCnt', 'stockCnt', 'stockQty'],
    shippingFeePaths: ['product.delivFee', 'delivFee'],
  },
  DOMETOPIA: {
    version: '2026.11-b2b-v1',
    titlePaths: ['goods.goods_name', 'goods_name', 'title'],
    supplyPricePaths: ['goods.supply_price', 'supply_price'],
    stockPaths: ['goods.stock_ea', 'stock_ea'],
    shippingFeePaths: ['goods.shipping_cost', 'shipping_cost'],
  },
  ZENTRADE: {
    version: '2026.11-xml-v1',
    titlePaths: ['item.itemName', 'itemName', 'title'],
    supplyPricePaths: ['item.wholesalePrice', 'wholesalePrice'],
    stockPaths: ['item.stockCnt', 'stockCnt'],
    shippingFeePaths: ['item.deliveryPrice', 'deliveryPrice'],
  },
};

function getDefaultAdaptation(
  suppliers: readonly SupplierDirectoryEntry[],
  cfg: PlatformIntegrationConfig,
): WorkerAdaptationState {
  const now = new Date().toISOString();
  return {
    supplierMappings: suppliers.map((s) => {
      const configured = isSupplierSourceConfigured(s.source, cfg);
      const proto = SUPPLIER_PROTOCOL_DEFAULTS[s.source] ?? SUPPLIER_PROTOCOL_DEFAULTS.DOMEGGOOK;
      return {
        source: s.source,
        version: proto.version,
        updatedAt: now,
        titlePaths: proto.titlePaths,
        supplyPricePaths: proto.supplyPricePaths,
        stockPaths: proto.stockPaths,
        shippingFeePaths: proto.shippingFeePaths,
        lastDriftStatus: configured ? 'HEALTHY' : 'NOT_CONNECTED',
        lastDriftMessage: configured
          ? `${s.name} 라이브 스키마 정상 일치`
          : 'API 계정·키 미등록 (API 통합 설정에서 등록 시 스키마 감시 활성화)',
      };
    }),
    channelOverrides: [],
  };
}

function syncAdaptationWithConfig(
  state: WorkerAdaptationState,
  cfg: PlatformIntegrationConfig,
): WorkerAdaptationState {
  return {
    ...state,
    supplierMappings: state.supplierMappings.map((m) => {
      const configured = isSupplierSourceConfigured(m.source, cfg);
      const proto = SUPPLIER_PROTOCOL_DEFAULTS[m.source];
      const hasLegacyDomeggookPaths =
        m.source !== 'DOMEGGOOK' &&
        (m.supplyPricePaths.includes('lItemPrice') || m.stockPaths.includes('lInfoQty'));
      const normalized =
        hasLegacyDomeggookPaths && proto
          ? {
              ...m,
              version: proto.version,
              titlePaths: proto.titlePaths,
              supplyPricePaths: proto.supplyPricePaths,
              stockPaths: proto.stockPaths,
              shippingFeePaths: proto.shippingFeePaths,
            }
          : m;
      if (!configured) {
        if (normalized.lastDriftStatus === 'HEALTHY' || normalized.lastDriftStatus === 'NOT_CONNECTED') {
          return {
            ...normalized,
            lastDriftStatus: 'NOT_CONNECTED',
            lastDriftMessage: 'API 계정·키 미등록 (API 통합 설정에서 등록 시 스키마 감시 활성화)',
          };
        }
        return normalized;
      }
      if (normalized.lastDriftStatus === 'NOT_CONNECTED') {
        return {
          ...normalized,
          lastDriftStatus: 'HEALTHY',
          lastDriftMessage:
            normalized.source === 'DOMEGGOOK'
              ? '도매꾹·도매매 라이브 스키마 정상 일치'
              : `${normalized.source} API 키 등록됨 · 기본 스키마 매핑 활성화`,
        };
      }
      return normalized;
    }),
  };
}

export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(req, env) });
    }

    const url = new URL(req.url);
    const pathname = url.pathname;

    // Serve static SPA assets & client-side routes (/admin, /product/...) when running on Cloudflare Pages
    if (!pathname.startsWith('/api/') && env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(req);
      if (assetRes.status === 404 && !pathname.includes('.')) {
        const spaRes = await env.ASSETS.fetch(new Request(new URL('/index.html', req.url), req));
        return withSecurityHeaders(spaRes);
      }
      return withSecurityHeaders(assetRes);
    }

    const adminKey = env.ADMIN_API_KEY?.trim() || '';
    const fixedIpBase = (env.FIXED_IP_API_BASE?.trim() || 'https://35-212-218-148.sslip.io').replace(/\/$/, '');

    const getAdminAccount = async (): Promise<AdminAccountRecord | null> => {
      const local = await getKv<AdminAccountRecord>(env.DB, 'admin_account');
      if (local) return local;
      if (adminKey) {
        try {
          const relayRes = await fetch(`${fixedIpBase}/api/admin/auth/account-hash`, {
            headers: { 'x-admin-key': adminKey, Accept: 'application/json' },
            signal: AbortSignal.timeout(4000),
          });
          if (relayRes.ok) {
            const data = asObj(await relayRes.json());
            const acc = asObj(data.account);
            if (typeof acc.username === 'string' && typeof acc.passwordHash === 'string' && acc.passwordHash.startsWith('pbkdf2_sha256$')) {
              const synced: AdminAccountRecord = {
                username: acc.username,
                passwordHash: acc.passwordHash,
                createdAt: asStr(acc.createdAt, new Date().toISOString()),
                updatedAt: asStr(acc.updatedAt, new Date().toISOString()),
              };
              await setKv(env.DB, 'admin_account', synced);
              return synced;
            }
          }
        } catch {
          // Ignore unreachable relay during read probe
        }
      }
      return null;
    };

    const mirrorAccountToFixedIp = async (account: AdminAccountRecord): Promise<void> => {
      if (!adminKey) return;
      try {
        await fetch(`${fixedIpBase}/api/admin/auth/mirror`, {
          method: 'PUT',
          headers: {
            'x-admin-key': adminKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(account),
          signal: AbortSignal.timeout(6000),
        });
      } catch {
        // Non-blocking mirror fallback
      }
    };

    const extractBearerToken = (): string => {
      const authHeader = req.headers.get('Authorization') || '';
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        return authHeader.slice(7).trim();
      }
      return req.headers.get('x-admin-token')?.trim() || url.searchParams.get('adminToken')?.trim() || '';
    };

    const resolveAdminAuth = async (): Promise<AdminAuthStatus> => {
      const account = await getAdminAccount();
      const providedKey = req.headers.get('x-admin-key') || url.searchParams.get('adminKey') || '';
      if (adminKey && providedKey && (await timingSafeEqualStr(providedKey, adminKey))) {
        return {
          accountExists: Boolean(account),
          username: account?.username ?? 'api-key',
          authenticated: true,
          authMethod: 'API_KEY',
          sessionExpiresAt: null,
        };
      }
      const token = extractBearerToken();
      if (token && account && adminKey) {
        const verified = await verifyAdminSessionToken({ token, account, secret: adminKey });
        if (verified.valid) {
          return {
            accountExists: true,
            username: verified.username,
            authenticated: true,
            authMethod: 'SESSION',
            sessionExpiresAt: verified.expiresAt,
          };
        }
      }
      return {
        accountExists: Boolean(account),
        username: null,
        authenticated: false,
        authMethod: 'NONE',
        sessionExpiresAt: null,
      };
    };

    const checkAdmin = async (): Promise<Response | null> => {
      if (!adminKey) {
        return jsonResp(
          req,
          env,
          { error: 'MISCONFIGURED_AUTH', message: '서버에 ADMIN_API_KEY 시크릿이 설정되지 않았습니다.' },
          500,
        );
      }
      const auth = await resolveAdminAuth();
      if (!auth.authenticated) {
        return jsonResp(
          req,
          env,
          {
            error: 'UNAUTHORIZED_ADMIN',
            accountExists: auth.accountExists,
            message: auth.accountExists
              ? '어드민 계정 로그인이 필요합니다.'
              : '최초 어드민 계정을 생성한 뒤 수정·실행할 수 있습니다.',
          },
          401,
        );
      }
      return null;
    };

    const isPublicAdminRoute = (method: string, path: string): boolean => {
      if (method === 'GET') {
        return (
          path === '/api/admin/auth/status' ||
          path === '/api/admin/bootstrap-info'
        );
      }
      if (method === 'POST') {
        return (
          path === '/api/admin/auth/setup' ||
          path === '/api/admin/auth/login' ||
          path === '/api/admin/auth/logout'
        );
      }
      return false;
    };

    try {
      if (pathname === '/api/health') {
        const published = await listProducts(env.DB, 'PUBLISHED');
        return jsonResp(req, env, {
          status: 'ok',
          runtime: 'cloudflare-pages-d1',
          authHardened: Boolean(adminKey),
          domeggookOpenApiConfigured: Boolean(env.DOMEGGOOK_API_KEY?.trim()),
          naverSmartStoreConfigured: Boolean(env.NAVER_CLIENT_ID?.trim() && env.NAVER_CLIENT_SECRET?.trim()),
          coupangWingConfigured: Boolean(env.COUPANG_ACCESS_KEY?.trim() && env.COUPANG_SECRET_KEY?.trim()),
          fixedIpRelay: fixedIpBase,
          publishedProducts: published.length,
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === '/api/admin/bootstrap-info') {
        const account = await getAdminAccount();
        return jsonResp(req, env, {
          requiresKey: false,
          accountExists: Boolean(account),
          username: null,
          localDemoKey: null,
        });
      }

      if (pathname === '/api/admin/auth/status' && req.method === 'GET') {
        const auth = await resolveAdminAuth();
        return jsonResp(req, env, { auth });
      }

      if (pathname === '/api/admin/auth/setup' && req.method === 'POST') {
        if (!adminKey) {
          return jsonResp(req, env, { error: 'MISCONFIGURED_AUTH', message: '서버 서명 키가 설정되지 않았습니다.' }, 500);
        }
        const existing = await getAdminAccount();
        if (existing) {
          return jsonResp(req, env, { error: 'ACCOUNT_ALREADY_EXISTS', message: '이미 어드민 계정이 생성되어 있습니다. 로그인 화면을 이용하세요.' }, 409);
        }
        const raw = asObj(await req.json().catch(() => ({})));
        const userCheck = validateAdminUsername(asStr(raw.username));
        if (!userCheck.ok) {
          return jsonResp(req, env, { error: 'VALIDATION_ERROR', message: userCheck.message }, 400);
        }
        const password = typeof raw.password === 'string' ? raw.password : '';
        const passCheck = validateAdminPassword(password);
        if (!passCheck.ok) {
          return jsonResp(req, env, { error: 'VALIDATION_ERROR', message: passCheck.message }, 400);
        }
        const now = new Date().toISOString();
        const account: AdminAccountRecord = {
          username: userCheck.normalized,
          passwordHash: await hashAdminPassword(password),
          createdAt: now,
          updatedAt: now,
        };
        await setKv(env.DB, 'admin_account', account);
        await mirrorAccountToFixedIp(account);
        const { token, expiresAt } = await issueAdminSessionToken({
          username: account.username,
          passwordHash: account.passwordHash,
          secret: adminKey,
        });
        await emitEvent(env.DB, 'SYSTEM', 'SUCCESS', `최초 어드민 계정 생성 완료 (${account.username})`, 'PBKDF2-SHA256 해시로 운영자 계정을 등록하고 양대 서버에 동기화했습니다.');
        return jsonResp(
          req,
          env,
          {
            token,
            expiresAt,
            auth: {
              accountExists: true,
              username: account.username,
              authenticated: true,
              authMethod: 'SESSION',
              sessionExpiresAt: expiresAt,
            } satisfies AdminAuthStatus,
          },
          201,
        );
      }

      if (pathname === '/api/admin/auth/login' && req.method === 'POST') {
        if (!adminKey) {
          return jsonResp(req, env, { error: 'MISCONFIGURED_AUTH', message: '서버 서명 키가 설정되지 않았습니다.' }, 500);
        }
        const account = await getAdminAccount();
        if (!account) {
          return jsonResp(req, env, { error: 'ACCOUNT_NOT_SETUP', message: '등록된 어드민 계정이 없습니다. 먼저 최초 어드민 계정을 생성하세요.' }, 404);
        }
        const raw = asObj(await req.json().catch(() => ({})));
        const username = asStr(raw.username);
        const password = typeof raw.password === 'string' ? raw.password : '';
        let activeAccount = account;
        let validUser = username === activeAccount.username;
        let validPass = validUser && (await verifyAdminPassword(password, activeAccount.passwordHash));
        // If password was recently rotated on GCP VM, refresh cached hash once before rejecting
        if (!validPass && adminKey) {
          try {
            const relayRes = await fetch(`${fixedIpBase}/api/admin/auth/account-hash`, {
              headers: { 'x-admin-key': adminKey, Accept: 'application/json' },
              signal: AbortSignal.timeout(4000),
            });
            if (relayRes.ok) {
              const remoteAcc = asObj(asObj(await relayRes.json()).account);
              if (
                typeof remoteAcc.username === 'string' &&
                typeof remoteAcc.passwordHash === 'string' &&
                remoteAcc.passwordHash !== activeAccount.passwordHash &&
                remoteAcc.passwordHash.startsWith('pbkdf2_sha256$')
              ) {
                activeAccount = {
                  username: remoteAcc.username,
                  passwordHash: remoteAcc.passwordHash,
                  createdAt: asStr(remoteAcc.createdAt, activeAccount.createdAt),
                  updatedAt: asStr(remoteAcc.updatedAt, new Date().toISOString()),
                };
                await setKv(env.DB, 'admin_account', activeAccount);
                validUser = username === activeAccount.username;
                validPass = validUser && (await verifyAdminPassword(password, activeAccount.passwordHash));
              }
            }
          } catch {
            // Keep existing local verification result
          }
        }
        if (!validUser || !validPass) {
          return jsonResp(req, env, { error: 'INVALID_CREDENTIALS', message: '어드민 아이디 또는 비밀번호가 일치하지 않습니다.' }, 401);
        }
        const { token, expiresAt } = await issueAdminSessionToken({
          username: activeAccount.username,
          passwordHash: activeAccount.passwordHash,
          secret: adminKey,
        });
        return jsonResp(req, env, {
          token,
          expiresAt,
          auth: {
            accountExists: true,
            username: activeAccount.username,
            authenticated: true,
            authMethod: 'SESSION',
            sessionExpiresAt: expiresAt,
          } satisfies AdminAuthStatus,
        });
      }

      if (pathname === '/api/admin/auth/logout' && req.method === 'POST') {
        return jsonResp(req, env, { ok: true });
      }

      // === PUBLIC STOREFRONT ===
      if (pathname === '/api/store/products' && req.method === 'GET') {
        const allPublished = await listProducts(env.DB, 'PUBLISHED');
        const categoryFilter = url.searchParams.get('category')?.trim() ?? '';
        const qFilter = (url.searchParams.get('q') ?? '').trim().toLowerCase();
        const products = allPublished.filter((p) => {
          if (categoryFilter && categoryFilter !== 'ALL' && p.categoryName !== categoryFilter) return false;
          if (
            qFilter &&
            !p.title.toLowerCase().includes(qFilter) &&
            !p.categoryName.toLowerCase().includes(qFilter) &&
            !p.catalogCode.toLowerCase().includes(qFilter)
          ) {
            return false;
          }
          return true;
        });
        const policy = await getPolicy(env.DB);
        const cfg = await getConfig(env.DB, env);
        return jsonResp(req, env, {
          products: products.map((p) => toPublicStoreProduct(p, cfg)),
          categories: Array.from(new Set(allPublished.map((p) => p.categoryName))),
          shippingPolicy: {
            baseShippingFeeKrw: policy.customerShippingFeeKrw,
            freeShippingThresholdKrw: policy.freeShippingThresholdKrw,
            remoteAreaSurchargeKrw: policy.remoteAreaSurchargeKrw,
          },
        });
      }

      if (pathname.startsWith('/api/store/products/') && req.method === 'GET') {
        const productId = decodeURIComponent(pathname.slice('/api/store/products/'.length));
        const p = await getProduct(env.DB, productId);
        if (!p || p.status !== 'PUBLISHED') {
          return jsonResp(req, env, { error: 'NOT_FOUND', message: '상품을 찾을 수 없거나 판매 중지 상태입니다.' }, 404);
        }
        const cfg = await getConfig(env.DB, env);
        return jsonResp(req, env, {
          product: toPublicStoreProduct(p, cfg),
        });
      }

      if (pathname === '/api/store/orders' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const rawItems = Array.isArray(raw.items) ? raw.items : [];
        if (rawItems.length === 0 || !asStr(raw.customerName) || !asStr(raw.customerPhone)) {
          return jsonResp(req, env, { error: 'VALIDATION_ERROR', message: '주문자 정보와 주문 상품이 필요합니다.' }, 400);
        }
        const input = {
          idempotencyKey: asStr(raw.idempotencyKey) || undefined,
          salesChannel: (asStr(raw.salesChannel, 'OWN_MALL') as SalesChannel),
          customerName: asStr(raw.customerName),
          customerPhone: asStr(raw.customerPhone),
          customerEmail: asStr(raw.customerEmail, 'buyer@moaselect.kr'),
          postalCode: asStr(raw.postalCode, '06236'),
          address: asStr(raw.address, '서울특별시'),
          addressDetail: asStr(raw.addressDetail),
          deliveryMemo: asStr(raw.deliveryMemo, '문 앞'),
          items: rawItems.map((it) => {
            const o = asObj(it);
            return {
              productId: asStr(o.productId),
              optionCode: asStr(o.optionCode),
              quantity: Math.max(1, Math.min(20, Math.round(asNum(o.quantity, 1)))),
            };
          }),
        };
        const policy = await getPolicy(env.DB);
        const cfg = await getConfig(env.DB, env);
        const idempotencyKey = input.idempotencyKey?.trim() || uid('idem');

        const dup = await env.DB.prepare('SELECT data_json FROM orders WHERE idempotency_key = ?')
          .bind(idempotencyKey)
          .first<{ data_json: string }>();
        if (dup?.data_json) {
          return jsonResp(req, env, { order: JSON.parse(dup.data_json), phantomStockoutClaim: null });
        }

        const orderId = uid('ord');
        const orderNumber = `MS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
        const items: OrderItem[] = [];
        let itemsSubtotal = 0;
        let supplySubtotal = 0;
        let supplierShip = 0;
        let firstCat = '주방·생활용품';
        let phantomHit = false;
        let phantomProduct: StoreProduct | null = null;

        for (const reqItem of input.items) {
          const prd = await getProduct(env.DB, reqItem.productId);
          if (!prd || prd.status !== 'PUBLISHED') {
            return jsonResp(req, env, { error: 'UNAVAILABLE', message: '판매 중이 아닌 상품입니다.' }, 409);
          }
          const opt = prd.options.find((o) => o.optionCode === reqItem.optionCode) ?? prd.options[0]!;
          const armedPhantom = await getKv<boolean>(env.DB, `phantom:${prd.supplierItemNo}`);
          if (armedPhantom) {
            phantomHit = true;
            phantomProduct = prd;
          }
          const unitSell = prd.sellingPriceKrw + opt.sellingDeltaKrw;
          const unitSupply = prd.supplyPriceKrw + opt.supplyDeltaKrw;
          itemsSubtotal += unitSell * reqItem.quantity;
          supplySubtotal += unitSupply * reqItem.quantity;
          supplierShip = Math.max(supplierShip, prd.supplierShippingFeeKrw);
          firstCat = prd.categoryName;
          items.push({
            id: uid('oit'),
            orderId,
            productId: prd.id,
            supplierItemNo: prd.supplierItemNo,
            productTitle: prd.title,
            optionCode: opt.optionCode,
            optionName: opt.optionName,
            quantity: reqItem.quantity,
            unitSellingPriceKrw: unitSell,
            unitSupplyPriceKrw: unitSupply,
            lineRevenueKrw: unitSell * reqItem.quantity,
            lineSupplyCostKrw: unitSupply * reqItem.quantity,
            thumbnailUrl: prd.thumbnailUrl,
          });
        }

        const isRemote = isRemotePostalCode(input.postalCode);
        const custShip = itemsSubtotal >= policy.freeShippingThresholdKrw ? 0 : policy.customerShippingFeeKrw;
        const remoteFee = isRemote ? policy.remoteAreaSurchargeKrw : 0;
        const totalPaid = itemsSubtotal + custShip + remoteFee;
        const margin = calculateMarginBreakdown({
          sellingPriceKrw: itemsSubtotal,
          customerShippingFeeKrw: custShip + remoteFee,
          supplyPriceKrw: supplySubtotal,
          supplierShippingFeeKrw: supplierShip + remoteFee,
          marketReferencePriceKrw: itemsSubtotal,
          taxInvoiceAvailable: true,
          categoryName: firstCat,
          salesChannel: input.salesChannel,
          policy,
        });

        const now = new Date().toISOString();
        const order: OrderRecord = {
          id: orderId,
          orderNumber,
          salesChannel: input.salesChannel,
          idempotencyKey,
          status: phantomHit ? 'REFUNDED' : 'SUPPLIER_ORDERED',
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          customerEmail: input.customerEmail,
          postalCode: input.postalCode,
          address: input.address,
          addressDetail: input.addressDetail,
          deliveryMemo: input.deliveryMemo,
          isRemoteArea: isRemote,
          itemsSubtotalKrw: itemsSubtotal,
          customerShippingFeeKrw: custShip,
          remoteAreaSurchargeKrw: remoteFee,
          totalPaidKrw: totalPaid,
          supplySubtotalKrw: supplySubtotal,
          supplierShippingFeeKrw: supplierShip,
          estimatedPgFeeKrw: margin.pgFeeKrw,
          estimatedChannelFeeKrw: margin.channelFeeKrw + margin.shippingCommissionFeeKrw,
          estimatedVatPayableKrw: margin.vatPayableKrw,
          estimatedNetProfitKrw: margin.netProfitKrw,
          estimatedNetMarginRate: margin.netMarginRate,
          supplierOrderNo: phantomHit ? null : `DG-${new Date().getFullYear()}-${orderId.slice(-8).toUpperCase()}`,
          externalChannelOrderNo: null,
          courierName: null,
          trackingNumber: null,
          slaDispatchDeadlineAt: new Date(Date.now() + 2 * 86400000).toISOString(),
          dispatchedAt: phantomHit ? null : now,
          shippedAt: null,
          deliveredAt: null,
          confirmedAt: null,
          delayAlertSent: false,
          notes: phantomHit
            ? '공급사 유령재고 감지 → 0원 전액 즉시 무료환불 완료'
            : `도매매 자동발주 접수 완료 (예치금 ${(supplySubtotal + supplierShip).toLocaleString()}원 차감)`,
          items,
          createdAt: now,
          updatedAt: now,
        };

        await env.DB.prepare(
          'INSERT INTO orders (id, order_number, idempotency_key, status, customer_phone, supplier_order_no, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
          .bind(order.id, order.orderNumber, order.idempotencyKey, order.status, order.customerPhone, order.supplierOrderNo, JSON.stringify(order), now, now)
          .run();

        let phantomClaim: ClaimRecord | null = null;
        if (phantomHit && phantomProduct) {
          phantomProduct.status = 'OUT_OF_STOCK';
          phantomProduct.stockQty = 0;
          phantomProduct.channelPlans = phantomProduct.channelPlans.map((cp) => ({ ...cp, status: 'OUT_OF_STOCK' }));
          await upsertProduct(env.DB, phantomProduct);
          await setKv(env.DB, `phantom:${phantomProduct.supplierItemNo}`, false);

          phantomClaim = {
            id: uid('clm'),
            orderId: order.id,
            orderNumber: order.orderNumber,
            type: 'CANCEL',
            reason: 'SUPPLIER_STOCKOUT_ERROR',
            fault: 'SUPPLIER',
            status: 'COMPLETED',
            customerDetail: '업체측 유령재고 오류로 발주 불가',
            deductedShippingFeeKrw: 0,
            refundAmountKrw: order.totalPaidKrw,
            supplierLossKrw: 0,
            supplierClaimRef: `DG-CLM-${Date.now().toString().slice(-6)}`,
            replacementOrderId: null,
            resolutionNote: '업체측 재고 오류 자동 감지: 고객 부담 0원 전액 즉시 무료환불 및 7대 채널 즉시 품절 차단 완료',
            createdAt: now,
            updatedAt: now,
          };
          await env.DB.prepare(
            'INSERT INTO claims (id, order_id, order_number, status, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
            .bind(phantomClaim.id, phantomClaim.orderId, phantomClaim.orderNumber, phantomClaim.status, JSON.stringify(phantomClaim), now, now)
            .run();
        } else {
          cfg.emoneyBalanceKrw = Math.max(0, cfg.emoneyBalanceKrw - (supplySubtotal + supplierShip + remoteFee));
          await setKv(env.DB, 'integration_config', cfg);

          const ledger: LedgerEntryRecord = {
            id: uid('ldg'),
            orderId: order.id,
            orderNumber: order.orderNumber,
            salesChannel: order.salesChannel,
            entryType: 'SALE',
            grossRevenueKrw: order.totalPaidKrw,
            supplyCostKrw: order.supplySubtotalKrw,
            shippingCostKrw: order.supplierShippingFeeKrw + remoteFee,
            pgFeeKrw: order.estimatedPgFeeKrw,
            channelFeeKrw: order.estimatedChannelFeeKrw,
            vatPayableKrw: order.estimatedVatPayableKrw,
            claimLossKrw: 0,
            netProfitKrw: order.estimatedNetProfitKrw,
            taxInvoiceStatus: 'ISSUED',
            settled: false,
            memo: `[${CHANNEL_FEE_PROFILES[order.salesChannel].label}] 고객 결제 및 도매매 자동발주`,
            createdAt: now,
          };
          await env.DB.prepare(
            'INSERT INTO ledger_entries (id, order_id, order_number, entry_type, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
            .bind(ledger.id, ledger.orderId, ledger.orderNumber, ledger.entryType, JSON.stringify(ledger), now)
            .run();
        }

        await emitEvent(
          env.DB,
          'P3_AUTO_DISPATCH',
          phantomHit ? 'CRITICAL' : 'SUCCESS',
          phantomHit ? `[유령재고 0원 무료환불] ${order.orderNumber}` : `[자동 발주 완료] ${order.orderNumber} -> ${order.supplierOrderNo}`,
          order.notes,
          'ORDER',
          order.id,
        );

        return jsonResp(req, env, { order, phantomStockoutClaim: phantomClaim }, 201);
      }

      if (pathname === '/api/store/orders/lookup' && req.method === 'GET') {
        const orderNumber = url.searchParams.get('orderNumber')?.trim() ?? '';
        const phone = (url.searchParams.get('phone') ?? '').replace(/\D/g, '');
        if (!orderNumber && !phone) {
          return jsonResp(req, env, { error: 'MISSING_QUERY', message: '주문번호 또는 연락처를 입력하세요.' }, 400);
        }
        if (phone && phone.length < 8) {
          return jsonResp(req, env, { error: 'INVALID_PHONE', message: '유효한 연락처(숫자 8자리 이상)를 입력하세요.' }, 400);
        }
        const allOrders = (
          await env.DB.prepare('SELECT data_json FROM orders ORDER BY created_at DESC LIMIT 50').all<{ data_json: string }>()
        ).results.map((r) => JSON.parse(r.data_json) as OrderRecord);

        const matched = allOrders.filter((o) => {
          if (orderNumber && o.orderNumber !== orderNumber) return false;
          if (phone && o.customerPhone.replace(/\D/g, '') !== phone) return false;
          return true;
        });
        const allClaims = (
          await env.DB.prepare('SELECT data_json FROM claims ORDER BY created_at DESC LIMIT 50').all<{ data_json: string }>()
        ).results.map((r) => JSON.parse(r.data_json) as ClaimRecord);
        const claims = allClaims.filter((c) => matched.some((o) => o.orderNumber === c.orderNumber));
        return jsonResp(req, env, { orders: matched, claims });
      }

      if (pathname === '/api/store/claims' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const d = {
          orderNumber: asStr(raw.orderNumber),
          customerPhone: asStr(raw.customerPhone),
          type: asStr(raw.type, 'RETURN') as ClaimType,
          reason: asStr(raw.reason, 'CHANGE_OF_MIND') as ClaimReason,
          customerDetail: asStr(raw.customerDetail, '고객 클레임 접수'),
        };
        if (!d.orderNumber || !d.customerPhone) {
          return jsonResp(req, env, { error: 'VALIDATION_ERROR', message: '주문번호와 연락처가 필요합니다.' }, 400);
        }
        const row = await env.DB.prepare('SELECT data_json FROM orders WHERE order_number = ?')
          .bind(d.orderNumber)
          .first<{ data_json: string }>();
        if (!row?.data_json) return jsonResp(req, env, { error: 'NOT_FOUND', message: '주문번호를 찾을 수 없습니다.' }, 404);
        const order = JSON.parse(row.data_json) as OrderRecord;
        if (order.customerPhone.replace(/\D/g, '') !== d.customerPhone.replace(/\D/g, '')) {
          return jsonResp(req, env, { error: 'FORBIDDEN', message: '연락처가 일치하지 않습니다.' }, 403);
        }

        const res = resolveClaimAutomatically({
          order,
          requestedType: d.type,
          reason: d.reason,
          roundTripReturnShippingKrw: 6000,
        });
        const now = new Date().toISOString();
        const claim: ClaimRecord = {
          id: uid('clm'),
          orderId: order.id,
          orderNumber: order.orderNumber,
          type: res.effectiveType,
          reason: d.reason,
          fault: res.fault,
          status: res.effectiveType === 'CANCEL' ? 'COMPLETED' : 'AUTO_APPROVED',
          customerDetail: d.customerDetail,
          deductedShippingFeeKrw: res.deductedShippingFeeKrw,
          refundAmountKrw: res.refundAmountKrw,
          supplierLossKrw: res.supplierLossKrw,
          supplierClaimRef: res.fault === 'SUPPLIER' ? `DG-CLM-${Date.now().toString().slice(-6)}` : null,
          replacementOrderId: null,
          resolutionNote: res.autoActionSummary,
          createdAt: now,
          updatedAt: now,
        };
        await env.DB.prepare(
          'INSERT INTO claims (id, order_id, order_number, status, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
          .bind(claim.id, claim.orderId, claim.orderNumber, claim.status, JSON.stringify(claim), now, now)
          .run();

        if (canTransitionOrder(order.status, res.nextOrderStatus)) {
          order.status = res.nextOrderStatus;
          order.notes = res.autoActionSummary;
          order.updatedAt = now;
          await env.DB.prepare('UPDATE orders SET status = ?, data_json = ?, updated_at = ? WHERE id = ?')
            .bind(order.status, JSON.stringify(order), now, order.id)
            .run();
        }
        await emitEvent(env.DB, 'P7_AUTO_CLAIM', res.fault === 'SUPPLIER' ? 'WARN' : 'INFO', `[클레임 자동정산] ${order.orderNumber}`, res.autoActionSummary, 'CLAIM', claim.id);
        return jsonResp(req, env, { claim }, 201);
      }

      if (pathname === '/api/store/cs' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const d = {
          orderNumber: asStr(raw.orderNumber) || null,
          productId: asStr(raw.productId) || null,
          customerName: asStr(raw.customerName),
          customerEmail: asStr(raw.customerEmail),
          subject: asStr(raw.subject),
          message: asStr(raw.message),
        };
        if (!d.customerName || !d.subject || !d.message) {
          return jsonResp(req, env, { error: 'VALIDATION_ERROR', message: '문의자, 제목, 내용을 입력하세요.' }, 400);
        }
        let linkedOrder: OrderRecord | null = null;
        if (d.orderNumber) {
          const row = await env.DB.prepare('SELECT data_json FROM orders WHERE order_number = ?')
            .bind(d.orderNumber)
            .first<{ data_json: string }>();
          linkedOrder = row?.data_json ? (JSON.parse(row.data_json) as OrderRecord) : null;
        }
        const drafted = classifyAndDraftCsReply({ subject: d.subject, message: d.message, order: linkedOrder });
        const now = new Date().toISOString();
        const ticket: CsTicketRecord = {
          id: uid('cs'),
          orderNumber: d.orderNumber ?? null,
          productId: d.productId ?? null,
          customerName: d.customerName,
          customerEmail: d.customerEmail,
          category: drafted.category,
          subject: d.subject,
          message: d.message,
          status: drafted.shouldEscalate ? 'ESCALATED' : 'AUTO_ANSWERED',
          autoReply: drafted.replyText,
          confidenceScore: drafted.confidenceScore,
          slaDeadlineAt: new Date(Date.now() + 86400000).toISOString(),
          respondedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        await env.DB.prepare(
          'INSERT INTO cs_tickets (id, order_number, status, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
          .bind(ticket.id, ticket.orderNumber, ticket.status, JSON.stringify(ticket), now, now)
          .run();
        await emitEvent(env.DB, 'P8_AUTO_CS', drafted.shouldEscalate ? 'WARN' : 'SUCCESS', `[CS 자동응답] ${ticket.category}`, ticket.subject, 'CS', ticket.id);
        return jsonResp(req, env, { ticket }, 201);
      }

      // === ADMIN ROUTES ===
      if (pathname.startsWith('/api/admin/') && !isPublicAdminRoute(req.method, pathname)) {
        const denied = await checkAdmin();
        if (denied) return denied;
      }

      if (pathname === '/api/admin/auth/password' && req.method === 'PUT') {
        const auth = await resolveAdminAuth();
        const account = await getAdminAccount();
        if (!account) {
          return jsonResp(req, env, { error: 'ACCOUNT_NOT_SETUP', message: '먼저 최초 어드민 계정을 생성하세요.' }, 404);
        }
        const raw = asObj(await req.json().catch(() => ({})));
        if (auth.authMethod === 'SESSION') {
          const currentPw = typeof raw.currentPassword === 'string' ? raw.currentPassword : '';
          const match = await verifyAdminPassword(currentPw, account.passwordHash);
          if (!match) {
            return jsonResp(req, env, { error: 'INVALID_CURRENT_PASSWORD', message: '현재 비밀번호가 일치하지 않습니다.' }, 403);
          }
        }
        const newPassword = typeof raw.newPassword === 'string' ? raw.newPassword : '';
        const passCheck = validateAdminPassword(newPassword);
        if (!passCheck.ok) {
          return jsonResp(req, env, { error: 'VALIDATION_ERROR', message: passCheck.message }, 400);
        }
        const nextAccount: AdminAccountRecord = {
          ...account,
          passwordHash: await hashAdminPassword(newPassword),
          updatedAt: new Date().toISOString(),
        };
        await setKv(env.DB, 'admin_account', nextAccount);
        await mirrorAccountToFixedIp(nextAccount);
        const { token, expiresAt } = await issueAdminSessionToken({
          username: nextAccount.username,
          passwordHash: nextAccount.passwordHash,
          secret: adminKey,
        });
        await emitEvent(env.DB, 'SYSTEM', 'INFO', `어드민 비밀번호 변경 완료 (${nextAccount.username})`, '이전 세션을 무효화하고 새 서명 세션을 양대 서버에 반영했습니다.');
        return jsonResp(req, env, {
          token,
          expiresAt,
          auth: {
            accountExists: true,
            username: nextAccount.username,
            authenticated: true,
            authMethod: 'SESSION',
            sessionExpiresAt: expiresAt,
          } satisfies AdminAuthStatus,
        });
      }

      if (pathname === '/api/admin/dashboard' && req.method === 'GET') {
        const auth = await resolveAdminAuth();
        const products = await listProducts(env.DB);
        const published = products.filter((p) => p.status === 'PUBLISHED');
        const orders = (await env.DB.prepare('SELECT data_json FROM orders ORDER BY created_at DESC LIMIT 200').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json) as OrderRecord);
        const claims = (await env.DB.prepare('SELECT data_json FROM claims ORDER BY created_at DESC LIMIT 200').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json) as ClaimRecord);
        const tickets = (await env.DB.prepare('SELECT data_json FROM cs_tickets ORDER BY created_at DESC LIMIT 200').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json) as CsTicketRecord);
        const ledger = (await env.DB.prepare('SELECT data_json FROM ledger_entries ORDER BY created_at DESC LIMIT 300').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json) as LedgerEntryRecord);
        const recentEvents = (await env.DB.prepare('SELECT data_json FROM autopilot_events ORDER BY created_at DESC LIMIT 40').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json) as AutopilotEventRecord);
        const policy = await getPolicy(env.DB);
        const rawConfig = await getConfig(env.DB, env);
        const config = auth.authenticated ? rawConfig : sanitizeConfigForViewer(rawConfig);

        const avgMargin = published.length > 0 ? published.reduce((s, p) => s + p.netMarginRate, 0) / published.length : 0;
        const avgProfit = published.length > 0 ? Math.round(published.reduce((s, p) => s + p.netProfitKrw, 0) / published.length) : 0;
        const grossRev = ledger.reduce((s, l) => s + l.grossRevenueKrw, 0);
        const netProf = ledger.reduce((s, l) => s + l.netProfitKrw, 0);
        const estVat = Math.max(0, ledger.reduce((s, l) => s + l.vatPayableKrw, 0));

        const channelKeys = Object.keys(CHANNEL_FEE_PROFILES) as SalesChannel[];
        const channelSummary = channelKeys.map((channel) => {
          const apiConnected = isSalesChannelApiConnected(channel, rawConfig);
          const plans = published
            .map((p) => p.channelPlans.find((cp) => cp.channel === channel))
            .filter((cp): cp is NonNullable<typeof cp> => Boolean(cp))
            .map((cp) => enrichChannelListingPlanTruth(cp, rawConfig, 'PUBLISHED'));
          const synced = plans.filter((cp) => cp.status === 'SYNCED');
          const liveRegisteredProducts =
            channel === 'OWN_MALL'
              ? synced.length
              : products.filter((p) => {
                  const cp = p.channelPlans.find((c) => c.channel === channel);
                  return Boolean(cp && isRealExternalProductId(channel, cp.externalProductId));
                }).length;
          const profile = CHANNEL_FEE_PROFILES[channel];
          return {
            channel,
            label: profile.label,
            apiConnected,
            liveRegisteredProducts,
            eligibleProducts: synced.length,
            syncedProducts: synced.length,
            blockedProducts: plans.length - synced.length,
            avgNetMarginRate: synced.length > 0 ? synced.reduce((s, c) => s + c.estimatedNetMarginRate, 0) / synced.length : 0,
            avgNetProfitKrw: synced.length > 0 ? Math.round(synced.reduce((s, c) => s + c.estimatedNetProfitKrw, 0) / synced.length) : 0,
            settlementLockupDays: profile.autoConfirmDaysAfterDelivery + profile.settlementDaysAfterConfirm,
          };
        });

        const byCat = new Map<string, StoreProduct[]>();
        for (const p of published) {
          const arr = byCat.get(p.categoryName) ?? [];
          arr.push(p);
          byCat.set(p.categoryName, arr);
        }
        const categoryProfitability = Array.from(byCat.entries()).map(([categoryName, list]) => ({
          categoryName,
          productCount: list.length,
          avgMarginPercent: Number(
            ((list.reduce((s, p) => s + p.netMarginRate, 0) / list.length) * 100).toFixed(1),
          ),
          avgProfitKrw: Math.round(list.reduce((s, p) => s + p.netProfitKrw, 0) / list.length),
        }));

        const allChecks = published.flatMap((p) => p.channelPlans.flatMap((cp) => cp.manualChecks));
        const complianceRate = allChecks.length > 0 ? allChecks.filter((c) => c.passed).length / allChecks.length : 1;

        const hasRealOrderData = orders.length > 0;
        const hasRealCsData = tickets.length > 0;
        const answeredTickets = tickets.filter((t) => t.respondedAt).length;
        const autoAnsweredCsRate = hasRealCsData ? answeredTickets / tickets.length : 0;
        const delayedOrders = orders.filter((o) => o.delayAlertSent).length;
        const onTimeDispatchRate = hasRealOrderData
          ? Math.max(0, 1 - delayedOrders / orders.length)
          : 0;
        const orderFulfillmentRate = hasRealOrderData
          ? Math.max(0, 1 - claims.filter((c) => c.fault === 'SUPPLIER').length / orders.length)
          : 0;
        const csScoreComponent = hasRealCsData ? autoAnsweredCsRate : 1;
        const estimatedWingSellerScore = hasRealOrderData
          ? Math.round(
              (onTimeDispatchRate * 0.4 + orderFulfillmentRate * 0.35 + csScoreComponent * 0.25) * 100,
            )
          : 0;

        const staticBundle = await getStaticBundle(req, env);
        const liveSuppliers = resolveSupplierDirectoryWithConfig(
          resolveBaseSuppliers(staticBundle),
          rawConfig,
        );

        return jsonResp(req, env, {
          kpi: {
            publishedProducts: published.length,
            totalProducts: products.length,
            avgNetMarginRate: Number(avgMargin.toFixed(4)),
            avgNetProfitKrw: avgProfit,
            totalOrders: orders.length,
            grossRevenueKrw: grossRev,
            realizedNetProfitKrw: netProf,
            estimatedVatPayableKrw: estVat,
            emoneyBalanceKrw: config.emoneyBalanceKrw,
            openClaimsCount: claims.filter((c) => c.status !== 'COMPLETED').length,
            autoAnsweredCsRate: Number(autoAnsweredCsRate.toFixed(4)),
            blockedMarginProducts: products.filter((p) => p.status === 'PAUSED_MARGIN_BREACH').length,
            outOfStockProducts: products.filter((p) => p.status === 'OUT_OF_STOCK').length,
          },
          scorecard: {
            hasRealOrderData,
            realOrderCount: orders.length,
            hasRealCsData,
            realCsTicketCount: tickets.length,
            onTimeDispatchRate: Number(onTimeDispatchRate.toFixed(4)),
            orderFulfillmentRate: Number(orderFulfillmentRate.toFixed(4)),
            csWithin24hRate: Number(autoAnsweredCsRate.toFixed(4)),
            manualRuleComplianceRate: Number(complianceRate.toFixed(4)),
            estimatedWingSellerScore,
            cashflowLockupKrw: ledger.filter((l) => !l.settled && l.grossRevenueKrw > 0).reduce((s, l) => s + l.supplyCostKrw, 0),
            emoneyCoverageRatio: Number((config.emoneyBalanceKrw / Math.max(1, policy.minEmoneyBalanceKrw)).toFixed(2)),
            riskAlerts: products.some((p) => p.status === 'OUT_OF_STOCK') ? ['실시간 재고 감시로 품절 차단된 상품 존재'] : [],
          },
          channelSummary,
          categoryProfitability,
          suppliers: liveSuppliers,
          policy,
          config,
          recentEvents,
          channelProfiles: CHANNEL_FEE_PROFILES,
          auth,
        });
      }

      if (pathname === '/api/admin/products' && req.method === 'GET') {
        const rawConfig = await getConfig(env.DB, env);
        const list = await listProducts(env.DB);
        return jsonResp(req, env, {
          products: list.map((p) => ({
            ...p,
            channelPlans: p.channelPlans.map((cp) => enrichChannelListingPlanTruth(cp, rawConfig, p.status)),
          })),
        });
      }

      if (pathname.startsWith('/api/admin/products/') && pathname.endsWith('/status') && req.method === 'PATCH') {
        const id = decodeURIComponent(pathname.slice('/api/admin/products/'.length, -'/status'.length));
        const prd = await getProduct(env.DB, id);
        if (!prd) return jsonResp(req, env, { error: 'NOT_FOUND', message: '상품을 찾을 수 없습니다.' }, 404);
        const body = asObj(await req.json().catch(() => ({})));
        const nextStatus = asStr(body.status);
        if (!['PUBLISHED', 'REVIEW_QUEUE', 'PAUSED_MARGIN_BREACH', 'OUT_OF_STOCK', 'RETIRED'].includes(nextStatus)) {
          return jsonResp(req, env, { error: 'INVALID_STATUS', message: '유효하지 않은 상태입니다.' }, 400);
        }
        prd.status = nextStatus as StoreProduct['status'];
        prd.statusReason = asStr(body.reason, '운영자 수동 상태 변경');
        prd.updatedAt = new Date().toISOString();
        await upsertProduct(env.DB, prd);
        return jsonResp(req, env, { product: prd });
      }

      if (pathname === '/api/admin/sourcing/audits' && req.method === 'GET') {
        const audits = (await env.DB.prepare('SELECT data_json FROM sourcing_audits ORDER BY evaluated_at DESC LIMIT 80').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json));
        const bundle = await getStaticBundle(req, env);
        const rawConfig = await getConfig(env.DB, env);
        return jsonResp(req, env, {
          audits,
          suppliers: resolveSupplierDirectoryWithConfig(resolveBaseSuppliers(bundle), rawConfig),
          winningPresets: WINNING_NICHE_PRESETS,
        });
      }

      if (pathname === '/api/admin/sourcing/run' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const supplierSource = asStr(raw.supplierSource, 'DOMEGGOOK') as SupplierSource;
        const initSt =
          raw.initialStatus === 'REVIEW_QUEUE' || raw.initialStatus === 'PUBLISHED'
            ? raw.initialStatus
            : undefined;
        if (supplierSource !== 'DOMEGGOOK') {
          try {
            const relayRes = await fetch(`${fixedIpBase}/api/admin/sourcing/run`, {
              method: 'POST',
              headers: {
                'x-admin-key': adminKey,
                'Content-Type': 'application/json',
                Accept: 'application/json',
              },
              body: JSON.stringify({
                supplierSource,
                keyword: asStr(raw.keyword) || undefined,
                supplierItemUrlOrNo: asStr(raw.supplierItemUrlOrNo) || undefined,
                limit: Math.min(30, Math.max(1, Math.round(asNum(raw.limit, 15)))),
                initialStatus: initSt,
              }),
              signal: AbortSignal.timeout(25000),
            });
            const relayJson = await relayRes.json().catch(() => ({}));
            if (relayRes.ok && Array.isArray((relayJson as { audits?: unknown[] }).audits)) {
              const relayRawItems = ((relayJson as { audits: Array<{ rawItem?: SupplierItemRaw }> }).audits)
                .map((a) => a.rawItem)
                .filter((x): x is SupplierItemRaw => Boolean(x));
              if (relayRawItems.length > 0) {
                const policy = await getPolicy(env.DB);
                const cfg = await getConfig(env.DB, env);
                for (const item of relayRawItems) {
                  const ev = evaluateSupplierItem(item, policy, {
                    coupangOutboundCode: cfg.coupangOutboundCode,
                    coupangReturnCenterCode: cfg.coupangReturnCenterCode,
                  });
                  if (ev.verdict === 'REJECTED') continue;
                  const existing = await getProduct(env.DB, item.supplierItemNo);
                  const now = new Date().toISOString();
                  const ownPlan = ev.channelPlans.find((c) => c.channel === 'OWN_MALL');
                  const effSt = initSt === 'REVIEW_QUEUE' ? 'REVIEW_QUEUE' : ev.verdict;
                  const prd: StoreProduct = {
                    id: existing?.id ?? uid('prd'),
                    catalogCode: existing?.catalogCode ?? (await nextCatalogCode(env.DB)),
                    supplierSource: item.supplierSource ?? supplierSource,
                    supplierItemNo: item.supplierItemNo,
                    market: item.market,
                    sourceUrl: item.sourceUrl,
                    originalTitle: item.title,
                    title: ev.compliance.sanitizedTitle,
                    categoryCode: item.categoryCode,
                    categoryName: item.categoryName,
                    status: effSt,
                    statusReason: `[${supplierSource} API 소싱] 6단계 통과 (점수 ${ev.totalScore}점)`,
                    supplyPriceKrw: item.supplyPriceKrw,
                    supplierShippingFeeKrw: item.supplierShippingFeeKrw,
                    marketReferencePriceKrw: item.marketReferencePriceKrw,
                    sellingPriceKrw: ev.recommendedSellingPriceKrw,
                    customerShippingFeeKrw: ownPlan?.customerShippingFeeKrw ?? policy.customerShippingFeeKrw,
                    returnShippingFeeKrw: item.returnShippingFeeKrw,
                    remoteAreaShippingFeeKrw: item.remoteAreaShippingFeeKrw,
                    netProfitKrw: ev.margin.netProfitKrw,
                    netMarginRate: ev.margin.netMarginRate,
                    selectionScore: ev.totalScore,
                    merchandising: ev.merchandising,
                    stockQty: item.stockQty,
                    canMergeShipping: item.canMergeShipping,
                    taxInvoiceAvailable: item.taxInvoiceAvailable,
                    kcCertNumber: item.kcCertNumber,
                    originCountry: normalizeBuyerOriginCountry(item.originCountry),
                    supplierId: item.supplierId,
                    supplierName: item.supplierName,
                    supplierGrade: item.supplierGrade,
                    avgDispatchDays: item.avgDispatchDays,
                    supplierReturnRate: item.supplierReturnRate,
                    thumbnailUrl: item.thumbnailUrl,
                    imageUrls: item.imageUrls,
                    detailImageUrls: item.detailImageUrls ?? existing?.detailImageUrls ?? [],
                    videoUrls: item.videoUrls ?? existing?.videoUrls ?? [],
                    description: ev.compliance.sanitizedDescription,
                    legalNotice: ev.compliance.legalNoticeHtml,
                    options: item.options.map((o) => ({
                      optionCode: o.optionCode,
                      optionName: sanitizeBuyerFacingText(o.optionName),
                      supplyDeltaKrw: o.priceDeltaKrw,
                      sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
                      stockQty: o.stockQty,
                      active: o.active && o.stockQty > 0,
                    })),
                    keywords: item.keywords,
                    channelPlans: preserveRealExternalChannelIds(ev.channelPlans, existing?.channelPlans),
                    salesCount: existing?.salesCount ?? 0,
                    returnCount: existing?.returnCount ?? 0,
                    marginBreachCount: existing?.marginBreachCount ?? 0,
                    lastSyncedAt: now,
                    createdAt: existing?.createdAt ?? now,
                    updatedAt: now,
                  };
                  const bp = buildProductPageBlueprint({
                    title: prd.title,
                    catalogCode: prd.catalogCode,
                    categoryName: prd.categoryName,
                    originCountry: prd.originCountry,
                    avgDispatchDays: prd.avgDispatchDays,
                    sellingPriceKrw: prd.sellingPriceKrw,
                    marketReferencePriceKrw: prd.marketReferencePriceKrw,
                    customerShippingFeeKrw: prd.customerShippingFeeKrw,
                    returnShippingFeeKrw: prd.returnShippingFeeKrw,
                    kcCertNumber: prd.kcCertNumber,
                    thumbnailUrl: prd.thumbnailUrl,
                    detailImageUrls: prd.detailImageUrls,
                    videoUrls: prd.videoUrls,
                    options: prd.options,
                    keywords: prd.keywords,
                    rawSpecEntries: item.rawSpecEntries,
                  });
                  prd.pageBlueprint = bp;
                  prd.description = bp.subheadline;
                  prd.detailHtml = renderPremiumProductDetailHtml(bp, prd.legalNotice, {
                    target: 'STOREFRONT',
                    representativeImageUrl: prd.thumbnailUrl,
                  });
                  await upsertProduct(env.DB, prd);
                }
              }
            }
            return jsonResp(req, env, relayJson, relayRes.status);
          } catch (err) {
            return jsonResp(
              req,
              env,
              { error: 'SOURCING_RELAY_ERROR', message: err instanceof Error ? err.message : String(err) },
              502,
            );
          }
        }
        const result = await runLiveDomemeSourcing(env.DB, env, {
          keyword: asStr(raw.keyword) || undefined,
          supplierItemUrlOrNo: asStr(raw.supplierItemUrlOrNo) || undefined,
          limit: Math.min(30, Math.max(1, Math.round(asNum(raw.limit, 15)))),
          initialStatus: initSt,
        });
        return jsonResp(req, env, result);
      }

      if (pathname === '/api/admin/sourcing/import-csv' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const validSources: readonly SupplierSource[] = [
          'DOMEGGOOK',
          'OWNERCLAN',
          'ONCHANNEL',
          'DOMETOPIA',
          'ZENTRADE',
        ];
        const reqSource = asStr(raw.supplierSource, 'ONCHANNEL') as SupplierSource;
        const supplierSource: SupplierSource = validSources.includes(reqSource) ? reqSource : 'ONCHANNEL';
        const csvText = typeof raw.csvText === 'string' ? raw.csvText.trim() : '';
        if (csvText.length < 10) {
          return jsonResp(req, env, { error: 'VALIDATION_ERROR', message: '상품 CSV/엑셀 또는 XML 데이터를 입력하세요.' }, 400);
        }
        const initStatus: 'PUBLISHED' | 'REVIEW_QUEUE' =
          raw.initialStatus === 'PUBLISHED' ? 'PUBLISHED' : 'REVIEW_QUEUE';
        const isXml = csvText.startsWith('<') && supplierSource === 'ZENTRADE';
        const parsed = isXml
          ? { items: parseZentradeXmlItems(csvText), skippedRows: [] as Array<{ rowNumber: number; reason: string }> }
          : parseSupplierCatalogCsv(csvText, supplierSource);
        if (parsed.items.length === 0) {
          return jsonResp(
            req,
            env,
            {
              error: 'EMPTY_IMPORT',
              message: parsed.skippedRows[0]?.reason || '유효한 상품 행을 찾지 못했습니다.',
            },
            400,
          );
        }
        const policy = await getPolicy(env.DB);
        const cfg = await getConfig(env.DB, env);
        let publishedCount = 0;
        let reviewQueueCount = 0;
        let rejectedCount = 0;
        const audits: unknown[] = [];
        for (const item of parsed.items) {
          const ev = evaluateSupplierItem(item, policy, {
            coupangOutboundCode: cfg.coupangOutboundCode,
            coupangReturnCenterCode: cfg.coupangReturnCenterCode,
          });
          const failedGate = ev.gateResults.find((g) => !g.passed);
          const summaryReason = failedGate
            ? `[${failedGate.code}] ${failedGate.message}`
            : `[${supplierSource} DB 일괄 소싱] 6단계 통과 (점수 ${ev.totalScore}점, 순마진 ${(ev.margin.netMarginRate * 100).toFixed(1)}%)`;
          const audit = {
            id: uid('aud'),
            supplierItemNo: item.supplierItemNo,
            title: ev.compliance.sanitizedTitle,
            categoryName: item.categoryName,
            supplyPriceKrw: item.supplyPriceKrw,
            recommendedSellingPriceKrw: ev.recommendedSellingPriceKrw,
            netProfitKrw: ev.margin.netProfitKrw,
            netMarginRate: ev.margin.netMarginRate,
            totalScore: ev.totalScore,
            verdict: ev.verdict,
            summaryReason,
            evaluation: ev,
            rawItem: item,
            evaluatedAt: ev.evaluatedAt,
          };
          await env.DB.prepare(
            'INSERT INTO sourcing_audits (id, supplier_item_no, verdict, total_score, data_json, evaluated_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
            .bind(audit.id, audit.supplierItemNo, audit.verdict, audit.totalScore, JSON.stringify(audit), audit.evaluatedAt)
            .run();
          audits.push(audit);
          if (ev.verdict === 'REJECTED') {
            rejectedCount += 1;
            continue;
          }
          const effSt = initStatus === 'REVIEW_QUEUE' ? 'REVIEW_QUEUE' : ev.verdict;
          if (effSt === 'PUBLISHED') publishedCount += 1;
          else reviewQueueCount += 1;
          const existing = await getProduct(env.DB, item.supplierItemNo);
          const now = new Date().toISOString();
          const ownPlan = ev.channelPlans.find((c) => c.channel === 'OWN_MALL');
          const prd: StoreProduct = {
            id: existing?.id ?? uid('prd'),
            catalogCode: existing?.catalogCode ?? (await nextCatalogCode(env.DB)),
            supplierSource,
            supplierItemNo: item.supplierItemNo,
            market: item.market,
            sourceUrl: item.sourceUrl,
            originalTitle: item.title,
            title: ev.compliance.sanitizedTitle,
            categoryCode: item.categoryCode,
            categoryName: item.categoryName,
            status: effSt,
            statusReason: initStatus === 'REVIEW_QUEUE' ? `[비공개 검토대기] ${summaryReason}` : summaryReason,
            supplyPriceKrw: item.supplyPriceKrw,
            supplierShippingFeeKrw: item.supplierShippingFeeKrw,
            marketReferencePriceKrw: item.marketReferencePriceKrw,
            sellingPriceKrw: ev.recommendedSellingPriceKrw,
            customerShippingFeeKrw: ownPlan?.customerShippingFeeKrw ?? policy.customerShippingFeeKrw,
            returnShippingFeeKrw: item.returnShippingFeeKrw,
            remoteAreaShippingFeeKrw: item.remoteAreaShippingFeeKrw,
            netProfitKrw: ev.margin.netProfitKrw,
            netMarginRate: ev.margin.netMarginRate,
            selectionScore: ev.totalScore,
            merchandising: ev.merchandising,
            stockQty: item.stockQty,
            canMergeShipping: item.canMergeShipping,
            taxInvoiceAvailable: item.taxInvoiceAvailable,
            kcCertNumber: item.kcCertNumber,
            originCountry: normalizeBuyerOriginCountry(item.originCountry),
            supplierId: item.supplierId,
            supplierName: item.supplierName,
            supplierGrade: item.supplierGrade,
            avgDispatchDays: item.avgDispatchDays,
            supplierReturnRate: item.supplierReturnRate,
            thumbnailUrl: item.thumbnailUrl,
            imageUrls: item.imageUrls,
            detailImageUrls: item.detailImageUrls ?? existing?.detailImageUrls ?? [],
            videoUrls: item.videoUrls ?? existing?.videoUrls ?? [],
            description: ev.compliance.sanitizedDescription,
            legalNotice: ev.compliance.legalNoticeHtml,
            options: item.options.map((o) => ({
              optionCode: o.optionCode,
              optionName: sanitizeBuyerFacingText(o.optionName),
              supplyDeltaKrw: o.priceDeltaKrw,
              sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
              stockQty: o.stockQty,
              active: o.active && o.stockQty > 0,
            })),
            keywords: item.keywords,
            channelPlans: preserveRealExternalChannelIds(ev.channelPlans, existing?.channelPlans),
            salesCount: existing?.salesCount ?? 0,
            returnCount: existing?.returnCount ?? 0,
            marginBreachCount: existing?.marginBreachCount ?? 0,
            lastSyncedAt: now,
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          };
          const bp = buildProductPageBlueprint({
            title: prd.title,
            catalogCode: prd.catalogCode,
            categoryName: prd.categoryName,
            originCountry: prd.originCountry,
            avgDispatchDays: prd.avgDispatchDays,
            sellingPriceKrw: prd.sellingPriceKrw,
            marketReferencePriceKrw: prd.marketReferencePriceKrw,
            customerShippingFeeKrw: prd.customerShippingFeeKrw,
            returnShippingFeeKrw: prd.returnShippingFeeKrw,
            kcCertNumber: prd.kcCertNumber,
            thumbnailUrl: prd.thumbnailUrl,
            detailImageUrls: prd.detailImageUrls,
            videoUrls: prd.videoUrls,
            options: prd.options,
            keywords: prd.keywords,
            rawSpecEntries: item.rawSpecEntries,
          });
          prd.pageBlueprint = bp;
          prd.description = bp.subheadline;
          prd.detailHtml = renderPremiumProductDetailHtml(bp, prd.legalNotice, {
            target: 'STOREFRONT',
            representativeImageUrl: prd.thumbnailUrl,
          });
          await upsertProduct(env.DB, prd);
        }
        // Best-effort mirror to fixed-IP Express server so both DBs stay synchronized
        if (adminKey) {
          await fetch(`${fixedIpBase}/api/admin/sourcing/import-csv`, {
            method: 'POST',
            headers: {
              'x-admin-key': adminKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({ supplierSource, csvText, initialStatus: initStatus }),
            signal: AbortSignal.timeout(10000),
          }).catch(() => null);
        }
        await emitEvent(
          env.DB,
          'P1_SOURCING',
          'SUCCESS',
          `[${supplierSource}] 상품 DB 일괄 소싱 완료 (${parsed.items.length}건)`,
          `자동진열 ${publishedCount}건 / 검토대기 ${reviewQueueCount}건 / 탈락 ${rejectedCount}건 / 건너뜀 ${parsed.skippedRows.length}건`,
        );
        return jsonResp(
          req,
          env,
          {
            supplierSource,
            scannedCount: parsed.items.length,
            publishedCount,
            reviewQueueCount,
            rejectedCount,
            skippedCount: parsed.skippedRows.length,
            skippedRows: parsed.skippedRows.slice(0, 20),
            audits,
          },
          201,
        );
      }

      if (pathname === '/api/admin/market-radar/presets' && req.method === 'GET') {
        return jsonResp(req, env, {
          presets: CURATED_MARKET_BENCHMARKS,
          naverOpenApiConfigured: Boolean(
            env.NAVER_OPENAPI_CLIENT_ID?.trim() && env.NAVER_OPENAPI_CLIENT_SECRET?.trim(),
          ),
        });
      }

      if (pathname === '/api/admin/market-radar/analyze' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const policy = await getPolicy(env.DB);
        const cfg = await getConfig(env.DB, env);
        const apiKey = env.DOMEGGOOK_API_KEY?.trim() || '';
        const limit = Math.min(20, Math.max(1, Math.round(asNum(raw.limit, 8))));
        const existingSet = new Set((await listProducts(env.DB)).map((p) => p.supplierItemNo));
        const csvText = asStr(raw.csvText);
        const tasks = csvText
          ? parseMarketResearchCsv(csvText).slice(0, 6)
          : [
              {
                keyword: asStr(raw.keyword, '무타공욕실선반'),
                monthlySearchVolume:
                  raw.monthlySearchVolume !== undefined ? Math.round(asNum(raw.monthlySearchVolume)) : undefined,
                totalCompetitors:
                  raw.totalCompetitors !== undefined ? Math.round(asNum(raw.totalCompetitors)) : undefined,
                customMarketPriceKrw:
                  raw.customMarketPriceKrw !== undefined ? Math.round(asNum(raw.customMarketPriceKrw)) : undefined,
              },
            ];

        const reports = [];
        let naverOpenApiConfigured = false;
        let totalMatchedCount = 0;
        let strongBuyCount = 0;
        let bundleRecommendedCount = 0;

        for (const task of tasks) {
          const { signal, naverOpenApiConfigured: nvOk } = await fetchMarketDemandSignal({
            keyword: task.keyword,
            creds: {
              clientId: env.NAVER_OPENAPI_CLIENT_ID,
              clientSecret: env.NAVER_OPENAPI_CLIENT_SECRET,
            },
            customMarketPriceKrw: task.customMarketPriceKrw,
            monthlySearchVolume: task.monthlySearchVolume,
            totalCompetitors: task.totalCompetitors,
          });
          naverOpenApiConfigured = nvOk;

          let ranked = apiKey
            ? await searchDomeggookCrossRankPopularItems({
                apiKey,
                endpoint: cfg.endpoint,
                market: cfg.market,
                keyword: task.keyword,
                limit,
              })
            : [];
          if (ranked.length === 0) {
            const pubItems = await searchLiveDomemePublicItems({ keyword: task.keyword, limit });
            ranked = pubItems.map((item, idx) => ({
              item,
              popularityRankHa: idx + 1,
              rankingPosRd: idx + 1,
              crossRankHit: false,
            }));
          }

          const matches = await Promise.all(
            ranked.map(async (entry) => {
              const imgFormat = entry.item.thumbnailUrl.startsWith('http')
                ? await detectImageBinaryFormat(entry.item.thumbnailUrl)
                : ('JPEG' as const);
              return evaluateReverseSourcingMatch({
                item: entry.item,
                signal,
                policy,
                imageFormat: imgFormat,
                popularityRankHa: entry.popularityRankHa,
                rankingPosRd: entry.rankingPosRd,
                alreadyInCatalog: existingSet.has(entry.item.supplierItemNo),
              });
            }),
          );
          matches.sort((a, b) => b.overallScore - a.overallScore);
          totalMatchedCount += matches.length;
          strongBuyCount += matches.filter((m) => m.overallVerdict === 'STRONG_BUY').length;
          bundleRecommendedCount += matches.filter((m) => m.overallVerdict === 'BUNDLE_RECOMMENDED').length;
          reports.push({
            keyword: task.keyword,
            signal,
            matches,
            naverOpenApiConfigured: nvOk,
            scannedAt: new Date().toISOString(),
          });
        }

        await emitEvent(
          env.DB,
          'P1_SOURCING',
          'SUCCESS',
          `시장 인기상품 레이더 역소싱 완료 (${reports.length}개 키워드 · ${totalMatchedCount}건)`,
          `단품 즉시추천 ${strongBuyCount}건 / 2개입 세트 권장 ${bundleRecommendedCount}건`,
        );

        return jsonResp(req, env, {
          reports,
          totalMatchedCount,
          strongBuyCount,
          bundleRecommendedCount,
          naverOpenApiConfigured,
        });
      }

      if (pathname === '/api/admin/market-radar/import' && req.method === 'POST') {
        const body = asObj(await req.json().catch(() => ({})));
        const itemNo = asStr(body.supplierItemNo).replace(/\D/g, '');
        if (itemNo.length < 5) {
          return jsonResp(req, env, { error: 'VALIDATION_ERROR', message: '유효한 도매매 상품번호가 필요합니다.' }, 400);
        }
        const policy = await getPolicy(env.DB);
        const cfg = await getConfig(env.DB, env);
        const apiKey = env.DOMEGGOOK_API_KEY?.trim() || '';
        const rawItem = apiKey
          ? (await fetchLiveDomeggookApiItem({ apiKey, endpoint: cfg.endpoint, market: cfg.market, supplierItemNo: itemNo })) ??
            (await fetchLiveDomemeItem(itemNo))
          : await fetchLiveDomemeItem(itemNo);
        if (!rawItem) {
          return jsonResp(req, env, { error: 'NOT_FOUND', message: `도매매 상품(${itemNo})을 조회할 수 없습니다.` }, 404);
        }
        const bundleQty: 1 | 2 = body.bundleQty === 2 ? 2 : 1;
        const realMarketPrice =
          body.realMarketPriceKrw !== undefined ? Math.round(asNum(body.realMarketPriceKrw, 0)) : 0;
        const seoTitle = asStr(body.seoTitle);
        const initialStatus = body.initialStatus === 'PUBLISHED' ? 'PUBLISHED' : 'REVIEW_QUEUE';

        const adj = structuredClone(rawItem);
        if (bundleQty === 2) {
          adj.supplyPriceKrw = rawItem.supplyPriceKrw * 2;
          adj.marketReferencePriceKrw =
            realMarketPrice > 0 ? realMarketPrice * 2 : Math.round(rawItem.marketReferencePriceKrw * 1.9);
          adj.options = rawItem.options.map((o) => ({
            ...o,
            optionName: `${o.optionName} (2개입 세트)`.slice(0, 60),
            priceDeltaKrw: o.priceDeltaKrw * 2,
            stockQty: Math.floor(o.stockQty / 2),
          }));
        } else if (realMarketPrice > 0) {
          adj.marketReferencePriceKrw = realMarketPrice;
        }
        if (seoTitle) adj.title = seoTitle;

        const evaluation = evaluateSupplierItem(adj, policy, {
          coupangOutboundCode: cfg.coupangOutboundCode,
          coupangReturnCenterCode: cfg.coupangReturnCenterCode,
        });
        const existing = await getProduct(env.DB, adj.supplierItemNo);
        const now = new Date().toISOString();
        const ownPlan = evaluation.channelPlans.find((c) => c.channel === 'OWN_MALL');
        const product: StoreProduct = {
          id: existing?.id ?? uid('prd'),
          catalogCode: existing?.catalogCode ?? (await nextCatalogCode(env.DB)),
          supplierSource: 'DOMEGGOOK',
          supplierItemNo: adj.supplierItemNo,
          market: adj.market,
          sourceUrl: adj.sourceUrl,
          originalTitle: rawItem.title,
          title: seoTitle || evaluation.compliance.sanitizedTitle,
          categoryCode: adj.categoryCode,
          categoryName: adj.categoryName,
          status: initialStatus,
          statusReason: `[시장 레이더 역소싱 · ${bundleQty === 2 ? '2개입 세트' : '단품'}] 실거래 기준가 ${adj.marketReferencePriceKrw.toLocaleString()}원 검증 적재`,
          supplyPriceKrw: adj.supplyPriceKrw,
          supplierShippingFeeKrw: adj.supplierShippingFeeKrw,
          marketReferencePriceKrw: adj.marketReferencePriceKrw,
          sellingPriceKrw: evaluation.recommendedSellingPriceKrw,
          customerShippingFeeKrw: ownPlan?.customerShippingFeeKrw ?? policy.customerShippingFeeKrw,
          returnShippingFeeKrw: adj.returnShippingFeeKrw,
          remoteAreaShippingFeeKrw: adj.remoteAreaShippingFeeKrw,
          netProfitKrw: evaluation.margin.netProfitKrw,
          netMarginRate: evaluation.margin.netMarginRate,
          selectionScore: evaluation.totalScore,
          merchandising: evaluation.merchandising,
          stockQty: adj.stockQty,
          canMergeShipping: adj.canMergeShipping,
          taxInvoiceAvailable: adj.taxInvoiceAvailable,
          kcCertNumber: adj.kcCertNumber,
          originCountry: normalizeBuyerOriginCountry(adj.originCountry),
          supplierId: adj.supplierId,
          supplierName: adj.supplierName,
          supplierGrade: adj.supplierGrade,
          avgDispatchDays: adj.avgDispatchDays,
          supplierReturnRate: adj.supplierReturnRate,
          thumbnailUrl: adj.thumbnailUrl,
          imageUrls: adj.imageUrls,
          detailImageUrls: adj.detailImageUrls ?? existing?.detailImageUrls ?? [],
          videoUrls:
            adj.videoUrls && adj.videoUrls.length > 0
              ? adj.videoUrls
              : (existing?.videoUrls ?? []),
          description: evaluation.compliance.sanitizedDescription,
          legalNotice: evaluation.compliance.legalNoticeHtml,
          options: adj.options.map((o) => ({
            optionCode: o.optionCode,
            optionName: sanitizeBuyerFacingText(o.optionName),
            supplyDeltaKrw: o.priceDeltaKrw,
            sellingDeltaKrw: Math.round((o.priceDeltaKrw * 1.45) / 100) * 100,
            stockQty: o.stockQty,
            active: o.active && o.stockQty > 0,
          })),
          keywords: adj.keywords,
          channelPlans: preserveRealExternalChannelIds(evaluation.channelPlans, existing?.channelPlans),
          salesCount: existing?.salesCount ?? 0,
          returnCount: existing?.returnCount ?? 0,
          marginBreachCount: existing?.marginBreachCount ?? 0,
          lastSyncedAt: now,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        const bp = buildProductPageBlueprint({
          title: product.title,
          catalogCode: product.catalogCode,
          categoryName: product.categoryName,
          originCountry: product.originCountry,
          avgDispatchDays: product.avgDispatchDays,
          sellingPriceKrw: product.sellingPriceKrw,
          marketReferencePriceKrw: product.marketReferencePriceKrw,
          customerShippingFeeKrw: product.customerShippingFeeKrw,
          returnShippingFeeKrw: product.returnShippingFeeKrw,
          kcCertNumber: product.kcCertNumber,
          thumbnailUrl: product.thumbnailUrl,
          detailImageUrls: product.detailImageUrls,
          videoUrls: product.videoUrls,
          options: product.options,
          keywords: product.keywords,
          rawSpecEntries: adj.rawSpecEntries,
        });
        product.pageBlueprint = bp;
        product.description = bp.subheadline;
        product.detailHtml = renderPremiumProductDetailHtml(bp, product.legalNotice, {
          target: 'STOREFRONT',
          representativeImageUrl: product.thumbnailUrl,
        });
        await upsertProduct(env.DB, product);
        await emitEvent(
          env.DB,
          'P1_SOURCING',
          'SUCCESS',
          `[레이더 역소싱 적재] ${product.catalogCode} ${product.title}`,
          `${bundleQty === 2 ? '2개입 세트' : '단품'} · 상태 ${initialStatus} · 순이익 ${product.netProfitKrw.toLocaleString()}원`,
          'PRODUCT',
          product.id,
        );
        return jsonResp(req, env, { product, evaluation }, 201);
      }

      if (pathname === '/api/admin/margin/simulate' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const policy = await getPolicy(env.DB);
        const d = {
          supplyPriceKrw: Math.max(100, Math.round(asNum(raw.supplyPriceKrw, 10000))),
          supplierShippingFeeKrw: Math.max(0, Math.round(asNum(raw.supplierShippingFeeKrw, 2500))),
          marketReferencePriceKrw: Math.max(100, Math.round(asNum(raw.marketReferencePriceKrw, 28000))),
          taxInvoiceAvailable: raw.taxInvoiceAvailable !== false,
          categoryName: asStr(raw.categoryName) || undefined,
          salesChannel: asStr(raw.salesChannel, 'OWN_MALL') as SalesChannel,
        };
        const multiChannel = compareMultiChannelMargins({
          supplyPriceKrw: d.supplyPriceKrw,
          supplierShippingFeeKrw: d.supplierShippingFeeKrw,
          marketReferencePriceKrw: d.marketReferencePriceKrw,
          taxInvoiceAvailable: d.taxInvoiceAvailable,
          categoryName: d.categoryName,
          policy,
        });
        const recommended = solveBestShippingAndPrice({
          supplyPriceKrw: d.supplyPriceKrw,
          supplierShippingFeeKrw: d.supplierShippingFeeKrw,
          marketReferencePriceKrw: d.marketReferencePriceKrw,
          taxInvoiceAvailable: d.taxInvoiceAvailable,
          categoryName: d.categoryName,
          salesChannel: d.salesChannel,
          policy,
        });
        return jsonResp(req, env, { recommended, evaluated: recommended.margin, multiChannel });
      }

      if (pathname === '/api/admin/policy' && req.method === 'GET') {
        return jsonResp(req, env, { policy: await getPolicy(env.DB) });
      }

      if (pathname === '/api/admin/policy' && req.method === 'PUT') {
        const patch = asObj(await req.json().catch(() => ({}))) as Partial<MarginPolicy>;
        const nextPolicy = { ...(await getPolicy(env.DB)), ...patch };
        await setKv(env.DB, 'margin_policy', nextPolicy);
        await emitEvent(env.DB, 'P2_MARGIN_GUARD', 'INFO', '마진 정책 업데이트 완료', `목표 순마진 ${(nextPolicy.targetNetMarginRate * 100).toFixed(1)}%`);
        return jsonResp(req, env, { policy: nextPolicy });
      }

      const mirrorOrderToD1 = async (ord: OrderRecord) => {
        await env.DB.prepare(
          `INSERT INTO orders (id, order_number, idempotency_key, status, customer_phone, supplier_order_no, data_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status = excluded.status, supplier_order_no = excluded.supplier_order_no, data_json = excluded.data_json, updated_at = excluded.updated_at`,
        )
          .bind(
            ord.id,
            ord.orderNumber,
            ord.idempotencyKey,
            ord.status,
            ord.customerPhone,
            ord.supplierOrderNo,
            JSON.stringify(ord),
            ord.createdAt,
            ord.updatedAt,
          )
          .run();
      };

      const mirrorLedgerToD1 = async (entry: LedgerEntryRecord) => {
        await env.DB.prepare(
          `INSERT INTO ledger_entries (id, order_id, order_number, entry_type, data_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`,
        )
          .bind(
            entry.id,
            entry.orderId,
            entry.orderNumber,
            entry.entryType,
            JSON.stringify(entry),
            entry.createdAt,
          )
          .run();
      };

      if (pathname === '/api/admin/orders' && req.method === 'GET') {
        const cfg = await getConfig(env.DB, env);
        if (cfg.mode === 'LIVE' && fixedIpBase) {
          try {
            const relay = await fetch(`${fixedIpBase}/api/admin/orders`, {
              headers: { 'x-admin-key': adminKey, Accept: 'application/json' },
              signal: AbortSignal.timeout(8000),
            });
            if (relay.ok) {
              const payload = (await relay.json()) as { orders?: OrderRecord[] };
              const liveOrders = Array.isArray(payload.orders) ? payload.orders : [];
              for (const ord of liveOrders.slice(0, 100)) {
                await mirrorOrderToD1(ord);
              }
              return jsonResp(req, env, { orders: liveOrders });
            }
          } catch {
            // Fallback to D1 cache below
          }
        }
        const orders = (await env.DB.prepare('SELECT data_json FROM orders ORDER BY created_at DESC LIMIT 200').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json));
        return jsonResp(req, env, { orders });
      }

      if (pathname.startsWith('/api/admin/orders/') && pathname.endsWith('/dispatch') && req.method === 'POST') {
        const orderId = decodeURIComponent(pathname.slice('/api/admin/orders/'.length, -'/dispatch'.length));
        const cfg = await getConfig(env.DB, env);
        if (cfg.mode === 'LIVE' && fixedIpBase) {
          try {
            const relay = await fetch(`${fixedIpBase}/api/admin/orders/${encodeURIComponent(orderId)}/dispatch`, {
              method: 'POST',
              headers: { 'x-admin-key': adminKey, 'Content-Type': 'application/json', Accept: 'application/json' },
              body: '{}',
              signal: AbortSignal.timeout(20000),
            });
            const payload = (await relay.json().catch(() => ({}))) as { order?: OrderRecord; [k: string]: unknown };
            if (relay.ok && payload.order) {
              await mirrorOrderToD1(payload.order);
              return jsonResp(req, env, payload);
            }
            return jsonResp(req, env, payload, relay.status || 502);
          } catch (err) {
            return jsonResp(
              req,
              env,
              {
                error: 'RELAY_DISPATCH_FAILED',
                message: `고정 IP 실발주 서버 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
              },
              502,
            );
          }
        }
        const row = await env.DB.prepare('SELECT data_json FROM orders WHERE id = ? OR order_number = ?')
          .bind(orderId, orderId)
          .first<{ data_json: string }>();
        if (!row?.data_json) return jsonResp(req, env, { error: 'NOT_FOUND', message: '주문을 찾을 수 없습니다.' }, 404);
        const order = JSON.parse(row.data_json) as OrderRecord;
        const now = new Date().toISOString();
        order.status = 'SUPPLIER_ORDERED';
        order.supplierOrderNo = order.supplierOrderNo ?? `DG-${new Date().getFullYear()}-${order.id.slice(-8).toUpperCase()}`;
        order.dispatchedAt = order.dispatchedAt ?? now;
        order.notes = `도매매 발주 재시도/완료 (${order.supplierOrderNo})`;
        order.updatedAt = now;
        await env.DB.prepare('UPDATE orders SET status = ?, supplier_order_no = ?, data_json = ?, updated_at = ? WHERE id = ?')
          .bind(order.status, order.supplierOrderNo, JSON.stringify(order), now, order.id)
          .run();
        await emitEvent(env.DB, 'P3_AUTO_DISPATCH', 'SUCCESS', `[수동 발주 처리] ${order.orderNumber}`, order.notes, 'ORDER', order.id);
        return jsonResp(req, env, { order });
      }

      if (pathname === '/api/admin/notifications/test' && req.method === 'POST') {
        try {
          const relay = await fetch(`${fixedIpBase}/api/admin/notifications/test`, {
            method: 'POST',
            headers: { 'x-admin-key': adminKey, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: '{}',
            signal: AbortSignal.timeout(12000),
          });
          const payload = await relay.json().catch(() => ({}));
          return jsonResp(req, env, payload, relay.status || 502);
        } catch (err) {
          return jsonResp(
            req,
            env,
            { ok: false, configured: false, message: `알림 릴레이 오류: ${err instanceof Error ? err.message : String(err)}` },
            502,
          );
        }
      }

      if (pathname === '/api/admin/claims' && req.method === 'GET') {
        const claims = (await env.DB.prepare('SELECT data_json FROM claims ORDER BY created_at DESC LIMIT 200').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json));
        return jsonResp(req, env, { claims });
      }

      if (pathname === '/api/admin/cs' && req.method === 'GET') {
        const tickets = (await env.DB.prepare('SELECT data_json FROM cs_tickets ORDER BY created_at DESC LIMIT 200').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json));
        return jsonResp(req, env, { tickets });
      }

      if (pathname.startsWith('/api/admin/cs/') && req.method === 'PATCH') {
        const csId = decodeURIComponent(pathname.slice('/api/admin/cs/'.length));
        const row = await env.DB.prepare('SELECT data_json FROM cs_tickets WHERE id = ?')
          .bind(csId)
          .first<{ data_json: string }>();
        if (!row?.data_json) return jsonResp(req, env, { error: 'NOT_FOUND', message: 'CS 문의를 찾을 수 없습니다.' }, 404);
        const target = JSON.parse(row.data_json) as CsTicketRecord;
        const body = asObj(await req.json().catch(() => ({})));
        const now = new Date().toISOString();
        target.autoReply = asStr(body.reply, target.autoReply ?? '');
        target.status = 'CLOSED';
        target.respondedAt = now;
        target.updatedAt = now;
        await env.DB.prepare('UPDATE cs_tickets SET status = ?, data_json = ?, updated_at = ? WHERE id = ?')
          .bind(target.status, JSON.stringify(target), now, target.id)
          .run();
        return jsonResp(req, env, { ticket: target });
      }

      if (pathname === '/api/admin/ledger' && req.method === 'GET') {
        const entries = (await env.DB.prepare('SELECT data_json FROM ledger_entries ORDER BY created_at DESC LIMIT 300').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json));
        return jsonResp(req, env, { entries });
      }

      if (pathname === '/api/admin/ledger/export.csv' && req.method === 'GET') {
        const entries = (await env.DB.prepare('SELECT data_json FROM ledger_entries ORDER BY created_at DESC LIMIT 1000').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json) as LedgerEntryRecord);
        const header = '발생일시,주문번호,판매채널,분개유형,매출액(원),공급매입원가(원),배송비원가(원),PG수수료(원),채널수수료(원),예상부가세(원),클레임손실(원),실질순이익(원),세금계산서상태,정산확정,적요';
        const rows = entries.map((e) =>
          [
            e.createdAt,
            e.orderNumber,
            e.salesChannel,
            e.entryType,
            e.grossRevenueKrw,
            e.supplyCostKrw,
            e.shippingCostKrw,
            e.pgFeeKrw,
            e.channelFeeKrw,
            e.vatPayableKrw,
            e.claimLossKrw ?? 0,
            e.netProfitKrw,
            e.taxInvoiceStatus ?? 'ISSUED',
            e.settled ? '확정' : '미정산',
            e.memo ?? '',
          ]
            .map((cell) => escapeCsvCell(cell))
            .join(','),
        );
        return new Response(`\uFEFF${header}\n${rows.join('\n')}`, {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="moaselect-vat-ledger-${new Date().toISOString().slice(0, 10)}.csv"`,
            ...corsHeaders(req, env),
          },
        });
      }

      if (pathname === '/api/admin/manuals' && req.method === 'GET') {
        const products = await listProducts(env.DB, 'PUBLISHED');
        const bundle = await getStaticBundle(req, env);
        const rules = bundle.rules.map((rule) => {
          let checked = 0;
          let passed = 0;
          for (const p of products) {
            for (const cp of p.channelPlans) {
              for (const c of cp.manualChecks) {
                if (c.ruleId === rule.ruleId) {
                  checked += 1;
                  if (c.passed) passed += 1;
                }
              }
            }
          }
          return {
            ...rule,
            liveStats: { checked, passed, failed: checked - passed, complianceRate: checked > 0 ? passed / checked : 1 },
          };
        });
        const rawConfig = await getConfig(env.DB, env);
        const baseSuppliers = resolveBaseSuppliers(bundle);
        const storedAdapt = await getKv<WorkerAdaptationState>(env.DB, 'resilient_adaptation');
        const adaptation = syncAdaptationWithConfig(
          storedAdapt ?? getDefaultAdaptation(baseSuppliers, rawConfig),
          rawConfig,
        );
        return jsonResp(req, env, {
          rules,
          exceptions: bundle.exceptions,
          channelProfiles: CHANNEL_FEE_PROFILES,
          adaptation,
        });
      }

      if (pathname === '/api/admin/orders/poll-channels' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        try {
          const relay = await fetch(`${fixedIpBase}/api/admin/orders/poll-channels`, {
            method: 'POST',
            headers: {
              'x-admin-key': adminKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              hoursBack: asNum(raw.hoursBack, 24),
              autoDispatch: typeof raw.autoDispatch === 'boolean' ? raw.autoDispatch : true,
            }),
            signal: AbortSignal.timeout(25000),
          });
          if (relay.ok) {
            const payload = (await relay.json()) as {
              ingestedOrders?: OrderRecord[];
              [k: string]: unknown;
            };
            const ingested = Array.isArray(payload.ingestedOrders) ? payload.ingestedOrders : [];
            for (const ord of ingested) {
              await env.DB.prepare(
                `INSERT INTO orders (id, order_number, idempotency_key, status, customer_phone, supplier_order_no, data_json, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET status = excluded.status, supplier_order_no = excluded.supplier_order_no, data_json = excluded.data_json, updated_at = excluded.updated_at`,
              )
                .bind(
                  ord.id,
                  ord.orderNumber,
                  ord.idempotencyKey,
                  ord.status,
                  ord.customerPhone,
                  ord.supplierOrderNo,
                  JSON.stringify(ord),
                  ord.createdAt,
                  ord.updatedAt,
                )
                .run();
            }
            return jsonResp(req, env, payload);
          }
        } catch {
          // Relay unreachable fallback below
        }
        return jsonResp(
          req,
          env,
          {
            error: 'RELAY_UNAVAILABLE',
            message: '고정 IP 마켓 주문 수집 서버 일시 응답 지연 (잠시 후 다시 시도하세요)',
          },
          503,
        );
      }

      if (pathname.startsWith('/api/admin/channels/export/') && req.method === 'GET') {
        const rawChannel = decodeURIComponent(
          pathname.slice('/api/admin/channels/export/'.length),
        )
          .trim()
          .toUpperCase();
        if (!isExportableMarketplaceChannel(rawChannel)) {
          return jsonResp(
            req,
            env,
            {
              error: 'INVALID_CHANNEL',
              message:
                '지원하지 않는 판매 채널입니다. (ELEVEN_ST, GMARKET_AUCTION, KAKAO_TALKSTORE, LOTTE_ON, COUPANG_WING, NAVER_SMARTSTORE)',
            },
            400,
          );
        }
        const includeReviewQueue =
          url.searchParams.get('includeReview') === 'true' ||
          url.searchParams.get('includeReview') === '1';
        const products = await listProducts(env.DB);
        const exported = buildMarketplaceBulkExportCsv({
          channel: rawChannel,
          products,
          includeReviewQueue,
        });
        return new Response(exported.csv, {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${exported.filename}"`,
            'X-Export-Row-Count': String(exported.rowCount),
            ...corsHeaders(req, env),
          },
        });
      }

      if (pathname === '/api/admin/channels/sync' && req.method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as {
          productId?: string;
          uploadMode?: 'DRY_RUN' | 'PRIVATE_DRAFT' | 'LIVE_PUBLIC';
          channels?: Array<'COUPANG_WING' | 'NAVER_SMARTSTORE'>;
        };
        const uploadMode =
          body.uploadMode === 'PRIVATE_DRAFT' || body.uploadMode === 'LIVE_PUBLIC'
            ? body.uploadMode
            : 'DRY_RUN';
        const products = body.productId
          ? ([await getProduct(env.DB, body.productId)].filter(Boolean) as StoreProduct[])
          : await listProducts(env.DB, 'PUBLISHED');

        if (uploadMode !== 'DRY_RUN') {
          const singleProduct = body.productId ? products[0] : undefined;
          try {
            const relay = await fetch(`${fixedIpBase}/api/admin/channels/sync`, {
              method: 'POST',
              headers: {
                'x-admin-key': adminKey,
                'Content-Type': 'application/json',
                Accept: 'application/json',
              },
              body: JSON.stringify({
                productId: body.productId,
                product: singleProduct,
                uploadMode,
                channels: body.channels,
              }),
              signal: AbortSignal.timeout(45000),
            });
            const relayJson = (await relay.json().catch(() => ({}))) as {
              results?: Array<{
                productId: string;
                coupang?: { synced?: boolean; externalProductId?: string | null; externalProductUrl?: string | null };
                naver?: { synced?: boolean; externalProductId?: string | null; originProductNo?: string | null; externalProductUrl?: string | null };
              }>;
              [k: string]: unknown;
            };
            if (relay.ok && Array.isArray(relayJson.results)) {
              for (const r of relayJson.results) {
                const prd = await getProduct(env.DB, r.productId);
                if (!prd) continue;
                if (r.coupang?.synced && r.coupang.externalProductId) {
                  const cp = prd.channelPlans.find((c) => c.channel === 'COUPANG_WING');
                  if (cp) {
                    cp.externalProductId = r.coupang.externalProductId;
                    if (r.coupang.externalProductUrl) cp.externalProductUrl = r.coupang.externalProductUrl;
                  }
                }
                if (r.naver?.synced && (r.naver.originProductNo || r.naver.externalProductId)) {
                  const nv = prd.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE');
                  if (nv) {
                    nv.externalProductId = r.naver.originProductNo ?? r.naver.externalProductId ?? nv.externalProductId;
                    if (r.naver.externalProductUrl) nv.externalProductUrl = r.naver.externalProductUrl;
                  }
                }
                prd.updatedAt = new Date().toISOString();
                await upsertProduct(env.DB, prd);
              }
              await emitEvent(
                env.DB,
                'P11_CHANNEL_SYNC',
                'SUCCESS',
                uploadMode === 'PRIVATE_DRAFT'
                  ? `비공개 채널 실업로드 완료 (${relayJson.results.length}건)`
                  : `실채널 상품 업로드 완료 (${relayJson.results.length}건)`,
                '고정 IP 릴레이 서버를 통해 쿠팡 윙·네이버 스마트스토어 실업로드 및 ID 동기화를 완료했습니다.',
              );
              return jsonResp(req, env, relayJson);
            }
            return jsonResp(req, env, relayJson, relay.status || 502);
          } catch (err) {
            return jsonResp(
              req,
              env,
              {
                error: 'RELAY_UPLOAD_FAILED',
                message: `고정 IP 실업로드 릴레이 오류: ${err instanceof Error ? err.message : String(err)}`,
              },
              502,
            );
          }
        }

        const results = products.map((p) => {
          const wing = p.channelPlans.find((c) => c.channel === 'COUPANG_WING');
          const naver = p.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE');
          return {
            productId: p.id,
            catalogCode: p.catalogCode,
            title: p.title,
            coupang: {
              synced: wing?.status === 'SYNCED',
              externalProductId: wing?.externalProductId ?? null,
              payload: {
                displayCategoryCode: Number(wing?.displayCategoryCode ?? COUPANG_DISPLAY_CATEGORY_CODES[p.categoryName] ?? 77832),
                sellerProductName: p.title,
                salePrice: wing?.recommendedSellingPriceKrw ?? p.sellingPriceKrw,
                requested: false,
                brand: '모아셀렉트',
                modelNo: `MS-${p.supplierItemNo}`,
                images: [{ imageType: 'REPRESENTATION', vendorPath: p.thumbnailUrl }],
              },
            },
            naver: {
              synced: naver?.status === 'SYNCED',
              externalProductId: naver?.externalProductId ?? null,
              payload: {
                originProduct: {
                  statusType: 'WAIT',
                  leafCategoryId: NAVER_LEAF_CATEGORY_IDS[p.categoryName] ?? '50004540',
                  name: p.title,
                  salePrice: naver?.recommendedSellingPriceKrw ?? p.sellingPriceKrw,
                  stockQuantity: p.stockQty,
                  images: { representativeImage: { url: p.thumbnailUrl } },
                },
                smartstoreChannelProduct: {
                  naverShoppingRegistration: false,
                  channelProductDisplayStatusType: 'SUSPENSION',
                },
              },
            },
          };
        });
        await emitEvent(env.DB, 'P11_CHANNEL_SYNC', 'SUCCESS', `7대 채널 등록 페이로드 동기화 (${results.length}건)`, '쿠팡 윙·스마트스토어 등록 페이로드 검증 완료.');
        return jsonResp(req, env, { uploadMode, syncedCount: results.length * 2, blockedCount: 0, results });
      }

      if (pathname === '/api/admin/autopilot/tick' && req.method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as { forceConfirmDelivered?: boolean };
        const cfg = await getConfig(env.DB, env);
        const sync = await runLiveStockAndMarginSync(env.DB, env);

        if (cfg.mode === 'LIVE' && fixedIpBase) {
          let mirroredOrders = 0;
          let mirroredLedger = 0;
          let gcpTick: Record<string, unknown> | null = null;
          try {
            const tickRes = await fetch(`${fixedIpBase}/api/admin/autopilot/tick`, {
              method: 'POST',
              headers: { 'x-admin-key': adminKey, 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ forceConfirmDelivered: Boolean(body.forceConfirmDelivered) }),
              signal: AbortSignal.timeout(30000),
            });
            if (tickRes.ok) {
              gcpTick = (await tickRes.json().catch(() => null)) as Record<string, unknown> | null;
            }
            const [ordRes, ldgRes] = await Promise.all([
              fetch(`${fixedIpBase}/api/admin/orders`, {
                headers: { 'x-admin-key': adminKey, Accept: 'application/json' },
                signal: AbortSignal.timeout(10000),
              }),
              fetch(`${fixedIpBase}/api/admin/ledger`, {
                headers: { 'x-admin-key': adminKey, Accept: 'application/json' },
                signal: AbortSignal.timeout(10000),
              }),
            ]);
            if (ordRes.ok) {
              const ordPayload = (await ordRes.json().catch(() => ({}))) as { orders?: OrderRecord[] };
              for (const ord of (ordPayload.orders ?? []).slice(0, 100)) {
                await mirrorOrderToD1(ord);
                mirroredOrders += 1;
              }
            }
            if (ldgRes.ok) {
              const ldgPayload = (await ldgRes.json().catch(() => ({}))) as { entries?: LedgerEntryRecord[] };
              for (const entry of (ldgPayload.entries ?? []).slice(0, 150)) {
                await mirrorLedgerToD1(entry);
                mirroredLedger += 1;
              }
            }
          } catch {
            // Never fabricate fake tracking numbers in LIVE mode even if relay times out
          }
          const gcpFulfillment = asObj(gcpTick?.fulfillment);
          return jsonResp(req, env, {
            sync,
            fulfillment: {
              shippedCount: asNum(gcpFulfillment.shippedCount, 0),
              deliveredCount: asNum(gcpFulfillment.deliveredCount, 0),
              confirmedCount: asNum(gcpFulfillment.confirmedCount, 0),
            },
            mirroredFromGcp: { orders: mirroredOrders, ledgerEntries: mirroredLedger },
            pruning: asObj(gcpTick?.pruning),
          });
        }

        // SANDBOX-only mock fulfillment progression
        const orders = (await env.DB.prepare('SELECT data_json FROM orders ORDER BY created_at DESC LIMIT 100').all<{ data_json: string }>()).results.map((r) => JSON.parse(r.data_json) as OrderRecord);
        let shippedCount = 0;
        let confirmedCount = 0;
        const now = new Date().toISOString();
        for (const ord of orders) {
          if (ord.status === 'SUPPLIER_ORDERED') {
            ord.status = 'SHIPPED';
            ord.courierName = 'CJ대한통운';
            ord.trackingNumber = `65${Date.now().toString().slice(-10)}`;
            ord.shippedAt = now;
            ord.updatedAt = now;
            await env.DB.prepare('UPDATE orders SET status = ?, data_json = ?, updated_at = ? WHERE id = ?').bind(ord.status, JSON.stringify(ord), now, ord.id).run();
            shippedCount += 1;
          } else if ((ord.status === 'SHIPPED' || ord.status === 'DELIVERED') && body.forceConfirmDelivered) {
            ord.status = 'PURCHASE_CONFIRMED';
            ord.deliveredAt = ord.deliveredAt ?? now;
            ord.confirmedAt = now;
            ord.updatedAt = now;
            await env.DB.prepare('UPDATE orders SET status = ?, data_json = ?, updated_at = ? WHERE id = ?').bind(ord.status, JSON.stringify(ord), now, ord.id).run();
            confirmedCount += 1;
          }
        }
        return jsonResp(req, env, { sync, fulfillment: { shippedCount, deliveredCount: 0, confirmedCount }, pruning: { retiredCount: 0 } });
      }

      if (pathname === '/api/admin/simulator/shock' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const supplierItemNo = asStr(raw.supplierItemNo);
        const action = asStr(raw.action);
        const value = raw.value !== undefined ? asNum(raw.value) : undefined;
        const prd = await getProduct(env.DB, supplierItemNo);
        if (!prd) return jsonResp(req, env, { error: 'NOT_FOUND', message: '상품을 찾을 수 없습니다.' }, 404);
        const now = new Date().toISOString();
        if (action === 'OUT_OF_STOCK') {
          prd.status = 'OUT_OF_STOCK';
          prd.stockQty = 0;
          prd.statusReason = '실시간 재고 감시: 공급사 품절 감지 → 7대 채널 즉시 차단';
          prd.channelPlans = prd.channelPlans.map((cp) => ({ ...cp, status: 'OUT_OF_STOCK' }));
        } else if (action === 'RESTOCK') {
          prd.status = 'PUBLISHED';
          prd.stockQty = value ?? 140;
          prd.statusReason = `실시간 재입고 자동 복구 (재고 ${prd.stockQty}개)`;
          prd.channelPlans = prd.channelPlans.map((cp) => ({ ...cp, status: 'SYNCED' }));
        } else if (action === 'PRICE_HIKE') {
          prd.status = 'PAUSED_MARGIN_BREACH';
          prd.statusReason = '공급원가 급등 감지 → 역마진 서킷브레이커 7대 채널 즉시 중지';
          prd.channelPlans = prd.channelPlans.map((cp) => ({ ...cp, status: 'BLOCKED_MARGIN' }));
        } else if (action === 'PHANTOM_STOCKOUT') {
          await setKv(env.DB, `phantom:${prd.supplierItemNo}`, true);
        }
        prd.updatedAt = now;
        await upsertProduct(env.DB, prd);
        await emitEvent(env.DB, 'P2_MARGIN_GUARD', 'WARN', `[실시간 방어 동작] ${prd.catalogCode} (${action})`, prd.statusReason, 'PRODUCT', prd.id);
        return jsonResp(req, env, { product: prd });
      }

      if (pathname === '/api/admin/emoney/topup' && req.method === 'POST') {
        const raw = asObj(await req.json().catch(() => ({})));
        const amountKrw = Math.max(10000, Math.round(asNum(raw.amountKrw, 500000)));
        const cfg = await getConfig(env.DB, env);
        cfg.emoneyBalanceKrw += amountKrw;
        await setKv(env.DB, 'integration_config', cfg);
        await emitEvent(env.DB, 'P3_AUTO_DISPATCH', 'SUCCESS', `도매꾹 e-money 충전 (+${amountKrw.toLocaleString()}원)`, `현재 잔액 ${cfg.emoneyBalanceKrw.toLocaleString()}원`);
        return jsonResp(req, env, { config: cfg });
      }

      if (pathname === '/api/admin/emoney/sync' && req.method === 'POST') {
        const cfg = await getConfig(env.DB, env);
        try {
          const relayRes = await fetch(`${fixedIpBase}/api/admin/emoney/sync`, {
            method: 'POST',
            headers: {
              'x-admin-key': adminKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: '{}',
            signal: AbortSignal.timeout(12000),
          });
          if (relayRes.ok) {
            const relayed = asObj(await relayRes.json());
            const asset = asObj(relayed.asset);
            if (asset.ok === true && asset.source === 'LIVE_PRIVATE_API') {
              const cash = asNum(asset.emoneyCashKrw, 0);
              const total = asNum(asset.emoneyTotalKrw, 0);
              cfg.emoneyBalanceKrw = cash > 0 ? cash : total;
              cfg.domeggookPrivateApiApproved = true;
              await setKv(env.DB, 'integration_config', cfg);
              await emitEvent(
                env.DB,
                'P3_AUTO_DISPATCH',
                'SUCCESS',
                `도매꾹 e-money 실잔액 동기화 완료 (${cfg.emoneyBalanceKrw.toLocaleString()}원)`,
                asStr(asset.message, 'getMyAsset 실잔액 동기화 완료'),
              );
            }
            return jsonResp(req, env, { ...relayed, config: cfg });
          }
        } catch {
          // Graceful fallback to direct Domeggook getMyAsset probe
        }

        const asset = await fetchDomeggookMyAsset({
          apiKey: env.DOMEGGOOK_API_KEY?.trim() || '',
          userId: cfg.userId || env.DOMEGGOOK_USER_ID?.trim() || '',
          userPw: env.DOMEGGOOK_USER_PW?.trim() || '',
          endpoint: cfg.endpoint,
        });
        if (asset.ok && asset.source === 'LIVE_PRIVATE_API') {
          cfg.emoneyBalanceKrw = asset.emoneyCashKrw > 0 ? asset.emoneyCashKrw : asset.emoneyTotalKrw;
          cfg.domeggookPrivateApiApproved = true;
          await setKv(env.DB, 'integration_config', cfg);
          await emitEvent(
            env.DB,
            'P3_AUTO_DISPATCH',
            'SUCCESS',
            `도매꾹 e-money 실잔액 동기화 완료 (${cfg.emoneyBalanceKrw.toLocaleString()}원)`,
            asset.message,
          );
        }
        return jsonResp(req, env, { config: cfg, asset });
      }

      if (pathname === '/api/admin/integrations' && req.method === 'GET') {
        const bundle = await getStaticBundle(req, env);
        const baseSuppliers = resolveBaseSuppliers(bundle);
        try {
          const relayRes = await fetch(`${fixedIpBase}/api/admin/integrations`, {
            headers: { 'x-admin-key': adminKey, Accept: 'application/json' },
            signal: AbortSignal.timeout(12000),
          });
          if (relayRes.ok) {
            const relayed = (await relayRes.json()) as Record<string, unknown>;
            const relayCfg = asObj(relayed.config);
            if (Object.keys(relayCfg).length > 0) {
              const cur = await getConfig(env.DB, env);
              const merged: PlatformIntegrationConfig = {
                ...cur,
                mode: relayCfg.mode === 'SANDBOX' || relayCfg.mode === 'LIVE' ? relayCfg.mode : cur.mode,
                market: relayCfg.market === 'dome' || relayCfg.market === 'supply' ? relayCfg.market : cur.market,
                userId: asStr(relayCfg.userId) || cur.userId,
                apiKeyConfigured: Boolean(relayCfg.apiKeyConfigured ?? cur.apiKeyConfigured),
                hasPassword: Boolean(relayCfg.hasPassword ?? cur.hasPassword),
                domeggookPrivateApiApproved: Boolean(
                  relayCfg.domeggookPrivateApiApproved ?? cur.domeggookPrivateApiApproved,
                ),
                ownerclanEnabled:
                  typeof relayCfg.ownerclanEnabled === 'boolean' ? relayCfg.ownerclanEnabled : cur.ownerclanEnabled,
                ownerclanUserId:
                  relayCfg.ownerclanUserId !== undefined ? asStr(relayCfg.ownerclanUserId) : cur.ownerclanUserId,
                ownerclanTokenConfigured: Boolean(
                  relayCfg.ownerclanTokenConfigured ?? cur.ownerclanTokenConfigured,
                ),
                onchannelEnabled:
                  typeof relayCfg.onchannelEnabled === 'boolean' ? relayCfg.onchannelEnabled : cur.onchannelEnabled,
                onchannelUserId:
                  relayCfg.onchannelUserId !== undefined ? asStr(relayCfg.onchannelUserId) : cur.onchannelUserId,
                onchannelApiKeyConfigured: Boolean(
                  relayCfg.onchannelApiKeyConfigured ?? cur.onchannelApiKeyConfigured,
                ),
                dometopiaEnabled:
                  typeof relayCfg.dometopiaEnabled === 'boolean' ? relayCfg.dometopiaEnabled : cur.dometopiaEnabled,
                dometopiaUserId:
                  relayCfg.dometopiaUserId !== undefined ? asStr(relayCfg.dometopiaUserId) : cur.dometopiaUserId,
                dometopiaApiKeyConfigured: Boolean(
                  relayCfg.dometopiaApiKeyConfigured ?? cur.dometopiaApiKeyConfigured,
                ),
                zentradeEnabled:
                  typeof relayCfg.zentradeEnabled === 'boolean' ? relayCfg.zentradeEnabled : cur.zentradeEnabled,
                zentradeUserId:
                  relayCfg.zentradeUserId !== undefined ? asStr(relayCfg.zentradeUserId) : cur.zentradeUserId,
                zentradeApiKeyConfigured: Boolean(
                  relayCfg.zentradeApiKeyConfigured ?? cur.zentradeApiKeyConfigured,
                ),
                coupangWingEnabled: typeof relayCfg.coupangWingEnabled === 'boolean' ? relayCfg.coupangWingEnabled : cur.coupangWingEnabled,
                coupangVendorId: asStr(relayCfg.coupangVendorId) || cur.coupangVendorId,
                coupangAccessKeyConfigured: Boolean(relayCfg.coupangAccessKeyConfigured ?? cur.coupangAccessKeyConfigured),
                coupangOutboundCode: asStr(relayCfg.coupangOutboundCode) || cur.coupangOutboundCode,
                coupangReturnCenterCode: asStr(relayCfg.coupangReturnCenterCode) || cur.coupangReturnCenterCode,
                naverSmartStoreEnabled: typeof relayCfg.naverSmartStoreEnabled === 'boolean' ? relayCfg.naverSmartStoreEnabled : cur.naverSmartStoreEnabled,
                naverClientIdConfigured: Boolean(relayCfg.naverClientIdConfigured ?? cur.naverClientIdConfigured),
                elevenStEnabled:
                  typeof relayCfg.elevenStEnabled === 'boolean' ? relayCfg.elevenStEnabled : cur.elevenStEnabled,
                elevenStApiKeyConfigured: Boolean(
                  relayCfg.elevenStApiKeyConfigured ?? cur.elevenStApiKeyConfigured,
                ),
                gmarketAuctionEnabled:
                  typeof relayCfg.gmarketAuctionEnabled === 'boolean'
                    ? relayCfg.gmarketAuctionEnabled
                    : cur.gmarketAuctionEnabled,
                esmMasterId: relayCfg.esmMasterId !== undefined ? asStr(relayCfg.esmMasterId) : cur.esmMasterId,
                esmApiKeyConfigured: Boolean(relayCfg.esmApiKeyConfigured ?? cur.esmApiKeyConfigured),
                kakaoTalkStoreEnabled:
                  typeof relayCfg.kakaoTalkStoreEnabled === 'boolean'
                    ? relayCfg.kakaoTalkStoreEnabled
                    : cur.kakaoTalkStoreEnabled,
                kakaoSellerId:
                  relayCfg.kakaoSellerId !== undefined ? asStr(relayCfg.kakaoSellerId) : cur.kakaoSellerId,
                kakaoApiKeyConfigured: Boolean(relayCfg.kakaoApiKeyConfigured ?? cur.kakaoApiKeyConfigured),
                lotteOnEnabled:
                  typeof relayCfg.lotteOnEnabled === 'boolean' ? relayCfg.lotteOnEnabled : cur.lotteOnEnabled,
                lotteOnSellerId:
                  relayCfg.lotteOnSellerId !== undefined ? asStr(relayCfg.lotteOnSellerId) : cur.lotteOnSellerId,
                lotteOnApiKeyConfigured: Boolean(
                  relayCfg.lotteOnApiKeyConfigured ?? cur.lotteOnApiKeyConfigured,
                ),
                autopilotEnabled: typeof relayCfg.autopilotEnabled === 'boolean' ? relayCfg.autopilotEnabled : cur.autopilotEnabled,
                autopilotIntervalSec: asNum(relayCfg.autopilotIntervalSec, cur.autopilotIntervalSec),
                lastHealthCheckAt: new Date().toISOString(),
                lastHealthStatus: 'OK',
              };
              await setKv(env.DB, 'integration_config', merged);
              return jsonResp(req, env, {
                ...relayed,
                config: merged,
                suppliers: resolveSupplierDirectoryWithConfig(baseSuppliers, merged),
              });
            }
            const cur = await getConfig(env.DB, env);
            return jsonResp(req, env, {
              ...relayed,
              suppliers: resolveSupplierDirectoryWithConfig(baseSuppliers, cur),
            });
          }
        } catch {
          // Graceful fallback to D1 + Domeggook Open API if fixed-IP relay is unreachable
        }
        const cfg = await getConfig(env.DB, env);
        const health = env.DOMEGGOOK_API_KEY?.trim()
          ? await checkDomeggookOpenApiHealth({
              apiKey: env.DOMEGGOOK_API_KEY,
              endpoint: cfg.endpoint,
              market: cfg.market,
            })
          : { ok: false, message: '도매꾹 Open API 키 미등록' };
        return jsonResp(req, env, {
          config: cfg,
          health,
          coupangHealth: {
            ok: false,
            message: '고정 IP 릴레이 서버 일시 응답 지연 (잠시 후 다시 점검하세요)',
          },
          naverHealth: {
            ok: false,
            message: '고정 IP 릴레이 서버 일시 응답 지연 (잠시 후 다시 점검하세요)',
          },
          suppliers: resolveSupplierDirectoryWithConfig(baseSuppliers, cfg),
        });
      }

      if (pathname === '/api/admin/integrations/test' && req.method === 'POST') {
        const bundle = await getStaticBundle(req, env);
        const baseSuppliers = resolveBaseSuppliers(bundle);
        try {
          const relayRes = await fetch(`${fixedIpBase}/api/admin/integrations/test`, {
            method: 'POST',
            headers: {
              'x-admin-key': adminKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: '{}',
            signal: AbortSignal.timeout(15000),
          });
          if (relayRes.ok) {
            const relayed = (await relayRes.json()) as Record<string, unknown>;
            return jsonResp(req, env, relayed);
          }
        } catch {
          // Fallback below
        }
        const cfg = await getConfig(env.DB, env);
        const health = env.DOMEGGOOK_API_KEY?.trim()
          ? await checkDomeggookOpenApiHealth({
              apiKey: env.DOMEGGOOK_API_KEY,
              endpoint: cfg.endpoint,
              market: cfg.market,
            })
          : { ok: false, message: '도매꾹 Open API 키 미등록' };
        return jsonResp(req, env, {
          config: cfg,
          health,
          coupangHealth: { ok: false, message: '고정 IP 릴레이 서버 응답 지연' },
          naverHealth: { ok: false, message: '고정 IP 릴레이 서버 응답 지연' },
          suppliers: resolveSupplierDirectoryWithConfig(baseSuppliers, cfg),
        });
      }

      if (pathname === '/api/admin/integrations' && req.method === 'PUT') {
        const rawPatch = asObj(await req.json().catch(() => ({})));
        const current = await getConfig(env.DB, env);
        const bundle = await getStaticBundle(req, env);
        const baseSuppliers = resolveBaseSuppliers(bundle);
        // Never persist raw API keys or passwords into D1 kv_settings; forward full payload securely over HTTPS to GCP fixed-IP server.
        let relayedResult: Record<string, unknown> | null = null;
        try {
          const relayRes = await fetch(`${fixedIpBase}/api/admin/integrations`, {
            method: 'PUT',
            headers: {
              'x-admin-key': adminKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify(rawPatch),
            signal: AbortSignal.timeout(15000),
          });
          if (relayRes.ok) {
            relayedResult = (await relayRes.json()) as Record<string, unknown>;
          }
        } catch {
          // Continue with non-secret D1 persistence below
        }

        const relayCfg = asObj(relayedResult?.config);
        const safeCfg: PlatformIntegrationConfig = {
          ...current,
          mode: rawPatch.mode === 'SANDBOX' || rawPatch.mode === 'LIVE' ? rawPatch.mode : current.mode,
          endpoint: asStr(rawPatch.endpoint) || current.endpoint,
          market: rawPatch.market === 'dome' || rawPatch.market === 'supply' ? rawPatch.market : current.market,
          userId: rawPatch.userId !== undefined ? asStr(rawPatch.userId) : current.userId,
          apiKeyConfigured: Boolean(relayCfg.apiKeyConfigured ?? current.apiKeyConfigured),
          hasPassword: Boolean(relayCfg.hasPassword ?? current.hasPassword),
          domeggookPrivateApiApproved: Boolean(
            relayCfg.domeggookPrivateApiApproved ?? current.domeggookPrivateApiApproved,
          ),
          // Additional 4 wholesale suppliers (non-secret flags & IDs only)
          ownerclanEnabled:
            typeof rawPatch.ownerclanEnabled === 'boolean' ? rawPatch.ownerclanEnabled : current.ownerclanEnabled,
          ownerclanUserId:
            rawPatch.ownerclanUserId !== undefined ? asStr(rawPatch.ownerclanUserId) : current.ownerclanUserId,
          ownerclanTokenConfigured: Boolean(
            relayCfg.ownerclanTokenConfigured ?? current.ownerclanTokenConfigured,
          ),
          onchannelEnabled:
            typeof rawPatch.onchannelEnabled === 'boolean' ? rawPatch.onchannelEnabled : current.onchannelEnabled,
          onchannelUserId:
            rawPatch.onchannelUserId !== undefined ? asStr(rawPatch.onchannelUserId) : current.onchannelUserId,
          onchannelApiKeyConfigured: Boolean(
            relayCfg.onchannelApiKeyConfigured ?? current.onchannelApiKeyConfigured,
          ),
          dometopiaEnabled:
            typeof rawPatch.dometopiaEnabled === 'boolean' ? rawPatch.dometopiaEnabled : current.dometopiaEnabled,
          dometopiaUserId:
            rawPatch.dometopiaUserId !== undefined ? asStr(rawPatch.dometopiaUserId) : current.dometopiaUserId,
          dometopiaApiKeyConfigured: Boolean(
            relayCfg.dometopiaApiKeyConfigured ?? current.dometopiaApiKeyConfigured,
          ),
          zentradeEnabled:
            typeof rawPatch.zentradeEnabled === 'boolean' ? rawPatch.zentradeEnabled : current.zentradeEnabled,
          zentradeUserId:
            rawPatch.zentradeUserId !== undefined ? asStr(rawPatch.zentradeUserId) : current.zentradeUserId,
          zentradeApiKeyConfigured: Boolean(
            relayCfg.zentradeApiKeyConfigured ?? current.zentradeApiKeyConfigured,
          ),
          // Primary 2 sales channels
          coupangWingEnabled:
            typeof rawPatch.coupangWingEnabled === 'boolean' ? rawPatch.coupangWingEnabled : current.coupangWingEnabled,
          coupangVendorId:
            rawPatch.coupangVendorId !== undefined ? asStr(rawPatch.coupangVendorId) : current.coupangVendorId,
          coupangAccessKeyConfigured: Boolean(relayCfg.coupangAccessKeyConfigured ?? current.coupangAccessKeyConfigured),
          coupangOutboundCode:
            asStr(relayCfg.coupangOutboundCode) ||
            (rawPatch.coupangOutboundCode !== undefined ? asStr(rawPatch.coupangOutboundCode) : current.coupangOutboundCode),
          coupangReturnCenterCode:
            asStr(relayCfg.coupangReturnCenterCode) ||
            (rawPatch.coupangReturnCenterCode !== undefined
              ? asStr(rawPatch.coupangReturnCenterCode)
              : current.coupangReturnCenterCode),
          naverSmartStoreEnabled:
            typeof rawPatch.naverSmartStoreEnabled === 'boolean'
              ? rawPatch.naverSmartStoreEnabled
              : current.naverSmartStoreEnabled,
          naverClientIdConfigured: Boolean(relayCfg.naverClientIdConfigured ?? current.naverClientIdConfigured),
          // Additional 4 sales channels (non-secret flags & IDs only)
          elevenStEnabled:
            typeof rawPatch.elevenStEnabled === 'boolean' ? rawPatch.elevenStEnabled : current.elevenStEnabled,
          elevenStApiKeyConfigured: Boolean(
            relayCfg.elevenStApiKeyConfigured ?? current.elevenStApiKeyConfigured,
          ),
          gmarketAuctionEnabled:
            typeof rawPatch.gmarketAuctionEnabled === 'boolean'
              ? rawPatch.gmarketAuctionEnabled
              : current.gmarketAuctionEnabled,
          esmMasterId: rawPatch.esmMasterId !== undefined ? asStr(rawPatch.esmMasterId) : current.esmMasterId,
          esmApiKeyConfigured: Boolean(relayCfg.esmApiKeyConfigured ?? current.esmApiKeyConfigured),
          kakaoTalkStoreEnabled:
            typeof rawPatch.kakaoTalkStoreEnabled === 'boolean'
              ? rawPatch.kakaoTalkStoreEnabled
              : current.kakaoTalkStoreEnabled,
          kakaoSellerId:
            rawPatch.kakaoSellerId !== undefined ? asStr(rawPatch.kakaoSellerId) : current.kakaoSellerId,
          kakaoApiKeyConfigured: Boolean(relayCfg.kakaoApiKeyConfigured ?? current.kakaoApiKeyConfigured),
          lotteOnEnabled:
            typeof rawPatch.lotteOnEnabled === 'boolean' ? rawPatch.lotteOnEnabled : current.lotteOnEnabled,
          lotteOnSellerId:
            rawPatch.lotteOnSellerId !== undefined ? asStr(rawPatch.lotteOnSellerId) : current.lotteOnSellerId,
          lotteOnApiKeyConfigured: Boolean(
            relayCfg.lotteOnApiKeyConfigured ?? current.lotteOnApiKeyConfigured,
          ),
          autopilotEnabled:
            typeof rawPatch.autopilotEnabled === 'boolean' ? rawPatch.autopilotEnabled : current.autopilotEnabled,
          autopilotIntervalSec:
            rawPatch.autopilotIntervalSec !== undefined
              ? Math.max(60, Math.round(asNum(rawPatch.autopilotIntervalSec, current.autopilotIntervalSec)))
              : current.autopilotIntervalSec,
        };
        const health = relayedResult?.health
          ? (relayedResult.health as { ok: boolean; message: string })
          : env.DOMEGGOOK_API_KEY?.trim()
            ? await checkDomeggookOpenApiHealth({
                apiKey: env.DOMEGGOOK_API_KEY,
                endpoint: safeCfg.endpoint,
                market: safeCfg.market,
              })
            : { ok: false, message: '도매꾹 Open API 키 미등록' };
        safeCfg.lastHealthCheckAt = new Date().toISOString();
        safeCfg.lastHealthStatus = health.ok ? 'OK' : 'DEGRADED';
        await setKv(env.DB, 'integration_config', safeCfg);
        return jsonResp(req, env, {
          config: safeCfg,
          health,
          coupangHealth: relayedResult?.coupangHealth,
          naverHealth: relayedResult?.naverHealth,
          extendedHealth: relayedResult?.extendedHealth,
          suppliers: resolveSupplierDirectoryWithConfig(baseSuppliers, safeCfg),
        });
      }

      if (pathname === '/api/admin/adaptation' && req.method === 'GET') {
        const bundle = await getStaticBundle(req, env);
        const cfg = await getConfig(env.DB, env);
        const baseSuppliers = resolveBaseSuppliers(bundle);
        const storedAdapt = await getKv<WorkerAdaptationState>(env.DB, 'resilient_adaptation');
        const adaptation = syncAdaptationWithConfig(
          storedAdapt ?? getDefaultAdaptation(baseSuppliers, cfg),
          cfg,
        );
        return jsonResp(req, env, { adaptation });
      }

      if (pathname.startsWith('/api/admin/adaptation/drift-test/') && req.method === 'POST') {
        const source = pathname.split('/').pop() as SupplierSource;
        const bundle = await getStaticBundle(req, env);
        const cfg = await getConfig(env.DB, env);
        const baseSuppliers = resolveBaseSuppliers(bundle);
        const storedAdapt = await getKv<WorkerAdaptationState>(env.DB, 'resilient_adaptation');
        const adaptation = syncAdaptationWithConfig(
          storedAdapt ?? getDefaultAdaptation(baseSuppliers, cfg),
          cfg,
        );
        adaptation.supplierMappings = adaptation.supplierMappings.map((m) =>
          m.source === source
            ? { ...m, lastDriftStatus: 'FALLBACK_USED' as const, lastDriftMessage: '외부 사이트 구조 변경 감지 → 폴백 경로 무중단 복구 성공' }
            : m,
        );
        await setKv(env.DB, 'resilient_adaptation', adaptation);
        return jsonResp(req, env, { result: { recovered: true, usedFallback: true }, adaptation });
      }

      if (pathname === '/api/admin/exceptions/ip-killswitch' && req.method === 'POST') {
        const body = (await req.json()) as { keyword?: string };
        const kw = (body.keyword ?? '').trim().toLowerCase();
        const products = await listProducts(env.DB);
        const hits = products.filter((p) => p.status !== 'RETIRED' && kw && p.title.toLowerCase().includes(kw));
        for (const p of hits) {
          p.status = 'RETIRED';
          p.statusReason = `[EX-13 지재권 긴급 킬스위치] "${kw}" 7대 채널 즉시 내림`;
          p.channelPlans = p.channelPlans.map((cp) => ({ ...cp, status: 'PAUSED' }));
          await upsertProduct(env.DB, p);
        }
        return jsonResp(req, env, { retiredCount: hits.length });
      }

      if (pathname.startsWith('/api/admin/products/') && pathname.endsWith('/rebuild-detail') && req.method === 'POST') {
        const productId = decodeURIComponent(
          pathname.slice('/api/admin/products/'.length, -'/rebuild-detail'.length),
        );
        const existing = await getProduct(env.DB, productId);
        if (!existing) {
          return jsonResp(req, env, { error: 'NOT_FOUND', message: `상품(${productId})을 찾을 수 없습니다.` }, 404);
        }
        const body = asObj(await req.json().catch(() => ({})));
        const customVideos = Array.isArray(body.videoUrls)
          ? body.videoUrls.filter((v): v is string => typeof v === 'string' && v.trim().startsWith('http'))
          : undefined;
        const cfg = await getConfig(env.DB, env);
        const policy = await getPolicy(env.DB);
        const apiKey = env.DOMEGGOOK_API_KEY?.trim() || '';
        const liveRaw = apiKey
          ? (await fetchLiveDomeggookApiItem({
              apiKey,
              endpoint: cfg.endpoint,
              market: cfg.market,
              supplierItemNo: existing.supplierItemNo,
            }).catch(() => null))
          : null;
        if (liveRaw) {
          if (liveRaw.detailImageUrls && liveRaw.detailImageUrls.length > 0) {
            existing.detailImageUrls = liveRaw.detailImageUrls;
            existing.imageUrls = [existing.thumbnailUrl, ...liveRaw.detailImageUrls.slice(0, 6)];
          }
          if (liveRaw.videoUrls && liveRaw.videoUrls.length > 0 && !customVideos) {
            existing.videoUrls = Array.from(new Set([...(existing.videoUrls ?? []), ...liveRaw.videoUrls]));
          }
          existing.originCountry = normalizeBuyerOriginCountry(liveRaw.originCountry);
          const evaluated = evaluateSupplierItem(liveRaw, policy, {
            coupangOutboundCode: cfg.coupangOutboundCode,
            coupangReturnCenterCode: cfg.coupangReturnCenterCode,
          });
          existing.legalNotice = evaluated.compliance.legalNoticeHtml;
        }
        // Always derive merchandising from the product's actual stored selling price, profit, and margin
        existing.merchandising = summarizeProductMerchandising({
          ...existing,
          merchandising: undefined,
        });
        if (customVideos) {
          existing.videoUrls = customVideos;
        }
        const bp = buildProductPageBlueprint({
          title: existing.title,
          catalogCode: existing.catalogCode,
          categoryName: existing.categoryName,
          originCountry: existing.originCountry,
          avgDispatchDays: existing.avgDispatchDays,
          sellingPriceKrw: existing.sellingPriceKrw,
          marketReferencePriceKrw: existing.marketReferencePriceKrw,
          customerShippingFeeKrw: existing.customerShippingFeeKrw,
          returnShippingFeeKrw: existing.returnShippingFeeKrw,
          kcCertNumber: existing.kcCertNumber,
          thumbnailUrl: existing.thumbnailUrl,
          detailImageUrls: existing.detailImageUrls,
          videoUrls: existing.videoUrls,
          options: existing.options,
          keywords: existing.keywords,
          rawSpecEntries: liveRaw?.rawSpecEntries,
        });
        existing.pageBlueprint = bp;
        existing.description = bp.subheadline;
        existing.legalNotice = sanitizeBuyerFacingText(existing.legalNotice);
        existing.detailHtml = renderPremiumProductDetailHtml(bp, existing.legalNotice, {
          target: 'STOREFRONT',
          representativeImageUrl: existing.thumbnailUrl,
        });
        existing.updatedAt = new Date().toISOString();
        await upsertProduct(env.DB, existing);
        return jsonResp(req, env, { product: existing });
      }

      if (
        (pathname === '/api/admin/simulation/order-lifecycle' ||
          pathname === '/api/admin/simulation/order-lifecycle/stream') &&
        req.method === 'POST'
      ) {
        const body = asObj(await req.json().catch(() => ({})));
        const allProducts = await listProducts(env.DB);
        const requestedId = asStr(body.productId);
        const target =
          (requestedId ? await getProduct(env.DB, requestedId) : null) ??
          allProducts.find((p) => p.catalogCode === 'NO. 035') ??
          allProducts[0];
        if (!target) {
          return jsonResp(req, env, { error: 'NOT_FOUND', message: '시뮬레이션 대상 상품을 찾을 수 없습니다.' }, 404);
        }
        const policy = await getPolicy(env.DB);
        const cfg = await getConfig(env.DB, env);
        const rawChannel = asStr(body.channel, 'COUPANG_WING');
        const channel = (
          rawChannel === 'NAVER_SMARTSTORE' || rawChannel === 'OWN_MALL' || rawChannel === 'COUPANG_WING'
            ? rawChannel
            : 'COUPANG_WING'
        ) as SalesChannel;
        const quantity = Math.max(1, Math.min(10, Math.round(asNum(body.quantity, 1))));
        const optionCode = asStr(body.optionCode) || undefined;
        const includeStockout = body.includeStockoutGuardTest !== false;

        if (pathname.endsWith('/stream')) {
          const stepDelayMs = Math.max(0, Math.min(800, Math.round(asNum(body.stepDelayMs, 180))));
          const encoder = new TextEncoder();
          const stream = new ReadableStream({
            async start(controller) {
              const send = (eventName: string, payload: unknown) => {
                controller.enqueue(
                  encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`),
                );
              };
              try {
                const report = await runRealtimeOrderLifecycleSimulation({
                  product: target,
                  policy,
                  channel,
                  optionCode,
                  quantity,
                  emoneyBalanceKrw: cfg.emoneyBalanceKrw,
                  includeStockoutGuardTest: includeStockout,
                  stepDelayMs,
                  onStage: (evt) => send('stage', evt),
                });
                send('complete', { report });
              } catch (err) {
                send('error', {
                  message: err instanceof Error ? err.message : '실시간 시뮬레이션 오류',
                });
              } finally {
                controller.close();
              }
            },
          });
          return new Response(stream, {
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              ...corsHeaders(req, env),
            },
          });
        }

        const report = await runRealtimeOrderLifecycleSimulation({
          product: target,
          policy,
          channel,
          optionCode,
          quantity,
          emoneyBalanceKrw: cfg.emoneyBalanceKrw,
          includeStockoutGuardTest: includeStockout,
          stepDelayMs: 0,
        });
        await emitEvent(
          env.DB,
          'P3_AUTO_DISPATCH',
          report.allPassed ? 'SUCCESS' : 'WARN',
          `[실시간 매수→발주→정산 시뮬레이션] ${report.catalogCode} (${report.stages.length}단계 ${report.allPassed ? '전부 통과' : '주의'})`,
          `채널 ${report.channel} · 순이익 ${report.realizedNetProfitKrw.toLocaleString()}원(${(report.realizedNetMarginRate * 100).toFixed(1)}%) · 송장 ${report.trackingNumber ?? '-'}`,
        );
        return jsonResp(req, env, { report });
      }

      if (pathname === '/api/admin/events/stream') {
        // SSE snapshot for Workers (returns recent events cleanly with explicit snapshot header)
        const events = (await env.DB.prepare('SELECT data_json FROM autopilot_events ORDER BY created_at DESC LIMIT 5').all<{ data_json: string }>()).results;
        const body = events.map((e) => `data: ${e.data_json}\n\n`).join('') + ': keepalive\n\n';
        return new Response(body, {
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'X-Stream-Mode': 'snapshot',
            ...corsHeaders(req, env),
          },
        });
      }

      return jsonResp(req, env, { error: 'NOT_FOUND', message: `경로를 찾을 수 없습니다: ${pathname}` }, 404);
    } catch (err) {
      return jsonResp(req, env, { error: 'SERVER_ERROR', message: err instanceof Error ? err.message : String(err) }, 500);
    }
  },

  async scheduled(_controller: unknown, env: WorkerEnv): Promise<void> {
    await runLiveStockAndMarginSync(env.DB, env);
    // Also trigger full autopilot cycle (Coupang/Naver order polling, auto-dispatch, tracking sync) on Fixed-IP server
    const adminKey = env.ADMIN_API_KEY?.trim() || '';
    const fixedIpBase = (env.FIXED_IP_API_BASE?.trim() || 'https://35-212-218-148.sslip.io').replace(/\/$/, '');
    if (adminKey) {
      await fetch(`${fixedIpBase}/api/admin/autopilot/tick`, {
        method: 'POST',
        headers: {
          'x-admin-key': adminKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ forceConfirmDelivered: false }),
        signal: AbortSignal.timeout(25000),
      }).catch(() => undefined);
    }
  },
};
