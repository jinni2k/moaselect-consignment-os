import bcrypt from 'bcryptjs';

const NAVER_COMMERCE_BASE = 'https://api.commerce.naver.com/external';

export interface NaverCommerceAuthInput {
  clientId: string;
  clientSecret: string;
}

export interface NaverSellerChannel {
  channelNo: number;
  channelType: string;
  name: string;
  url: string;
}

export interface NaverAddressBookSummary {
  addressBookNo: number;
  name: string;
  addressType: string;
  postalCode: string;
  baseAddress: string;
}

export interface NaverCommerceHealthResult {
  ok: boolean;
  channelNo?: number;
  channelName?: string;
  channelUrl?: string;
  addressBookCount?: number;
  productCount?: number;
  message: string;
}

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
}

const tokenCache = new Map<string, CachedToken>();

export function buildNaverClientSecretSign(params: {
  clientId: string;
  clientSecret: string;
  timestamp?: number;
}): { timestamp: number; clientSecretSign: string } {
  const timestamp = params.timestamp ?? Date.now();
  const password = `${params.clientId}_${timestamp}`;
  const hashed = bcrypt.hashSync(password, params.clientSecret);
  const clientSecretSign = Buffer.from(hashed, 'utf8').toString('base64');
  return { timestamp, clientSecretSign };
}

export async function issueNaverCommerceToken(
  creds: NaverCommerceAuthInput,
): Promise<{ accessToken: string; expiresIn: number }> {
  const clientId = creds.clientId.trim();
  const clientSecret = creds.clientSecret.trim();
  if (!clientId || !clientSecret) {
    throw new Error('네이버 커머스 API Client ID 및 Client Secret이 필요합니다.');
  }

  const cacheKey = clientId;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAtMs - Date.now() > 5 * 60 * 1000) {
    return {
      accessToken: cached.accessToken,
      expiresIn: Math.floor((cached.expiresAtMs - Date.now()) / 1000),
    };
  }

  const { timestamp, clientSecretSign } = buildNaverClientSecretSign({
    clientId,
    clientSecret,
  });

  const body = new URLSearchParams({
    client_id: clientId,
    timestamp: String(timestamp),
    client_secret_sign: clientSecretSign,
    grant_type: 'client_credentials',
    type: 'SELF',
  });

  const res = await fetch(`${NAVER_COMMERCE_BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(10000),
  });

  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok || typeof json.access_token !== 'string') {
    const code = String(json.code ?? res.status);
    const msg = String(json.message ?? '토큰 발급 실패');
    throw new Error(`네이버 커머스 OAuth2 오류(${code}): ${msg}`);
  }

  const expiresIn = Number(json.expires_in ?? 10800) || 10800;
  tokenCache.set(cacheKey, {
    accessToken: json.access_token,
    expiresAtMs: Date.now() + expiresIn * 1000,
  });

  return { accessToken: json.access_token, expiresIn };
}

export async function fetchNaverSellerSummary(creds: NaverCommerceAuthInput): Promise<{
  channels: NaverSellerChannel[];
  addressBooks: NaverAddressBookSummary[];
  totalProducts: number;
}> {
  const { accessToken } = await issueNaverCommerceToken(creds);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  const [chRes, addrRes, prdRes] = await Promise.all([
    fetch(`${NAVER_COMMERCE_BASE}/v1/seller/channels`, {
      headers,
      signal: AbortSignal.timeout(8000),
    }),
    fetch(`${NAVER_COMMERCE_BASE}/v1/seller/addressbooks-for-page?page=1&size=20`, {
      headers,
      signal: AbortSignal.timeout(8000),
    }),
    fetch(`${NAVER_COMMERCE_BASE}/v1/products/search`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ page: 1, size: 1 }),
      signal: AbortSignal.timeout(8000),
    }),
  ]);

  const chRaw = chRes.ok ? ((await chRes.json()) as unknown) : [];
  const channels: NaverSellerChannel[] = Array.isArray(chRaw)
    ? chRaw.map((c) => {
        const rec = c as Record<string, unknown>;
        return {
          channelNo: Number(rec.channelNo ?? 0),
          channelType: String(rec.channelType ?? ''),
          name: String(rec.name ?? ''),
          url: String(rec.url ?? ''),
        };
      })
    : [];

  const addrRaw = addrRes.ok
    ? ((await addrRes.json()) as Record<string, unknown>)
    : {};
  const addrArr = Array.isArray(addrRaw.addressBooks) ? addrRaw.addressBooks : [];
  const addressBooks: NaverAddressBookSummary[] = addrArr.map((a) => {
    const rec = a as Record<string, unknown>;
    return {
      addressBookNo: Number(rec.addressBookNo ?? 0),
      name: String(rec.name ?? ''),
      addressType: String(rec.addressType ?? ''),
      postalCode: String(rec.postalCode ?? ''),
      baseAddress: String(rec.baseAddress ?? ''),
    };
  });

  const prdRaw = prdRes.ok
    ? ((await prdRes.json()) as Record<string, unknown>)
    : {};
  const totalProducts = Number(prdRaw.totalElements ?? 0) || 0;

  return { channels, addressBooks, totalProducts };
}

export async function checkNaverCommerceHealth(
  creds: NaverCommerceAuthInput,
): Promise<NaverCommerceHealthResult> {
  if (!creds.clientId.trim() || !creds.clientSecret.trim()) {
    return {
      ok: false,
      message: '네이버 스마트스토어 커머스 API 키가 설정되지 않았습니다.',
    };
  }
  try {
    const summary = await fetchNaverSellerSummary(creds);
    const primary = summary.channels[0];
    return {
      ok: true,
      channelNo: primary?.channelNo,
      channelName: primary?.name,
      channelUrl: primary?.url,
      addressBookCount: summary.addressBooks.length,
      productCount: summary.totalProducts,
      message: primary
        ? `네이버 스마트스토어(${primary.name}) LIVE 커머스 API 정상 연결 (주소록 ${summary.addressBooks.length}건, 등록상품 ${summary.totalProducts}건)`
        : '네이버 커머스 API OAuth2 정상 연결',
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function uploadNaverProductImage(
  accessToken: string,
  imageUrl: string,
): Promise<string | null> {
  const imgRes = await fetch(imageUrl, {
    headers: { Referer: 'https://www.domeggook.com/' },
    signal: AbortSignal.timeout(10000),
  });
  if (!imgRes.ok) {
    return null;
  }
  const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
  const ext = contentType.includes('png') ? 'png' : 'jpg';
  const buf = await imgRes.arrayBuffer();

  const form = new FormData();
  form.append(
    'imageFiles',
    new Blob([buf], { type: contentType }),
    `product.${ext}`,
  );

  const upRes = await fetch(`${NAVER_COMMERCE_BASE}/v1/product-images/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
    signal: AbortSignal.timeout(12000),
  });
  if (!upRes.ok) {
    return null;
  }
  const json = (await upRes.json()) as { images?: Array<{ url?: string }> };
  return json.images?.[0]?.url ?? null;
}

