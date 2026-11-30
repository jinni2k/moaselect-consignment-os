import crypto from 'node:crypto';
import {
  extractMediaFromSupplierHtml,
  normalizeBuyerOriginCountry,
  sanitizeBuyerFacingText,
  type ChannelListingPlan,
  type OrderRecord,
  type SinglePlatformHealthResult,
  type StoreProduct,
  type SupplierItemRaw,
} from '../../../shared/src/index.js';

export interface ExtendedSupplierCredentials {
  ownerclanEnabled: boolean;
  ownerclanUserId: string;
  ownerclanApiToken: string;
  onchannelEnabled: boolean;
  onchannelUserId: string;
  onchannelApiKey: string;
  dometopiaEnabled: boolean;
  dometopiaUserId: string;
  dometopiaApiKey: string;
  zentradeEnabled: boolean;
  zentradeUserId: string;
  zentradeApiKey: string;
}

export interface ExtendedChannelCredentials {
  elevenStEnabled: boolean;
  elevenStApiKey: string;
  gmarketAuctionEnabled: boolean;
  esmMasterId: string;
  esmApiKey: string;
  esmSecretKey: string;
  kakaoTalkStoreEnabled: boolean;
  kakaoSellerId: string;
  kakaoApiKey: string;
  lotteOnEnabled: boolean;
  lotteOnSellerId: string;
  lotteOnApiKey: string;
}

