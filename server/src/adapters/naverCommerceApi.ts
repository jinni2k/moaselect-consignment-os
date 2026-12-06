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
  phoneNumber1?: string;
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

export interface NaverOriginProductDetailResult {
  ok: boolean;
  status: number;
  originProductNo: string;
  statusType?: string;
  channelProductDisplayStatusType?: string;
  naverShoppingRegistration?: boolean;
  name?: string;
  stockQuantity?: number;
  salePrice?: number;
  raw?: Record<string, unknown>;
  message?: string;
}

export interface NaverOriginProductPatchResult {
  ok: boolean;
  status: number;
  originProductNo: string;
  statusType?: string;
  channelProductDisplayStatusType?: string;
  stockQuantity?: number;
  salePrice?: number;
  message: string;
}

export interface NaverProductOrderItem {
  productOrderId: string;
  orderId: string;
  productOrderStatus: string;
  productId: string;
  originProductNo: string;
  productName: string;
  productOption: string;
  optionManageCode?: string;
  sellerProductCode: string;
  quantity: number;
  unitPriceKrw: number;
  totalPaymentAmountKrw: number;
  deliveryFeeAmountKrw: number;
  receiverName: string;
  receiverPhone: string;
  postalCode: string;
  address: string;
  addressDetail: string;
  deliveryMemo: string;
  paymentDate: string;
}

export interface NaverOrdersPollResult {
  ok: boolean;
  status: number;
  orders: NaverProductOrderItem[];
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
      phoneNumber1: String(rec.phoneNumber1 ?? '').trim() || undefined,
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
  const buf = await imgRes.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const rawType = (imgRes.headers.get('content-type') || '').split(';')[0]?.trim().toLowerCase() || '';
  const isMagicPng =
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isMagicGif =
    bytes.length >= 3 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46;
  const isMagicJpg = bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
  const mime = isMagicPng
    ? 'image/png'
    : isMagicGif
      ? 'image/gif'
      : isMagicJpg
        ? 'image/jpeg'
        : rawType.includes('png')
          ? 'image/png'
          : 'image/jpeg';
  const ext = mime === 'image/png' ? 'png' : mime === 'image/gif' ? 'gif' : 'jpg';