export async function registerNaverSmartStoreProductLive(
  creds: NaverCommerceAuthInput,
  payload: Record<string, unknown>,
  representativeImageUrl?: string,
): Promise<{
  ok: boolean;
  originProductNo?: string;
  smartstoreChannelProductNo?: string;
  message: string;
}> {
  const { accessToken } = await issueNaverCommerceToken(creds);
  const bodyPayload = structuredClone(payload);

  if (representativeImageUrl && representativeImageUrl.startsWith('http')) {
    const uploadedUrl = await uploadNaverProductImage(
      accessToken,
      representativeImageUrl,
    );
    if (uploadedUrl) {
      const origin = (bodyPayload.originProduct ?? {}) as Record<string, unknown>;
      origin.images = { representativeImage: { url: uploadedUrl } };
      bodyPayload.originProduct = origin;
    }
  }

  const res = await fetch(`${NAVER_COMMERCE_BASE}/v2/products`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(bodyPayload),
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      message: `네이버 상품 등록 오류(${res.status}): ${JSON.stringify(json)}`,
    };
  }
  return {
    ok: true,
    originProductNo: json.originProductNo ? String(json.originProductNo) : undefined,
    smartstoreChannelProductNo: json.smartstoreChannelProductNo
      ? String(json.smartstoreChannelProductNo)
      : undefined,
    message: '네이버 스마트스토어 LIVE 상품 등록 완료',
  };
}