export interface ExtendedIntegrationsHealthBundle {
  suppliers: {
    OWNERCLAN: SinglePlatformHealthResult;
    ONCHANNEL: SinglePlatformHealthResult;
    DOMETOPIA: SinglePlatformHealthResult;
    ZENTRADE: SinglePlatformHealthResult;
  };
  channels: {
    ELEVEN_ST: SinglePlatformHealthResult;
    GMARKET_AUCTION: SinglePlatformHealthResult;
    KAKAO_TALKSTORE: SinglePlatformHealthResult;
    LOTTE_ON: SinglePlatformHealthResult;
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function notConnected(enabled: boolean, configured: boolean, message: string): SinglePlatformHealthResult {
  return {
    ok: false,
    state: 'NOT_CONNECTED',
    configured,
    enabled,
    message,
    checkedAt: nowIso(),
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function buildEsmJwtToken(params: {
  masterId: string;
  apiKey: string;
  secretKey: string;
  nowSec?: number;
}): string {
  const iat = params.nowSec ?? Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: params.apiKey,
      sub: params.masterId,
      iat,
      exp: iat + 300,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const sig = crypto
    .createHmac('sha256', params.secretKey)
    .update(signingInput)
    .digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

// =========================================================================
// 4 ADDITIONAL WHOLESALE SUPPLIER ADAPTERS (OWNERCLAN GRAPHQL FULL CLIENT +
// ONCHANNEL / DOMETOPIA / ZENTRADE HEALTH & ONBOARDING PROBES)
// =========================================================================

const OWNERCLAN_AUTH_URL = 'https://auth.ownerclan.com/auth';
const OWNERCLAN_GRAPHQL_URL = 'https://api.ownerclan.com/v1/graphql';
const OWNERCLAN_HOUR_MS = 60 * 60 * 1000;
const OWNERCLAN_HEALTH_WINDOW_MS = 3 * OWNERCLAN_HOUR_MS;
const OWNERCLAN_SEARCH_WINDOWS_HOURS: ReadonlyArray<readonly [number, number]> = [
  [0, 6],
  [6, 24],
  [24, 72],
];

interface CachedOwnerclanJwt {
  token: string;
  expMs: number;
}

const ownerclanJwtCache = new Map<string, CachedOwnerclanJwt>();

function looksLikeJwt(value: string): boolean {
  const parts = value.trim().split('.');
  return parts.length === 3 && parts[0]!.startsWith('eyJ');
}

function decodeJwtExpMs(jwt: string): number {
  try {
    const parts = jwt.split('.');
    if (parts.length !== 3) return Date.now() + 23 * 60 * 60 * 1000;
    const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as { exp?: number };
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
  } catch {
    // Fallback to conservative 23h cache window
  }
  return Date.now() + 23 * 60 * 60 * 1000;
}

export async function resolveOwnerclanBearerToken(params: {
  userId: string;
  tokenOrPassword: string;
}): Promise<{ ok: boolean; token: string | null; issuedViaAuth: boolean; message: string }> {
  const raw = params.tokenOrPassword.trim();
  const userId = params.userId.trim();
  if (!raw) {
    return {
      ok: false,
      token: null,
      issuedViaAuth: false,
      message: '오너클랜 GraphQL API 토큰 또는 계정 비밀번호 미등록',
    };
  }
  if (looksLikeJwt(raw)) {
    return { ok: true, token: raw, issuedViaAuth: false, message: '등록된 JWT 토큰 사용' };
  }
  if (!userId) {
    return {
      ok: false,
      token: null,
      issuedViaAuth: false,
      message: 'JWT 형식이 아닌 비밀번호로 자동 발급하려면 오너클랜 판매사 ID가 함께 필요합니다.',
    };
  }

  const cacheKey = `${userId}:${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12)}`;
  const cached = ownerclanJwtCache.get(cacheKey);
  if (cached && cached.expMs - Date.now() > 60 * 60 * 1000) {
    return {
      ok: true,
      token: cached.token,
      issuedViaAuth: true,
      message: '오너클랜 캐시 JWT 토큰 사용',
    };
  }

  try {
    const res = await fetch(OWNERCLAN_AUTH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain;q=0.9',
      },
      body: JSON.stringify({
        service: 'ownerclan',
        userType: 'seller',
        username: userId,
        password: raw,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const text = (await res.text()).trim();
    if (!res.ok) {
      return {
        ok: false,
        token: null,
        issuedViaAuth: false,
        message: `오너클랜 인증 서버 로그인 실패 (HTTP ${res.status}) — 판매사 ID/비밀번호 또는 JWT 확인 필요`,
      };
    }

    let jwt = text.replace(/^"|"$/g, '');
    if (text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text) as { token?: string; accessToken?: string; jwt?: string };
        jwt = parsed.token ?? parsed.accessToken ?? parsed.jwt ?? '';
      } catch {
        jwt = '';
      }
    }
    if (looksLikeJwt(jwt)) {
      ownerclanJwtCache.set(cacheKey, {
        token: jwt,
        expMs: decodeJwtExpMs(jwt),
      });
      return {
        ok: true,
        token: jwt,
        issuedViaAuth: true,
        message: '오너클랜 auth.ownerclan.com JWT 자동 발급 성공',
      };
    }
    return {
      ok: false,
      token: null,
      issuedViaAuth: false,
      message: '오너클랜 인증 응답에서 유효한 JWT 토큰을 확인하지 못했습니다.',
    };
  } catch (err) {
    return {
      ok: false,
      token: null,
      issuedViaAuth: false,
      message: `오너클랜 인증 서버 접속 오류: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

interface OwnerclanGraphqlNode {
  key?: string;
  name?: string;
  price?: number;
  fixedPrice?: number | null;
  status?: string;
  origin?: string;
  category?: { key?: string; name?: string; fullName?: string };
  taxFree?: boolean;
  adultOnly?: boolean;
  returnable?: boolean;
  openmarketSellable?: boolean;
  guaranteedShippingPeriod?: number | null;
  shippingFee?: number;
  shippingType?: string;
  images?: string[];
  content?: string;
  options?: Array<{
    key?: string;
    optionAttributes?: Array<{ name?: string; value?: string }>;
    price?: number;
    quantity?: number;
  }>;
}

const OWNERCLAN_ITEM_FIELDS = `
  key
  name
  price
  fixedPrice
  status
  origin
  taxFree
  adultOnly
  returnable
  openmarketSellable
  guaranteedShippingPeriod
  shippingFee
  shippingType
  images(size: large)
  content
  category { key name fullName }
  options {
    optionAttributes { name value }
    price
    quantity
  }
`;

export const OWNERCLAN_HEALTH_QUERY = `
  query ($dateFrom: Timestamp, $dateTo: Timestamp) {
    allOrders(first: 1) {
      edges {
        node {
          key
          status
        }
      }
    }
    allItems(first: 1, status: available, openmarketSellable: true, dateFrom: $dateFrom, dateTo: $dateTo) {
      edges {
        node {
          key
          name
          status
        }
      }
    }
  }
`;

export const OWNERCLAN_ALL_ITEMS_QUERY = `
  query ($first: Int!, $after: String, $dateFrom: Timestamp, $dateTo: Timestamp, $minPrice: Int, $maxPrice: Int) {
    allItems(
      first: $first
      after: $after
      status: available
      openmarketSellable: true
      dateFrom: $dateFrom
      dateTo: $dateTo
      minPrice: $minPrice
      maxPrice: $maxPrice
    ) {
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        node {
          ${OWNERCLAN_ITEM_FIELDS}
        }
      }
    }
  }
`;

export const OWNERCLAN_ITEMS_BY_KEYS_QUERY = `
  query ($keys: [ID!]!) {
    itemsByKeys(keys: $keys) {
      ${OWNERCLAN_ITEM_FIELDS}
    }
  }
`;

export const OWNERCLAN_ITEM_DETAIL_QUERY = `
  query ($key: ID!) {
    item(key: $key) {
      ${OWNERCLAN_ITEM_FIELDS}
    }
  }
`;

function inferOwnerclanCategoryName(text: string): { code: string; name: string } {
  const lower = text.toLowerCase();
  if (/(텀블러|주방|냄비|식기|밀폐|도마|싱크대)/.test(lower)) return { code: '01_04_02_00_00', name: '주방·생활용품' };
  if (/(노트북|거치대|충전기|마우스|키보드|데스크|모니터)/.test(lower)) return { code: '03_02_01_00_00', name: '디지털·PC주변' };
  if (/(수납|정리|선반|서랍|욕실|무타공|리빙박스)/.test(lower)) return { code: '02_01_03_00_00', name: '수납·정리' };
  if (/(캠핑|랜턴|텐트|폴딩박스|피크닉)/.test(lower)) return { code: '05_01_04_00_00', name: '캠핑·아웃도어' };
  if (/(차량|트렁크|자동차|세차)/.test(lower)) return { code: '06_02_01_00_00', name: '차량용품' };
  if (/(반려|강아지|고양이|스크래쳐|노즈워크)/.test(lower)) return { code: '07_01_02_00_00', name: '반려동물' };
  if (/(요가|홈트|폼롤러|피트니스|운동)/.test(lower)) return { code: '08_02_05_00_00', name: '건강·피트니스' };
  return { code: '01_04_02_00_00', name: '주방·생활용품' };
}

export function mapOwnerclanNodeToSupplierItem(node: OwnerclanGraphqlNode): SupplierItemRaw | null {
  const key = String(node.key ?? '').trim();
  const title = String(node.name ?? '').trim();
  const basePrice = Math.round(Number(node.price ?? 0));
  if (!key || !title || !Number.isFinite(basePrice) || basePrice <= 0) {
    return null;
  }
  if (node.adultOnly === true || node.openmarketSellable === false) {
    return null;
  }

  const rawOptions = Array.isArray(node.options) ? node.options : [];
  const options: SupplierItemRaw['options'] =
    rawOptions.length > 0
      ? rawOptions.slice(0, 20).map((opt, idx) => {
          const joinedAttrs = (opt.optionAttributes ?? [])
            .map((a) => String(a.value ?? a.name ?? '').trim())
            .filter(Boolean)
            .join(' / ');
          const optName =
            joinedAttrs || (rawOptions.length === 1 ? '기본 구성' : `옵션 ${idx + 1}`);
          const optPrice = Math.round(Number(opt.price ?? basePrice));
          const qty = Math.max(0, Math.round(Number(opt.quantity ?? 0)));
          return {
            optionCode: String(opt.key ?? String(idx + 1).padStart(2, '0')),
            optionName: optName.slice(0, 60),
            priceDeltaKrw: Math.max(-basePrice, optPrice - basePrice),
            stockQty: qty,
            active: qty > 0,
          };
        })
      : [
          {
            optionCode: `OC-${key}-STD`,
            optionName: '기본 구성',
            priceDeltaKrw: 0,
            stockQty: node.status === 'available' ? 100 : 0,
            active: node.status === 'available',
          },
        ];

  const totalStock =
    node.status && node.status !== 'available'
      ? 0
      : options.reduce((sum, o) => sum + o.stockQty, 0);
  const shippingFeeKrw =
    node.shippingType === 'free' ? 0 : Math.max(0, Math.round(Number(node.shippingFee ?? 2500)));
  const fallbackRefPrice = Math.round((basePrice * 2.45 + shippingFeeKrw * 1.2) / 100) * 100;
  const fixedPriceKrw = Math.round(Number(node.fixedPrice ?? 0));
  const marketReferencePriceKrw =
    Number.isFinite(fixedPriceKrw) && fixedPriceKrw > basePrice
      ? Math.max(fixedPriceKrw, fallbackRefPrice)
      : fallbackRefPrice;
  const images = (Array.isArray(node.images) ? node.images : [])
    .map((u) => String(u ?? '').trim().replace(/^http:\/\//i, 'https://'))
    .filter((u) => u.startsWith('https://'));
  const extracted = extractMediaFromSupplierHtml(node.content ?? '', {
    canUseImage: true,
    maxDetailImages: 10,
  });
  const supplierItemNo = key.toUpperCase().startsWith('OC-') ? key : `OC-${key}`;
  const thumbnailUrl = images[0] ?? `/api/assets/product/${encodeURIComponent(supplierItemNo)}.svg`;
  const detailImageUrls = Array.from(new Set([...images.slice(1), ...extracted.detailImageUrls])).slice(0, 10);
  const categoryContext = `${title} ${node.category?.fullName ?? ''} ${node.category?.name ?? ''}`;
  const inferred = inferOwnerclanCategoryName(categoryContext);
  const originCountry = normalizeBuyerOriginCountry(node.origin || '중국');
  const rawLeadDays = Number(node.guaranteedShippingPeriod ?? 0);
  // Ownerclan guaranteedShippingPeriod is the maximum safe-dispatch SLA ceiling ("안전 배송일"), not mean days.
  // Standard domestic B2B items declare 3 days (80% of live catalog -> ~1.8d average), while 4+ days indicate delayed/overseas lead time.
  const avgDispatchDays =
    !Number.isFinite(rawLeadDays) || rawLeadDays <= 0
      ? 1.5
      : rawLeadDays <= 1
        ? 1.0
        : rawLeadDays === 2
          ? 1.4
          : rawLeadDays === 3
            ? 1.8
            : Math.min(5, Number((rawLeadDays * 0.85).toFixed(1)));
  const isChildProduct = /(어린이|유아|아동|영유아|완구|장난감|키즈|베이비)/.test(categoryContext);
  const isElectricOrAppliance =
    /(전기|전동|충전기|히터|온풍기|센서등|랜턴|청소기|가습기|선풍기|전기주전자|전기포트|제본기|코팅기)/.test(
      categoryContext,
    ) && !/(거치대|가방|백|파우치|케이스|필름|매트|홀더|선반|정리|스티커|견출지)/.test(title);
  const kcCertRequired = isChildProduct || isElectricOrAppliance;

  return {
    supplierSource: 'OWNERCLAN',
    supplierItemNo,
    market: 'supply',
    title,
    categoryCode: node.category?.key || inferred.code,
    categoryName: inferred.name,
    supplyPriceKrw: basePrice,
    marketReferencePriceKrw,
    minOrderQty: 1,
    stockQty: totalStock,
    canUseImage: true,
    taxInvoiceAvailable: node.taxFree !== true,
    kcCertRequired,
    kcCertNumber: null,
    originCountry,
    shippingType: shippingFeeKrw === 0 ? 'FREE' : 'PAID',
    supplierShippingFeeKrw: shippingFeeKrw,
    canMergeShipping: true,
    remoteAreaShippingFeeKrw: 3500,
    returnShippingFeeKrw: Math.max(3000, shippingFeeKrw),
    supplierId: 'ownerclan_b2b',
    supplierName: '오너클랜 공급사',
    supplierGrade: 'GOLD',
    avgDispatchDays,
    supplierReturnRate: 0.018,
    demandScore: 85,
    thumbnailUrl,
    imageUrls: [thumbnailUrl, ...detailImageUrls.slice(0, 6)],
    detailImageUrls,
    videoUrls: extracted.videoUrls,
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: `${title}. 제조국 ${originCountry}. 결제 확인 후 평일 기준 순차 출고됩니다.`,
    options,
    keywords: title
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && w.length <= 12)
      .slice(0, 8),
    sourceUrl: `https://ownerclan.com/V2/product/view.php?selfcode=${encodeURIComponent(key)}`,
    fetchedAt: nowIso(),
  };
}

export async function searchOwnerclanItems(params: {
  userId: string;
  tokenOrPassword: string;
  keyword?: string;
  itemKey?: string;
  limit?: number;
  minPrice?: number;
  maxPrice?: number;
}): Promise<{ items: SupplierItemRaw[]; message: string }> {
  const auth = await resolveOwnerclanBearerToken({
    userId: params.userId,
    tokenOrPassword: params.tokenOrPassword,
  });
  if (!auth.ok || !auth.token) {
    throw new Error(auth.message);
  }

  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const cleanKey = (params.itemKey ?? '').trim().replace(/^OC-/i, '');

  if (cleanKey) {
    const item = await fetchOwnerclanItemDetail({
      userId: params.userId,
      tokenOrPassword: auth.token,
      itemKey: cleanKey,
    });
    return {
      items: item ? [item] : [],
      message: item ? `오너클랜 상품(${cleanKey}) 조회 완료` : `오너클랜 상품(${cleanKey})을 찾을 수 없습니다.`,
    };
  }

  const kwRaw = (params.keyword ?? '').trim();
  const kwTokens = kwRaw
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 1);
  const nowMs = Date.now();
  const maxPagesPerWindow = kwTokens.length > 0 ? 2 : 1;
  const windows = kwTokens.length > 0 ? OWNERCLAN_SEARCH_WINDOWS_HOURS : OWNERCLAN_SEARCH_WINDOWS_HOURS.slice(0, 2);
  const batchSize = kwTokens.length > 0 ? 60 : Math.min(60, Math.max(30, limit * 2));
  const minPrice = params.minPrice ?? (kwTokens.length > 0 ? 3000 : 6000);
  const maxPrice = params.maxPrice ?? 80000;

  const mapped: SupplierItemRaw[] = [];
  const seenKeys = new Set<string>();
  let scannedTotal = 0;
  let lastError: Error | null = null;

  for (const [endHoursAgo, startHoursAgo] of windows) {
    if (mapped.length >= limit) break;
    const windowTo = nowMs - endHoursAgo * OWNERCLAN_HOUR_MS;
    const windowFrom = nowMs - startHoursAgo * OWNERCLAN_HOUR_MS;
    let cursor: string | null = null;

    for (let page = 0; page < maxPagesPerWindow; page += 1) {
      const variables: Record<string, unknown> = {
        first: batchSize,
        dateFrom: windowFrom,
        dateTo: windowTo,
        minPrice,
        maxPrice,
      };
      if (cursor) {
        variables.after = cursor;
      }

      let res: Response;
      try {
        res = await fetch(OWNERCLAN_GRAPHQL_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${auth.token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ query: OWNERCLAN_ALL_ITEMS_QUERY, variables }),
          signal: AbortSignal.timeout(18000),
        });
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (mapped.length > 0) break;
        continue;
      }

      const parsed = (await res.json().catch(() => ({}))) as {
        data?: {
          allItems?: {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
            edges?: Array<{ node?: OwnerclanGraphqlNode }>;
          };
        };
        errors?: Array<{ message?: string }>;
      };

      if (!res.ok || (parsed.errors && parsed.errors.length > 0)) {
        const errMsg = parsed.errors?.[0]?.message || `HTTP ${res.status}`;
        if (/not authorized|access denied/i.test(errMsg)) {
          throw new Error(
            `오너클랜 판매사 API 권한 승인 대기 중 (${errMsg}) — 오너클랜 고객센터(1:1 문의)에 판매사 GraphQL API 권한 활성화를 요청하세요.`,
          );
        }
        lastError = new Error(`오너클랜 상품 조회 실패 (${errMsg})`);
        if (mapped.length > 0) break;
        continue;
      }

      const edges = parsed.data?.allItems?.edges ?? [];
      scannedTotal += edges.length;
      for (const edge of edges) {
        if (!edge.node) continue;
        if (edge.node.status && edge.node.status !== 'available') continue;
        const item = mapOwnerclanNodeToSupplierItem(edge.node);
        if (!item || item.stockQty <= 0 || seenKeys.has(item.supplierItemNo)) continue;
        if (kwTokens.length > 0) {
          const haystack = `${item.title} ${item.categoryName} ${edge.node.category?.fullName ?? ''}`.toLowerCase();
          const matched = kwTokens.some((tok) => haystack.includes(tok));
          if (!matched) continue;
        }
        seenKeys.add(item.supplierItemNo);
        mapped.push(item);
        if (mapped.length >= limit) break;
      }

      if (mapped.length >= limit) break;
      const pageInfo = parsed.data?.allItems?.pageInfo;
      if (!pageInfo?.hasNextPage || !pageInfo.endCursor) break;
      cursor = pageInfo.endCursor;
    }
  }

  if (mapped.length === 0 && lastError) {
    throw lastError;
  }

  return {
    items: mapped,
    message: `오너클랜 GraphQL v1 실상품 ${mapped.length}건 조회 완료 (최근 단기 인덱스 ${scannedTotal}건 스캔)`,
  };
}

export async function fetchOwnerclanItemDetail(params: {
  userId: string;
  tokenOrPassword: string;
  itemKey: string;
}): Promise<SupplierItemRaw | null> {
  const auth = await resolveOwnerclanBearerToken({
    userId: params.userId,
    tokenOrPassword: params.tokenOrPassword,
  });
  if (!auth.ok || !auth.token) return null;

  const cleanKey = params.itemKey.trim().replace(/^OC-/i, '');
  if (!cleanKey) return null;

  try {
    // Primary: fast itemsByKeys(keys: [ID!]!) (~3.5s vs item() ~12.7s)
    const batchRes = await fetch(OWNERCLAN_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query: OWNERCLAN_ITEMS_BY_KEYS_QUERY, variables: { keys: [cleanKey] } }),
      signal: AbortSignal.timeout(15000),
    });
    const batchParsed = (await batchRes.json().catch(() => ({}))) as {
      data?: { itemsByKeys?: Array<OwnerclanGraphqlNode | null> };
      errors?: Array<{ message?: string }>;
    };
    const batchNode = batchParsed.data?.itemsByKeys?.[0];
    if (batchRes.ok && !batchParsed.errors?.length && batchNode) {
      return mapOwnerclanNodeToSupplierItem(batchNode);
    }