  const form = new FormData();
  form.append(
    'imageFiles',
    new Blob([buf], { type: mime }),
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

async function uploadNaverDetailContentImages(
  accessToken: string,
  detailHtml: string,
  representativeImageUrl?: string,
  uploadedRepUrl?: string,
): Promise<string> {
  let html = detailHtml;
  if (representativeImageUrl && uploadedRepUrl && html.includes(representativeImageUrl)) {
    html = html.split(representativeImageUrl).join(uploadedRepUrl);
  }
  const matches = Array.from(html.matchAll(/<img\b[^>]*\bsrc=["'](https?:\/\/[^"']+)["']/gi));
  const uniqueExternal = Array.from(
    new Set(
      matches
        .map((m) => m[1]!)
        .filter((u) => !/pstatic\.net|naver\.net/i.test(u) && u !== uploadedRepUrl),
    ),
  ).slice(0, 6);

  for (const extUrl of uniqueExternal) {
    const cdnUrl = await uploadNaverProductImage(accessToken, extUrl).catch(() => null);
    if (cdnUrl) {
      html = html.split(extUrl).join(cdnUrl);
    }
  }
  return html;
}

export async function getNaverOriginProduct(
  creds: NaverCommerceAuthInput,
  originProductNo: string,
): Promise<NaverOriginProductDetailResult> {
  const { accessToken } = await issueNaverCommerceToken(creds);
  const res = await fetch(
    `${NAVER_COMMERCE_BASE}/v2/products/origin-products/${encodeURIComponent(originProductNo)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    },
  );
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      originProductNo,
      message: String(json.message ?? `HTTP ${res.status}`),
    };
  }
  const op = (json.originProduct ?? {}) as Record<string, unknown>;
  const sc = (json.smartstoreChannelProduct ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    status: res.status,
    originProductNo,
    statusType: op.statusType ? String(op.statusType) : undefined,
    channelProductDisplayStatusType: sc.channelProductDisplayStatusType
      ? String(sc.channelProductDisplayStatusType)
      : undefined,
    naverShoppingRegistration:
      typeof sc.naverShoppingRegistration === 'boolean'
        ? sc.naverShoppingRegistration
        : undefined,
    name: op.name ? String(op.name) : undefined,
    stockQuantity: typeof op.stockQuantity === 'number' ? op.stockQuantity : undefined,
    salePrice: typeof op.salePrice === 'number' ? op.salePrice : undefined,
    raw: json,
  };
}

export function buildNaverStatusAndStockPatchBody(
  currentRaw: Record<string, unknown>,
  patch: {
    statusType?: 'SALE' | 'OUTOFSTOCK' | 'SUSPENSION';
    channelProductDisplayStatusType?: 'ON' | 'SUSPENSION';
    naverShoppingRegistration?: boolean;
    stockQuantity?: number;
    salePrice?: number;
  },
): Record<string, unknown> {
  const originProduct = structuredClone(
    (currentRaw.originProduct ?? {}) as Record<string, unknown>,
  );
  const smartstoreChannelProduct = structuredClone(
    (currentRaw.smartstoreChannelProduct ?? {}) as Record<string, unknown>,
  );

  if (patch.statusType) {
    originProduct.statusType = patch.statusType;
  }
  if (typeof patch.stockQuantity === 'number' && Number.isFinite(patch.stockQuantity)) {
    originProduct.stockQuantity = Math.max(0, Math.min(99999, Math.floor(patch.stockQuantity)));
  }
  if (typeof patch.salePrice === 'number' && Number.isFinite(patch.salePrice) && patch.salePrice >= 100) {
    originProduct.salePrice = Math.max(100, Math.round(patch.salePrice / 10) * 10);
  }
  if (patch.channelProductDisplayStatusType) {
    smartstoreChannelProduct.channelProductDisplayStatusType = patch.channelProductDisplayStatusType;
  }
  if (typeof patch.naverShoppingRegistration === 'boolean') {
    smartstoreChannelProduct.naverShoppingRegistration = patch.naverShoppingRegistration;
  }

  return { originProduct, smartstoreChannelProduct };
}

export async function patchNaverOriginProductStatusAndStock(
  creds: NaverCommerceAuthInput,
  originProductNo: string,
  patch: {
    statusType?: 'SALE' | 'OUTOFSTOCK' | 'SUSPENSION';
    channelProductDisplayStatusType?: 'ON' | 'SUSPENSION';
    naverShoppingRegistration?: boolean;
    stockQuantity?: number;
    salePrice?: number;
  },
): Promise<NaverOriginProductPatchResult> {
  const current = await getNaverOriginProduct(creds, originProductNo);
  if (!current.ok || !current.raw) {
    return {
      ok: false,
      status: current.status,
      originProductNo,
      message: `네이버 원상품(${originProductNo}) 조회 실패(${current.status}): ${current.message ?? '오류'}`,
    };
  }

  const body = buildNaverStatusAndStockPatchBody(current.raw, patch);
  const { accessToken } = await issueNaverCommerceToken(creds);
  const putRes = await fetch(
    `${NAVER_COMMERCE_BASE}/v2/products/origin-products/${encodeURIComponent(originProductNo)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    },
  );
  const putJson = (await putRes.json().catch(() => ({}))) as Record<string, unknown>;
  if (!putRes.ok) {
    return {
      ok: false,
      status: putRes.status,
      originProductNo,
      message: `네이버 원상품(${originProductNo}) 상태·재고 갱신 실패(${putRes.status}): ${String(putJson.message ?? JSON.stringify(putJson).slice(0, 160))}`,
    };
  }

  const op = body.originProduct as Record<string, unknown>;
  const sc = body.smartstoreChannelProduct as Record<string, unknown>;
  return {
    ok: true,
    status: putRes.status,
    originProductNo,
    statusType: typeof op.statusType === 'string' ? op.statusType : undefined,
    channelProductDisplayStatusType:
      typeof sc.channelProductDisplayStatusType === 'string'
        ? sc.channelProductDisplayStatusType
        : undefined,
    stockQuantity: typeof op.stockQuantity === 'number' ? op.stockQuantity : undefined,
    salePrice: typeof op.salePrice === 'number' ? op.salePrice : undefined,
    message: `네이버 원상품(${originProductNo}) 갱신 완료 (상태 ${String(op.statusType ?? '-')} / 전시 ${String(sc.channelProductDisplayStatusType ?? '-')} / 재고 ${String(op.stockQuantity ?? '-')})`,
  };
}

export async function updateNaverSmartStoreProductLive(
  creds: NaverCommerceAuthInput,
  originProductNo: string,
  payload: Record<string, unknown>,
  representativeImageUrl?: string,
  options?: { privateDraft?: boolean },
): Promise<{
  ok: boolean;
  status: number;
  originProductNo?: string;
  smartstoreChannelProductNo?: string;
  uploadedImageUrl?: string;
  verifiedStatusType?: string;
  verifiedDisplayStatus?: string;
  message: string;
}> {
  const existing = await getNaverOriginProduct(creds, originProductNo);
  if (!existing.ok) {
    return {
      ok: false,
      status: existing.status,
      message: `네이버 기존 원상품(${originProductNo}) 조회 실패(${existing.status}): ${existing.message ?? '오류'}`,
    };
  }

  const { accessToken } = await issueNaverCommerceToken(creds);
  const bodyPayload = structuredClone(payload);
  const privateDraft = options?.privateDraft === true;
  const origin = (bodyPayload.originProduct ?? {}) as Record<string, unknown>;
  const channel = (bodyPayload.smartstoreChannelProduct ?? {}) as Record<string, unknown>;

  if (privateDraft) {
    origin.statusType = 'SUSPENSION';
    channel.channelProductDisplayStatusType = 'SUSPENSION';
    channel.naverShoppingRegistration = false;
  } else {
    origin.statusType = 'SALE';
    channel.channelProductDisplayStatusType = 'ON';
    channel.naverShoppingRegistration = true;
  }

  let uploadedUrl: string | undefined;
  const existingOrigin = (existing.raw?.originProduct ?? {}) as Record<string, unknown>;
  const existingImages = existingOrigin.images as Record<string, unknown> | undefined;

  if (representativeImageUrl && representativeImageUrl.startsWith('http')) {
    const naverImg = await uploadNaverProductImage(accessToken, representativeImageUrl).catch(
      () => null,
    );
    if (naverImg) {
      uploadedUrl = naverImg;
      origin.images = { representativeImage: { url: naverImg } };
    } else if (existingImages) {
      origin.images = existingImages;
    }
  } else if (existingImages) {
    origin.images = existingImages;
  }

  if (typeof origin.detailContent === 'string' && origin.detailContent.includes('<img')) {
    origin.detailContent = await uploadNaverDetailContentImages(
      accessToken,
      origin.detailContent,
      representativeImageUrl,
      uploadedUrl,
    );
  }

  bodyPayload.originProduct = origin;
  bodyPayload.smartstoreChannelProduct = channel;

  const putRes = await fetch(
    `${NAVER_COMMERCE_BASE}/v2/products/origin-products/${encodeURIComponent(originProductNo)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(15000),
    },
  );
  const json = (await putRes.json().catch(() => ({}))) as Record<string, unknown>;
  if (!putRes.ok) {
    return {
      ok: false,
      status: putRes.status,
      uploadedImageUrl: uploadedUrl,
      message: `네이버 기존 상품 수정 오류(${putRes.status}): ${JSON.stringify(json).slice(0, 200)}`,
    };
  }

  const check = await getNaverOriginProduct(creds, originProductNo).catch(() => null);
  const verifiedStatusType = check?.ok ? check.statusType : String(origin.statusType ?? '');
  const verifiedDisplayStatus = check?.ok
    ? check.channelProductDisplayStatusType
    : String(channel.channelProductDisplayStatusType ?? '');

  return {
    ok: true,
    status: putRes.status,
    originProductNo,
    smartstoreChannelProductNo: json.smartstoreChannelProductNo
      ? String(json.smartstoreChannelProductNo)
      : originProductNo,
    uploadedImageUrl: uploadedUrl,
    verifiedStatusType,
    verifiedDisplayStatus,
    message: privateDraft
      ? `네이버 기존 원상품(${originProductNo}) 비공개 수정 완료 (중복생성 차단 · 상태 ${verifiedStatusType} / 전시 ${verifiedDisplayStatus})`
      : `네이버 기존 원상품(${originProductNo}) LIVE 공개 전환·수정 완료 (중복생성 차단 · 상태 ${verifiedStatusType} / 전시 ${verifiedDisplayStatus})`,
  };
}

export async function registerNaverSmartStoreProductLive(
  creds: NaverCommerceAuthInput,
  payload: Record<string, unknown>,
  representativeImageUrl?: string,
  options?: { privateDraft?: boolean },
): Promise<{
  ok: boolean;
  originProductNo?: string;
  smartstoreChannelProductNo?: string;
  uploadedImageUrl?: string;
  verifiedStatusType?: string;
  verifiedDisplayStatus?: string;
  message: string;
}> {
  const { accessToken } = await issueNaverCommerceToken(creds);
  const bodyPayload = structuredClone(payload);
  const privateDraft = options?.privateDraft === true;
  let uploadedUrl: string | undefined;

  if (privateDraft) {
    // Naver POST /v2/products only accepts statusType='SALE' on creation; keep display SUSPENSION & shopping=false
    // so it is never publicly exposed, then immediately PUT originProduct.statusType='SUSPENSION'.
    const origin = (bodyPayload.originProduct ?? {}) as Record<string, unknown>;
    const channel = (bodyPayload.smartstoreChannelProduct ?? {}) as Record<string, unknown>;
    origin.statusType = 'SALE';
    channel.channelProductDisplayStatusType = 'SUSPENSION';
    channel.naverShoppingRegistration = false;
    bodyPayload.originProduct = origin;
    bodyPayload.smartstoreChannelProduct = channel;
  }

  if (representativeImageUrl && representativeImageUrl.startsWith('http')) {
    const naverImg = await uploadNaverProductImage(
      accessToken,
      representativeImageUrl,
    );
    if (!naverImg) {
      return {
        ok: false,
        message: '네이버 상품 이미지 업로드(/v1/product-images/upload)에 실패했습니다.',
      };
    }
    uploadedUrl = naverImg;
    const origin = (bodyPayload.originProduct ?? {}) as Record<string, unknown>;
    origin.images = { representativeImage: { url: naverImg } };
    let existingDetail = String(origin.detailContent ?? '');
    if (!existingDetail.includes('<div') && !existingDetail.includes('<img')) {
      const escapedText = existingDetail
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br/>');
      origin.detailContent = `<div style="max-width:860px;margin:0 auto;font-family:sans-serif;line-height:1.7;"><div style="text-align:center;margin-bottom:24px;"><img src="${naverImg}" alt="상품 대표 이미지" style="max-width:100%;height:auto;" /></div><div style="padding:16px;background:#f8fafc;border-radius:8px;font-size:14px;color:#1e293b;">${escapedText}</div></div>`;
    } else {
      origin.detailContent = await uploadNaverDetailContentImages(
        accessToken,
        existingDetail,
        representativeImageUrl,
        naverImg,
      );
    }
    bodyPayload.originProduct = origin;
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
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      uploadedImageUrl: uploadedUrl,
      message: `네이버 상품 등록 오류(${res.status}): ${JSON.stringify(json)}`,
    };
  }

  const originProductNo = json.originProductNo ? String(json.originProductNo) : undefined;
  const smartstoreChannelProductNo = json.smartstoreChannelProductNo
    ? String(json.smartstoreChannelProductNo)
    : undefined;

  let suspendError: string | undefined;
  if (privateDraft && originProductNo) {
    const suspendPayload = structuredClone(bodyPayload);
    const sOrigin = (suspendPayload.originProduct ?? {}) as Record<string, unknown>;
    const sChannel = (suspendPayload.smartstoreChannelProduct ?? {}) as Record<string, unknown>;
    sOrigin.statusType = 'SUSPENSION';
    sChannel.channelProductDisplayStatusType = 'SUSPENSION';
    sChannel.naverShoppingRegistration = false;
    suspendPayload.originProduct = sOrigin;
    suspendPayload.smartstoreChannelProduct = sChannel;

    const putRes = await fetch(
      `${NAVER_COMMERCE_BASE}/v2/products/origin-products/${encodeURIComponent(originProductNo)}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(suspendPayload),
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!putRes.ok) {
      const putErr = await putRes.text().catch(() => '');
      suspendError = `판매중지 전환 실패(${putRes.status}): ${putErr.slice(0, 200)}`;
    }
  }

  let verifiedStatusType: string | undefined;
  let verifiedDisplayStatus: string | undefined;
  if (originProductNo) {
    const check = await getNaverOriginProduct(creds, originProductNo).catch(() => null);
    if (check?.ok) {
      verifiedStatusType = check.statusType;
      verifiedDisplayStatus = check.channelProductDisplayStatusType;
    }
  }

  return {
    ok: !suspendError,
    originProductNo,
    smartstoreChannelProductNo,
    uploadedImageUrl: uploadedUrl,
    verifiedStatusType,
    verifiedDisplayStatus,
    message: suspendError
      ? `네이버 원상품(${originProductNo}) 생성 후 ${suspendError}`
      : verifiedStatusType && verifiedStatusType !== 'SALE'
        ? `네이버 스마트스토어 비공개 등록 완료 (원상품 ${originProductNo}, 상태 ${verifiedStatusType} / 전시 ${verifiedDisplayStatus ?? 'SUSPENSION'})`
        : `네이버 스마트스토어 LIVE 상품 등록 완료 (원상품 ${originProductNo ?? '-'})`,
  };
}

export function mapKoreanCourierToNaverCode(courierName: string | null | undefined): string {
  const raw = (courierName ?? '').trim();
  if (/한진/i.test(raw)) return 'HANJIN';
  if (/롯데|현대/i.test(raw)) return 'HYUNDAI';
  if (/우체국/i.test(raw)) return 'EPOST';
  if (/로젠/i.test(raw)) return 'KGB';
  if (/경동/i.test(raw)) return 'KDEXP';
  return 'CJGLS';
}

function formatNaverKstIso(dt: Date): string {
  const kst = new Date(dt.getTime() + 9 * 60 * 60 * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())}T${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}:${pad(kst.getUTCSeconds())}.${pad(kst.getUTCMilliseconds(), 3)}+09:00`;
}

export async function fetchNaverChangedOrders(
  creds: NaverCommerceAuthInput,
  options?: { hoursBack?: number; lastChangedType?: 'PAYED' | 'DISPATCHED' | 'PURCHASE_DECIDED' },
): Promise<NaverOrdersPollResult> {
  try {
    const { accessToken } = await issueNaverCommerceToken(creds);
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    };
    const hoursBack = Math.min(24, Math.max(1, options?.hoursBack ?? 24));
    const fromDt = new Date(Date.now() - hoursBack * 60 * 60 * 1000);
    const params = new URLSearchParams({
      lastChangedFrom: formatNaverKstIso(fromDt),
      lastChangedType: options?.lastChangedType ?? 'PAYED',
      limitCount: '100',
    });

    const listRes = await fetch(
      `${NAVER_COMMERCE_BASE}/v1/pay-order/seller/product-orders/last-changed-statuses?${params.toString()}`,
      { headers, signal: AbortSignal.timeout(10000) },
    );
    const listJson = (await listRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!listRes.ok) {
      return {
        ok: false,
        status: listRes.status,
        orders: [],
        message: `네이버 주문 변경내역 조회 오류(${listRes.status}): ${String(listJson.message ?? '실패')}`,
      };
    }

    const dataObj = (listJson.data ?? {}) as Record<string, unknown>;
    const rawChanged = Array.isArray(dataObj.lastChangeStatuses)
      ? (dataObj.lastChangeStatuses as Record<string, unknown>[])
      : [];
    const productOrderIds = Array.from(
      new Set(
        rawChanged
          .map((r) => String(r.productOrderId ?? '').trim())
          .filter(Boolean),
      ),
    );

    if (productOrderIds.length === 0) {
      return {
        ok: true,
        status: listRes.status,
        orders: [],
        message: `네이버 스마트스토어 최근 ${hoursBack}시간 신규 결제완료(PAYED) 주문 0건`,
      };
    }

    // Manual Rule NAVER-ORDER-001: Query in chunks of max 30 productOrderIds
    const detailed: NaverProductOrderItem[] = [];
    for (let i = 0; i < productOrderIds.length; i += 30) {
      const chunk = productOrderIds.slice(i, i + 30);
      const qRes = await fetch(
        `${NAVER_COMMERCE_BASE}/v1/pay-order/seller/product-orders/query`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ productOrderIds: chunk }),
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!qRes.ok) continue;
      const qJson = (await qRes.json().catch(() => ({}))) as Record<string, unknown>;
      const rows = Array.isArray(qJson.data) ? (qJson.data as Record<string, unknown>[]) : [];
      for (const row of rows) {
        const ord = (row.order ?? {}) as Record<string, unknown>;
        const po = (row.productOrder ?? {}) as Record<string, unknown>;
        const ship = (po.shippingAddress ?? {}) as Record<string, unknown>;
        detailed.push({
          productOrderId: String(po.productOrderId ?? ''),
          orderId: String(ord.orderId ?? ''),
          productOrderStatus: String(po.productOrderStatus ?? ''),
          productId: String(po.productId ?? ''),
          originProductNo: String(po.originalProductId ?? po.productId ?? ''),
          productName: String(po.productName ?? '').trim(),
          productOption: String(po.productOption ?? '').trim(),
          optionManageCode: String(po.optionManageCode ?? '').trim(),
          sellerProductCode: String(
            po.optionManageCode ?? po.sellerProductCode ?? po.sellerCustomCode1 ?? '',
          ).trim(),
          quantity: Math.max(1, Number(po.quantity ?? 1) || 1),
          unitPriceKrw: Number(po.unitPrice ?? 0) || 0,
          totalPaymentAmountKrw: Number(po.totalPaymentAmount ?? 0) || 0,
          deliveryFeeAmountKrw: Number(po.deliveryFeeAmount ?? 0) || 0,
          receiverName: String(ship.name ?? ord.ordererName ?? '네이버 고객').trim(),
          receiverPhone: String(ship.tel1 ?? ord.ordererTel ?? '010-0000-0000').trim(),
          postalCode: String(ship.zipCode ?? '06236').replace(/\D/g, '').slice(0, 5) || '06236',
          address: String(ship.baseAddress ?? '').trim() || '주소 확인 필요',
          addressDetail: String(ship.detailedAddress ?? '').trim(),
          deliveryMemo: String(po.shippingMemo ?? '문 앞에 놓아주세요').trim(),
          paymentDate: String(ord.paymentDate ?? new Date().toISOString()),
        });
      }
    }

    return {
      ok: true,
      status: listRes.status,
      orders: detailed,
      message: `네이버 스마트스토어 신규 결제완료(PAYED) 상품주문 ${detailed.length}건 조회 완료`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      orders: [],
      message: `네이버 주문 수집 오류: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function confirmNaverProductOrders(
  creds: NaverCommerceAuthInput,
  productOrderIds: string[],
): Promise<{ ok: boolean; status: number; confirmedIds: string[]; message: string }> {
  const cleanIds = Array.from(new Set(productOrderIds.map((id) => id.trim()).filter(Boolean)));
  if (cleanIds.length === 0) {
    return { ok: true, status: 200, confirmedIds: [], message: '발주확인 대상 없음' };
  }
  const { accessToken } = await issueNaverCommerceToken(creds);
  const confirmedIds: string[] = [];
  let lastStatus = 200;

  for (let i = 0; i < cleanIds.length; i += 30) {
    const chunk = cleanIds.slice(i, i + 30);
    const res = await fetch(
      `${NAVER_COMMERCE_BASE}/v1/pay-order/seller/product-orders/confirm`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ productOrderIds: chunk }),
        signal: AbortSignal.timeout(10000),
      },
    );
    lastStatus = res.status;
    if (res.ok) {
      confirmedIds.push(...chunk);
    }
  }

  return {
    ok: confirmedIds.length === cleanIds.length,
    status: lastStatus,
    confirmedIds,
    message: `네이버 스마트스토어 발주확인 ${confirmedIds.length}/${cleanIds.length}건 완료`,
  };
}