    // Fallback: single item(key: ID!)
    const res = await fetch(OWNERCLAN_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query: OWNERCLAN_ITEM_DETAIL_QUERY, variables: { key: cleanKey } }),
      signal: AbortSignal.timeout(18000),
    });
    const parsed = (await res.json().catch(() => ({}))) as {
      data?: { item?: OwnerclanGraphqlNode };
      errors?: Array<{ message?: string }>;
    };
    if (!res.ok || parsed.errors?.length || !parsed.data?.item) return null;
    return mapOwnerclanNodeToSupplierItem(parsed.data.item);
  } catch {
    return null;
  }
}

export function buildOwnerclanCreateOrderVariables(order: OrderRecord): Record<string, unknown> {
  return {
    input: {
      sender: {
        name: '모아셀렉트',
        phoneNumber: process.env.OWNERCLAN_SENDER_PHONE || '010-0000-0000',
      },
      products: order.items.map((line) => ({
        itemKey: line.supplierItemNo.replace(/^OC-/i, ''),
        optionAttributes: line.optionName && line.optionName !== '기본 구성' ? [line.optionName] : [],
        quantity: line.quantity,
      })),
      recipient: {
        name: order.customerName,
        phoneNumber: order.customerPhone,
        destinationAddress: {
          postalCode: order.postalCode,
          addr1: order.address,
          addr2: order.addressDetail || '',
        },
      },
      note: order.deliveryMemo || '문 앞 배송 부탁드립니다.',
      sellerNote: `모아셀렉트 주문 ${order.orderNumber}`,
      ordererNote: order.deliveryMemo || '',
    },
  };
}

export async function createOwnerclanOrder(params: {
  userId: string;
  tokenOrPassword: string;
  order: OrderRecord;
}): Promise<{ supplierOrderNo: string; rawStatus: string }> {
  const auth = await resolveOwnerclanBearerToken({
    userId: params.userId,
    tokenOrPassword: params.tokenOrPassword,
  });
  if (!auth.ok || !auth.token) {
    throw new Error(auth.message);
  }

  const mutation = `
    mutation ($input: OrderInput!) {
      createOrder(input: $input) {
        key
        status
      }
    }
  `;
  const variables = buildOwnerclanCreateOrderVariables(params.order);
  const res = await fetch(OWNERCLAN_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query: mutation, variables }),
    signal: AbortSignal.timeout(10000),
  });
  const parsed = (await res.json().catch(() => ({}))) as {
    data?: { createOrder?: { key?: string; status?: string } };
    errors?: Array<{ message?: string }>;
  };
  if (!res.ok || parsed.errors?.length || !parsed.data?.createOrder?.key) {
    const errMsg = parsed.errors?.[0]?.message || `HTTP ${res.status}`;
    throw new Error(`오너클랜 createOrder 실패 (${errMsg})`);
  }
  return {
    supplierOrderNo: parsed.data.createOrder.key,
    rawStatus: parsed.data.createOrder.status || 'PREPARING',
  };
}