export async function dispatchNaverProductOrders(
  creds: NaverCommerceAuthInput,
  dispatches: Array<{
    productOrderId: string;
    deliveryCompanyCode: string;
    trackingNumber: string;
    dispatchDate?: string;
  }>,
): Promise<{ ok: boolean; status: number; message: string }> {
  if (dispatches.length === 0) {
    return { ok: true, status: 200, message: '발송처리 대상 없음' };
  }
  const { accessToken } = await issueNaverCommerceToken(creds);
  const nowKst = formatNaverKstIso(new Date());
  const res = await fetch(
    `${NAVER_COMMERCE_BASE}/v1/pay-order/seller/product-orders/dispatch`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        dispatchProductOrders: dispatches.map((d) => ({
          productOrderId: d.productOrderId,
          deliveryMethod: 'DELIVERY',
          deliveryCompanyCode: d.deliveryCompanyCode,
          trackingNumber: d.trackingNumber,
          dispatchDate: d.dispatchDate ?? nowKst,
        })),
      }),
      signal: AbortSignal.timeout(12000),
    },
  );
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `네이버 스마트스토어 송장 발송처리 ${dispatches.length}건 완료`
      : `네이버 송장 발송처리 오류(${res.status}): ${String(json.message ?? JSON.stringify(json))}`,
  };
}