export async function checkOwnerclanHealth(params: {
  enabled: boolean;
  userId: string;
  token: string;
}): Promise<SinglePlatformHealthResult> {
  const rawToken = params.token.trim();
  const configured = Boolean(rawToken);
  if (!configured) {
    return notConnected(params.enabled, false, '오너클랜 GraphQL API 토큰 또는 계정 비밀번호 미등록');
  }
  if (!params.enabled) {
    return notConnected(false, true, '오너클랜 토큰은 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  const auth = await resolveOwnerclanBearerToken({
    userId: params.userId,
    tokenOrPassword: rawToken,
  });
  if (!auth.ok || !auth.token) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: auth.message,
      checkedAt: nowIso(),
    };
  }

  try {
    const nowMs = Date.now();
    const res = await fetch(OWNERCLAN_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: OWNERCLAN_HEALTH_QUERY,
        variables: {
          dateFrom: nowMs - OWNERCLAN_HEALTH_WINDOW_MS,
          dateTo: nowMs,
        },
      }),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let parsed: {
      data?: { allItems?: { edges?: Array<{ node?: { key?: string } }> } };
      errors?: Array<{ message?: string }>;
    } = {};
    try {
      parsed = JSON.parse(text) as typeof parsed;
    } catch {
      parsed = {};
    }

    if (res.ok && parsed.data?.allItems && (!parsed.errors || parsed.errors.length === 0)) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: `오너클랜 GraphQL v1 실연동 인증 완료 (${auth.issuedViaAuth ? 'ID/PW 자동 토큰 발급 + ' : ''}allItems 상품 조회 권한 확인)`,
        checkedAt: nowIso(),
      };
    }

    const errMsg = parsed.errors?.[0]?.message || `HTTP ${res.status}`;
    if (/not authorized|access denied/i.test(errMsg)) {
      return {
        ok: false,
        state: 'PARTIAL_APPROVAL_PENDING',
        configured: true,
        enabled: true,
        message: `오너클랜 로그인은 완료되었으나 판매사 API 권한 승인 대기 중 (${errMsg}) — 오너클랜 고객센터(1:1 문의)에 API 사용 승인 요청 필요`,
        checkedAt: nowIso(),
      };
    }
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `오너클랜 GraphQL 인증 실패 (${errMsg}) — 오너클랜 API 센터 토큰 만료·권한 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `오너클랜 API 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

async function checkPartnerWholesaleHost(params: {
  label: string;
  enabled: boolean;
  userId: string;
  apiKey: string;
  probeUrl: string;
  onboardingNote: string;
}): Promise<SinglePlatformHealthResult> {
  const apiKey = params.apiKey.trim();
  const userId = params.userId.trim();
  const configured = Boolean(apiKey);

  if (!configured) {
    return notConnected(params.enabled, false, `${params.label} API 키 미등록 (${params.onboardingNote})`);
  }
  if (!params.enabled) {
    return notConnected(false, true, `${params.label} API 키는 저장되었으나 연동 사용 스위치가 꺼져 있음`);
  }
  if (!userId) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `${params.label} 회원 ID가 비어 있습니다. 사업자 회원 ID를 함께 입력하세요.`,
      checkedAt: nowIso(),
    };
  }

  try {
    const res = await fetch(params.probeUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(7000),
    });
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message:
        res.status < 500
          ? `${params.label} 계정(${userId})·키 저장 완료 (${params.onboardingNote})`
          : `${params.label} 호스트 응답 지연 (HTTP ${res.status})`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `${params.label} 계정·키 저장됨 (접속 확인 지연: ${err instanceof Error ? err.message : String(err)})`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkOnchannelHealth(params: {
  enabled: boolean;
  userId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  return checkPartnerWholesaleHost({
    label: '온채널',
    enabled: params.enabled,
    userId: params.userId,
    apiKey: params.apiKey,
    probeUrl: 'https://www.onch3.co.kr/',
    onboardingNote: '온채널은 마이페이지 마켓 연동 + 상품 DB CSV/엑셀 일괄 소싱 즉시 지원, OMS 직접 API는 제휴 협의 필요',
  });
}

export async function checkDometopiaHealth(params: {
  enabled: boolean;
  userId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  return checkPartnerWholesaleHost({
    label: '도매토피아',
    enabled: params.enabled,
    userId: params.userId,
    apiKey: params.apiKey,
    probeUrl: 'https://www.dometopia.com/',
    onboardingNote: '도매토피아는 사업자 회원 승인 후 상품 DB CSV/엑셀 일괄 소싱 즉시 지원, EMP 연동 별도 신청',
  });
}

export async function checkZentradeHealth(params: {
  enabled: boolean;
  userId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  return checkPartnerWholesaleHost({
    label: '젠트레이드',
    enabled: params.enabled,
    userId: params.userId,
    apiKey: params.apiKey,
    probeUrl: 'https://www.zentrade.co.kr/',
    onboardingNote: '젠트레이드는 사업자 회원 승인 후 고객센터(1661-4896) 오픈 API 키 발급 + 상품 DB CSV/XML 일괄 소싱 즉시 지원',
  });
}

// =========================================================================
// 4 ADDITIONAL SALES CHANNEL HEALTH PROBES
// =========================================================================

export async function checkElevenStHealth(params: {
  enabled: boolean;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  const apiKey = params.apiKey.trim();
  const configured = Boolean(apiKey);
  if (!configured) {
    return notConnected(params.enabled, false, '11번가 Open API Key 미등록');
  }
  if (!params.enabled) {
    return notConnected(false, true, '11번가 Open API Key는 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    // /rest/areaservice/outboundarea strictly validates seller openapikey (unlike public /cateservice/category)
    const res = await fetch('https://api.11st.co.kr/rest/areaservice/outboundarea', {
      method: 'GET',
      headers: {
        openapikey: apiKey,
        Accept: 'application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });
    const rawBuf = await res.arrayBuffer();
    const body = new TextDecoder('euc-kr').decode(rawBuf);
    const authErrMatch = body.match(/<resultMessage>([^<]+)<\/resultMessage>/i);
    const isAuthFail =
      !res.ok ||
      /<AuthMessage>/i.test(body) ||
      Boolean(authErrMatch) ||
      !/inOutAddress|addrSeq|outbound/i.test(body);

    if (res.ok && !isAuthFail) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: '11번가 Open API 실연동 인증 완료 (판매자 출고지 조회 정상)',
        checkedAt: nowIso(),
      };
    }

    const detail = authErrMatch?.[1]?.trim() || `HTTP ${res.status}`;
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `11번가 Open API 인증 실패 (${detail}) — 셀러오피스 Open API 키 및 허용 IP 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `11번가 Open API 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkEsmHealth(params: {
  enabled: boolean;
  masterId: string;
  apiKey: string;
  secretKey: string;
}): Promise<SinglePlatformHealthResult> {
  const masterId = params.masterId.trim();
  const apiKey = params.apiKey.trim();
  const secretKey = params.secretKey.trim();
  const configured = Boolean(apiKey && secretKey);

  if (!configured || !masterId) {
    return notConnected(
      params.enabled,
      configured,
      'G마켓·옥션 ESM+ 2.0 Master ID 및 API Key/Secret 미등록',
    );
  }
  if (!params.enabled) {
    return notConnected(false, true, 'ESM+ 키는 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    const jwt = buildEsmJwtToken({ masterId, apiKey, secretKey });
    const res = await fetch('https://sa2.esmplus.com/item/v1/categories', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: `G마켓·옥션 ESM+ 2.0 JWT 인증 성공 (Master ID ${masterId})`,
        checkedAt: nowIso(),
      };
    }
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `G마켓·옥션 ESM+ 2.0 인증 실패 (HTTP ${res.status}) — ESM+ 계정 연동 승인 및 Secret Key 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `G마켓·옥션 ESM+ 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkKakaoTalkStoreHealth(params: {
  enabled: boolean;
  sellerId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  const sellerId = params.sellerId.trim();
  const apiKey = params.apiKey.trim();
  const configured = Boolean(apiKey);

  if (!configured || !sellerId) {
    return notConnected(
      params.enabled,
      configured,
      '카카오톡 쇼핑하기 판매자 ID 및 API Key 미등록',
    );
  }
  if (!params.enabled) {
    return notConnected(false, true, '톡스토어 키는 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    const res = await fetch('https://api-store-sell.kakao.com/v1/categories', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: `카카오톡 쇼핑하기 Open API 실연동 인증 완료 (판매자 ${sellerId})`,
        checkedAt: nowIso(),
      };
    }
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `카카오톡 쇼핑하기 API 인증 실패 (HTTP ${res.status}) — 카카오 비즈니스 앱 키·권한 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `카카오톡 쇼핑하기 API 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkLotteOnHealth(params: {
  enabled: boolean;
  sellerId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  const sellerId = params.sellerId.trim();
  const apiKey = params.apiKey.trim();
  const configured = Boolean(apiKey);

  if (!configured || !sellerId) {
    return notConnected(params.enabled, configured, '롯데온 거래처코드(Seller ID) 및 Open API Key 미등록');
  }
  if (!params.enabled) {
    return notConnected(false, true, '롯데온 키는 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    const res = await fetch('https://openapi.lotteon.com/v1/openapi/common/v1/code/list', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ codeGroupId: 'DV_CO_CD' }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: `롯데온 Open API 실연동 인증 완료 (거래처 ${sellerId})`,
        checkedAt: nowIso(),
      };
    }
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `롯데온 Open API 인증 실패 (HTTP ${res.status}) — 롯데온 스토어센터 API 키·IP 승인 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `롯데온 Open API 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkAllExtendedPlatformsHealth(
  supplierCreds: ExtendedSupplierCredentials,
  channelCreds: ExtendedChannelCredentials,
): Promise<ExtendedIntegrationsHealthBundle> {
  const [ownerclan, onchannel, dometopia, zentrade, elevenSt, esm, kakao, lotteOn] =
    await Promise.all([
      checkOwnerclanHealth({
        enabled: supplierCreds.ownerclanEnabled,
        userId: supplierCreds.ownerclanUserId,
        token: supplierCreds.ownerclanApiToken,
      }),
      checkOnchannelHealth({
        enabled: supplierCreds.onchannelEnabled,
        userId: supplierCreds.onchannelUserId,
        apiKey: supplierCreds.onchannelApiKey,
      }),
      checkDometopiaHealth({
        enabled: supplierCreds.dometopiaEnabled,
        userId: supplierCreds.dometopiaUserId,
        apiKey: supplierCreds.dometopiaApiKey,
      }),
      checkZentradeHealth({
        enabled: supplierCreds.zentradeEnabled,
        userId: supplierCreds.zentradeUserId,
        apiKey: supplierCreds.zentradeApiKey,
      }),
      checkElevenStHealth({
        enabled: channelCreds.elevenStEnabled,
        apiKey: channelCreds.elevenStApiKey,
      }),
      checkEsmHealth({
        enabled: channelCreds.gmarketAuctionEnabled,
        masterId: channelCreds.esmMasterId,
        apiKey: channelCreds.esmApiKey,
        secretKey: channelCreds.esmSecretKey,
      }),
      checkKakaoTalkStoreHealth({
        enabled: channelCreds.kakaoTalkStoreEnabled,
        sellerId: channelCreds.kakaoSellerId,
        apiKey: channelCreds.kakaoApiKey,
      }),
      checkLotteOnHealth({
        enabled: channelCreds.lotteOnEnabled,
        sellerId: channelCreds.lotteOnSellerId,
        apiKey: channelCreds.lotteOnApiKey,
      }),
    ]);

  return {
    suppliers: {
      OWNERCLAN: ownerclan,
      ONCHANNEL: onchannel,
      DOMETOPIA: dometopia,
      ZENTRADE: zentrade,
    },
    channels: {
      ELEVEN_ST: elevenSt,
      GMARKET_AUCTION: esm,
      KAKAO_TALKSTORE: kakao,
      LOTTE_ON: lotteOn,
    },
  };
}

// =========================================================================
// STANDARD MARKETPLACE LISTING PAYLOAD BUILDERS (BUYER-SAFE, ZERO WHOLESALE LEAKS)
// =========================================================================

export function buildElevenStProductXml(
  product: StoreProduct,
  plan: ChannelListingPlan,
): string {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 50);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  const detailBody = product.detailHtml || sanitizeBuyerFacingText(product.description);
  const price = Math.round(plan.recommendedSellingPriceKrw / 10) * 10;

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Product>',
    `  <selMthdCd>01</selMthdCd>`,
    `  <dispCtgrNo>${escapeXml(plan.displayCategoryCode || '1001312')}</dispCtgrNo>`,
    `  <prdNm>${escapeXml(cleanTitle)}</prdNm>`,
    `  <sellerPrdCd>${escapeXml(product.catalogCode.replace(/\s+/g, ''))}</sellerPrdCd>`,
    `  <prdStatCd>01</prdStatCd>`,
    `  <minorSelCnYn>Y</minorSelCnYn>`,
    `  <prdImage01>${escapeXml(product.thumbnailUrl)}</prdImage01>`,
    `  <htmlDetail><![CDATA[${detailBody}]]></htmlDetail>`,
    `  <selPrc>${price}</selPrc>`,
    `  <prdSelQty>${Math.max(1, product.stockQty)}</prdSelQty>`,
    `  <dlvCstInstBasiCd>${plan.customerShippingFeeKrw === 0 ? '01' : '02'}</dlvCstInstBasiCd>`,
    `  <dlvCst1>${plan.customerShippingFeeKrw}</dlvCst1>`,
    `  <rtngdDlvCst>${product.returnShippingFeeKrw}</rtngdDlvCst>`,
    `  <exchDlvCst>${product.returnShippingFeeKrw * 2}</exchDlvCst>`,
    `  <orgnNmVal>${escapeXml(cleanOrigin)}</orgnNmVal>`,
    `  <selStatCd>104</selStatCd>`, // 104 = 판매중지(비공개 대기) 기본 안전값
    '</Product>',
  ].join('\n');
}

export function buildEsmProductPayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  masterId: string,
): Record<string, unknown> {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 50);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  return {
    masterId,
    itemBasicInfo: {
      goodsName: cleanTitle,
      sellerManagementCode: product.catalogCode.replace(/\s+/g, ''),
      categoryCode: plan.displayCategoryCode,
      sellingPrice: Math.round(plan.recommendedSellingPriceKrw / 10) * 10,
      stockQuantity: Math.max(1, product.stockQty),
      origin: cleanOrigin,
      displayStatus: 'STOP_SELLING',
    },
    shippingInfo: {
      feeType: plan.customerShippingFeeKrw === 0 ? 'FREE' : 'PAID',
      shippingFee: plan.customerShippingFeeKrw,
      returnFee: product.returnShippingFeeKrw,
      jejuExtraFee: product.remoteAreaShippingFeeKrw,
    },
    media: {
      mainImageUrl: product.thumbnailUrl,
      detailHtml: product.detailHtml || sanitizeBuyerFacingText(product.description),
    },
  };
}

export function buildKakaoTalkStorePayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  sellerId: string,
): Record<string, unknown> {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 100);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  return {
    sellerId,
    name: cleanTitle,
    sellerProductCode: product.catalogCode.replace(/\s+/g, ''),
    categoryId: plan.displayCategoryCode,
    status: 'SUSPENDED',
    price: Math.round(plan.recommendedSellingPriceKrw / 10) * 10,
    stockQuantity: Math.max(1, product.stockQty),
    originArea: cleanOrigin,
    deliveryFee: plan.customerShippingFeeKrw,
    returnDeliveryFee: product.returnShippingFeeKrw,
    representativeImageUrl: product.thumbnailUrl,
    detailHtml: product.detailHtml || sanitizeBuyerFacingText(product.description),
  };
}

export function buildLotteOnProductPayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  sellerId: string,
): Record<string, unknown> {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 100);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  return {
    trNo: sellerId,
    spdNm: cleanTitle,
    epdNo: product.catalogCode.replace(/\s+/g, ''),
    scatNo: plan.displayCategoryCode,
    slStatCd: 'SOUT', // 판매중지(비공개 대기) 기본 안전값
    slPrc: Math.round(plan.recommendedSellingPriceKrw / 10) * 10,
    stkQty: Math.max(1, product.stockQty),
    orgplNm: cleanOrigin,
    dvCst: plan.customerShippingFeeKrw,
    rtrvDvCst: product.returnShippingFeeKrw,
    imgUrl: product.thumbnailUrl,
    epnCnts: product.detailHtml || sanitizeBuyerFacingText(product.description),
  };
}
