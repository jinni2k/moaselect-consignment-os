import crypto from 'node:crypto';

const COUPANG_GATEWAY = 'https://api-gateway.coupang.com';

export interface CoupangWingAuthInput {
  vendorId: string;
  accessKey: string;
  secretKey: string;
}

export interface CoupangShippingPlaceSummary {
  code: string;
  name: string;
  usable: boolean;
  address: string;
  addressDetail?: string;
  zipCode?: string;
  companyContactNumber?: string;
  deliverCode?: string;
  remoteDeliverable?: boolean;
}

export interface CoupangCategoryMetaAttribute {
  attributeTypeName: string;
  required: string;
  exposed: string;
  dataType: string;
  basicUnit: string;
  usableUnits: string[];
  attributeValues: Array<{ attributeValueName: string }>;
}

export interface CoupangCategoryNoticeCategory {
  noticeCategoryName: string;
  noticeCategoryDetailNames: Array<{
    noticeCategoryDetailName: string;
    required: string;
  }>;
}

export interface CoupangCategoryMeta {
  displayCategoryCode: number;
  attributes: CoupangCategoryMetaAttribute[];
  noticeCategories: CoupangCategoryNoticeCategory[];
  certifications: Array<{
    certificationType: string;
    name: string;
    required: string;
  }>;
}

export interface CoupangWingHealthResult {
  ok: boolean;
  vendorId?: string;
  outboundPlaces?: CoupangShippingPlaceSummary[];
  returnCenters?: CoupangShippingPlaceSummary[];
  defaultOutboundCode?: string;
  defaultReturnCenterCode?: string;
  message: string;
}

export interface CoupangSellerProductCreateResult {
  ok: boolean;
  status: number;
  sellerProductId?: string;
  code?: string;
  message: string;
  raw?: Record<string, unknown>;
}

export interface CoupangSellerProductItemSummary {
  vendorItemId: string;
  sellerProductItemId?: string;
  itemName?: string;
  externalVendorSku?: string;
  salePrice?: number;
  maximumBuyCount?: number;
}

export interface CoupangSellerProductDetailResult {
  ok: boolean;
  status: number;
  sellerProductId: string;
  statusName?: string;
  sellerProductName?: string;
  displayCategoryCode?: number;
  vendorUserId?: string;
  requested?: boolean;
  vendorItemIds?: string[];
  items?: CoupangSellerProductItemSummary[];
  rawData?: Record<string, unknown>;
  message?: string;
}

export interface CoupangVendorItemControlResult {
  ok: boolean;
  status: number;
  vendorItemId: string;
  action: 'STOP_SALE' | 'RESUME_SALE' | 'UPDATE_QUANTITY' | 'UPDATE_PRICE';
  code?: string;
  message: string;
}

export interface CoupangOrdersheetItem {
  vendorItemId: string;
  sellerProductId: string;
  sellerProductName: string;
  vendorItemName?: string;
  externalVendorSkuCode: string;
  shippingCount: number;
  salesPriceKrw: number;
  orderPriceKrw: number;
}

export interface CoupangOrdersheetRecord {
  shipmentBoxId: string;
  orderId: string;
  orderedAt: string;
  status: string;
  receiverName: string;
  receiverPhone: string;
  postalCode: string;
  address: string;
  addressDetail: string;
  deliveryMemo: string;
  shippingPriceKrw: number;
  remotePriceKrw: number;
  items: CoupangOrdersheetItem[];
}

export interface CoupangOrdersheetPollResult {
  ok: boolean;
  status: number;
  orders: CoupangOrdersheetRecord[];
  message: string;
}

export function buildCoupangWingHmacAuthorization(params: {
  method: string;
  path: string;
  query: string;
  accessKey: string;
  secretKey: string;
  now?: Date;
}): string {
  const dt = params.now ?? new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const yy = String(dt.getUTCFullYear()).slice(-2);
  const signedDate = `${yy}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`;
  const message = `${signedDate}${params.method.toUpperCase()}${params.path}${params.query}`;
  const signature = crypto
    .createHmac('sha256', params.secretKey)
    .update(message)
    .digest('hex');
  return `CEA algorithm=HmacSHA256, access-key=${params.accessKey}, signed-date=${signedDate}, signature=${signature}`;
}

async function coupangRequest(
  creds: CoupangWingAuthInput,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  query = '',
  body?: unknown,
): Promise<{ status: number; ok: boolean; json: Record<string, unknown> }> {
  const url = `${COUPANG_GATEWAY}${path}${query ? `?${query}` : ''}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: buildCoupangWingHmacAuthorization({
        method,
        path,
        query,
        accessKey: creds.accessKey.trim(),
        secretKey: creds.secretKey.trim(),
      }),
      'Content-Type': 'application/json;charset=UTF-8',
      'X-EXTENDED-TIMEOUT': '90000',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = { message: text.slice(0, 300) };
  }
  return { status: res.status, ok: res.ok, json };
}

export async function checkCoupangWingHealth(
  creds: CoupangWingAuthInput,
): Promise<CoupangWingHealthResult> {
  const vendorId = creds.vendorId.trim();
  const accessKey = creds.accessKey.trim();
  const secretKey = creds.secretKey.trim();
  if (!vendorId || !accessKey || !secretKey) {
    return {
      ok: false,
      message: '쿠팡 윙 Vendor ID, Access Key, Secret Key를 모두 입력하세요.',
    };
  }

  try {
    const [outRes, retRes] = await Promise.all([
      coupangRequest(
        { vendorId, accessKey, secretKey },
        'GET',
        '/v2/providers/marketplace_openapi/apis/api/v2/vendor/shipping-place/outbound',
        'pageNum=1&pageSize=20',
      ),
      coupangRequest(
        { vendorId, accessKey, secretKey },
        'GET',
        `/v2/providers/openapi/apis/api/v4/vendors/${encodeURIComponent(vendorId)}/returnShippingCenters`,
        'pageNum=1&pageSize=20',
      ),
    ]);

    if (!outRes.ok && !retRes.ok) {
      const errMsg = String(
        outRes.json.message ?? retRes.json.message ?? `HTTP ${outRes.status}`,
      );
      return {
        ok: false,
        vendorId,
        message: `쿠팡 윙 API 인증 오류(${outRes.status}): ${errMsg}`,
      };
    }

    const rawOut = Array.isArray(outRes.json.content)
      ? (outRes.json.content as Record<string, unknown>[])
      : [];
    const outboundPlaces: CoupangShippingPlaceSummary[] = rawOut.map((item) => {
      const addrs = Array.isArray(item.placeAddresses)
        ? (item.placeAddresses as Record<string, unknown>[])
        : [];
      const first = addrs[0] ?? {};
      const remotes = Array.isArray(item.remoteInfos)
        ? (item.remoteInfos as Record<string, unknown>[])
        : [];
      const firstRemote = remotes.find((r) => r.usable !== false) ?? remotes[0];
      const remoteDeliveryCode = String(firstRemote?.deliveryCode ?? '').trim() || undefined;
      return {
        code: String(item.outboundShippingPlaceCode ?? ''),
        name: String(item.shippingPlaceName ?? '출고지'),
        usable: item.usable !== false,
        address: String(first.returnAddress ?? ''),
        addressDetail: String(first.returnAddressDetail ?? ''),
        zipCode: String(first.returnZipCode ?? ''),
        companyContactNumber: String(first.companyContactNumber ?? ''),
        deliverCode: remoteDeliveryCode,
        remoteDeliverable: Boolean(remoteDeliveryCode),
      };
    });

    const retData = (retRes.json.data ?? {}) as Record<string, unknown>;
    const rawRet = Array.isArray(retData.content)
      ? (retData.content as Record<string, unknown>[])
      : [];
    const returnCenters: CoupangShippingPlaceSummary[] = rawRet.map((item) => {
      const addrs = Array.isArray(item.placeAddresses)
        ? (item.placeAddresses as Record<string, unknown>[])
        : [];
      const first = addrs[0] ?? {};
      return {
        code: String(item.returnCenterCode ?? ''),
        name: String(item.shippingPlaceName ?? '반품지'),
        usable: item.usable !== false,
        address: String(first.returnAddress ?? ''),
        addressDetail: String(first.returnAddressDetail ?? ''),
        zipCode: String(first.returnZipCode ?? ''),
        companyContactNumber: String(first.companyContactNumber ?? ''),
        deliverCode: String(item.deliverCode ?? ''),
      };
    });

    const defaultOutboundCode =
      outboundPlaces.find((p) => p.usable)?.code || outboundPlaces[0]?.code;
    const defaultReturnCenterCode =
      returnCenters.find((p) => p.usable)?.code || returnCenters[0]?.code;

    return {
      ok: true,
      vendorId,
      outboundPlaces,
      returnCenters,
      defaultOutboundCode,
      defaultReturnCenterCode,
      message: `쿠팡 윙(${vendorId}) LIVE Open API 정상 연결 (출고지 ${outboundPlaces.length}건, 반품지 ${returnCenters.length}건)`,
    };
  } catch (err) {
    return {
      ok: false,
      vendorId,
      message: `쿠팡 윙 API 접속 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function predictCoupangCategory(
  creds: CoupangWingAuthInput,
  productName: string,
): Promise<{ ok: boolean; categoryId?: string; categoryName?: string; message?: string }> {
  const res = await coupangRequest(
    creds,
    'POST',
    '/v2/providers/openapi/apis/api/v1/categorization/predict',
    '',
    { productName },
  );
  const data = (res.json.data ?? {}) as Record<string, unknown>;
  if (res.ok && data.predictedCategoryId) {
    return {
      ok: true,
      categoryId: String(data.predictedCategoryId),
      categoryName: String(data.predictedCategoryName ?? ''),
    };
  }
  return {
    ok: false,
    message: String(res.json.message ?? `HTTP ${res.status}`),
  };
}

export async function fetchCoupangCategoryMeta(
  creds: CoupangWingAuthInput,
  displayCategoryCode: number,
): Promise<CoupangCategoryMeta | null> {
  const res = await coupangRequest(
    creds,
    'GET',
    `/v2/providers/seller_api/apis/api/v1/marketplace/meta/category-related-metas/display-category-codes/${displayCategoryCode}`,
  );
  if (!res.ok) return null;
  const data = (res.json.data ?? {}) as Record<string, unknown>;
  const rawAttrs = Array.isArray(data.attributes)
    ? (data.attributes as Record<string, unknown>[])
    : [];
  const rawNotices = Array.isArray(data.noticeCategories)
    ? (data.noticeCategories as Record<string, unknown>[])
    : [];
  const rawCerts = Array.isArray(data.certifications)
    ? (data.certifications as Record<string, unknown>[])
    : [];

  return {
    displayCategoryCode,
    attributes: rawAttrs.map((a) => ({
      attributeTypeName: String(a.attributeTypeName ?? ''),
      required: String(a.required ?? 'OPTIONAL'),
      exposed: String(a.exposed ?? 'NONE'),
      dataType: String(a.dataType ?? 'STRING'),
      basicUnit: String(a.basicUnit ?? '없음'),
      usableUnits: Array.isArray(a.usableUnits) ? a.usableUnits.map(String) : [],
      attributeValues: Array.isArray(a.attributeValues)
        ? (a.attributeValues as Record<string, unknown>[]).map((v) => ({
            attributeValueName: String(v.attributeValueName ?? ''),
          }))
        : [],
    })),
    noticeCategories: rawNotices.map((nc) => ({
      noticeCategoryName: String(nc.noticeCategoryName ?? ''),
      noticeCategoryDetailNames: Array.isArray(nc.noticeCategoryDetailNames)
        ? (nc.noticeCategoryDetailNames as Record<string, unknown>[]).map((d) => ({
            noticeCategoryDetailName: String(d.noticeCategoryDetailName ?? ''),
            required: String(d.required ?? 'OPTIONAL'),
          }))
        : [],
    })),
    certifications: rawCerts.map((c) => ({
      certificationType: String(c.certificationType ?? ''),
      name: String(c.name ?? ''),
      required: String(c.required ?? 'OPTIONAL'),
    })),
  };
}

export async function createCoupangSellerProduct(
  creds: CoupangWingAuthInput,
  payload: Record<string, unknown>,
): Promise<CoupangSellerProductCreateResult> {
  const res = await coupangRequest(
    creds,
    'POST',
    '/v2/providers/seller_api/apis/api/v1/marketplace/seller-products',
    '',
    payload,
  );
  const code = String(res.json.code ?? '');
  const dataVal = res.json.data;
  const ok = res.ok && (code === 'SUCCESS' || (dataVal !== undefined && dataVal !== null && code !== 'ERROR'));
  if (!ok) {
    return {
      ok: false,
      status: res.status,
      code,
      message: String(res.json.message ?? `쿠팡 윙 HTTP ${res.status}`),
      raw: res.json,
    };
  }
  return {
    ok: true,
    status: res.status,
    sellerProductId: String(dataVal),
    code: code || 'SUCCESS',
    message: String(res.json.message ?? '쿠팡 윙 상품 등록 성공'),
    raw: res.json,
  };
}

export async function updateCoupangSellerProduct(
  creds: CoupangWingAuthInput,
  payload: Record<string, unknown>,
): Promise<CoupangSellerProductCreateResult> {
  const res = await coupangRequest(
    creds,
    'PUT',
    '/v2/providers/seller_api/apis/api/v1/marketplace/seller-products',
    '',
    payload,
  );
  const code = String(res.json.code ?? '');
  const dataVal = res.json.data;
  const ok = res.ok && (code === 'SUCCESS' || (dataVal !== undefined && dataVal !== null && code !== 'ERROR'));
  if (!ok) {
    return {
      ok: false,
      status: res.status,
      code,
      message: String(res.json.message ?? `쿠팡 윙 HTTP ${res.status}`),
      raw: res.json,
    };
  }
  return {
    ok: true,
    status: res.status,
    sellerProductId: String(dataVal ?? payload.sellerProductId ?? ''),
    code: code || 'SUCCESS',
    message: String(res.json.message ?? '쿠팡 윙 상품 수정 성공'),
    raw: res.json,
  };
}

export async function getCoupangSellerProduct(
  creds: CoupangWingAuthInput,
  sellerProductId: string,
): Promise<CoupangSellerProductDetailResult> {
  const res = await coupangRequest(
    creds,
    'GET',
    `/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/${encodeURIComponent(sellerProductId)}`,
  );
  const data = (res.json.data ?? {}) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      sellerProductId,
      message: String(res.json.message ?? `HTTP ${res.status}`),
    };
  }
  const rawItems = Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : [];
  const items: CoupangSellerProductItemSummary[] = rawItems.map((it) => ({
    vendorItemId: it.vendorItemId !== undefined && it.vendorItemId !== null ? String(it.vendorItemId) : '',
    sellerProductItemId:
      it.sellerProductItemId !== undefined && it.sellerProductItemId !== null
        ? String(it.sellerProductItemId)
        : undefined,
    itemName: it.itemName ? String(it.itemName) : undefined,
    externalVendorSku: it.externalVendorSku ? String(it.externalVendorSku) : undefined,
    salePrice: typeof it.salePrice === 'number' ? it.salePrice : undefined,
    maximumBuyCount: typeof it.maximumBuyCount === 'number' ? it.maximumBuyCount : undefined,
  }));
  const vendorItemIds = items
    .map((it) => it.vendorItemId.trim())
    .filter((id) => /^\d+$/.test(id) && id !== '0');

  return {
    ok: true,
    status: res.status,
    sellerProductId: String(data.sellerProductId ?? sellerProductId),
    statusName: data.statusName ? String(data.statusName) : undefined,
    sellerProductName: data.sellerProductName ? String(data.sellerProductName) : undefined,
    displayCategoryCode:
      typeof data.displayCategoryCode === 'number' ? data.displayCategoryCode : undefined,
    vendorUserId: data.vendorUserId ? String(data.vendorUserId) : undefined,
    requested: typeof data.requested === 'boolean' ? data.requested : undefined,
    vendorItemIds,
    items,
    rawData: data,
  };
}

export function buildCoupangSellerProductUpdatePayload(
  sellerProductId: string,
  basePayload: Record<string, unknown>,
  existingItems?: CoupangSellerProductItemSummary[],
): Record<string, unknown> {
  const cloned = structuredClone(basePayload);
  const numericSellerProductId = Number(sellerProductId);
  cloned.sellerProductId =
    Number.isFinite(numericSellerProductId) && numericSellerProductId > 0
      ? numericSellerProductId
      : sellerProductId;

  if (Array.isArray(cloned.items) && existingItems && existingItems.length > 0) {
    const bySku = new Map<string, CoupangSellerProductItemSummary>();
    for (const ex of existingItems) {
      if (ex.externalVendorSku) {
        bySku.set(ex.externalVendorSku, ex);
      }
    }
    cloned.items = (cloned.items as Record<string, unknown>[]).map((item, idx) => {
      const sku = typeof item.externalVendorSku === 'string' ? item.externalVendorSku : '';
      const matched = (sku ? bySku.get(sku) : undefined) ?? existingItems[idx];
      if (!matched) return item;
      const next = { ...item };
      if (matched.sellerProductItemId && /^\d+$/.test(matched.sellerProductItemId)) {
        next.sellerProductItemId = Number(matched.sellerProductItemId);
      }
      if (matched.vendorItemId && /^\d+$/.test(matched.vendorItemId) && matched.vendorItemId !== '0') {
        next.vendorItemId = Number(matched.vendorItemId);
      }
      return next;
    });
  }

  return cloned;
}

export async function stopCoupangVendorItemSale(
  creds: CoupangWingAuthInput,
  vendorItemId: string,
): Promise<CoupangVendorItemControlResult> {
  const cleanId = vendorItemId.trim();
  const res = await coupangRequest(
    creds,
    'PUT',
    `/v2/providers/seller_api/apis/api/v1/marketplace/vendor-items/${encodeURIComponent(cleanId)}/sales/stop`,
  );
  const code = String(res.json.code ?? '');
  const ok = res.ok && code !== 'ERROR';
  return {
    ok,
    status: res.status,
    vendorItemId: cleanId,
    action: 'STOP_SALE',
    code,
    message: ok
      ? `쿠팡 옵션(${cleanId}) 판매중지 완료`
      : `쿠팡 옵션(${cleanId}) 판매중지 실패(${res.status}): ${String(res.json.message ?? '오류')}`,
  };
}

export async function resumeCoupangVendorItemSale(
  creds: CoupangWingAuthInput,
  vendorItemId: string,
): Promise<CoupangVendorItemControlResult> {
  const cleanId = vendorItemId.trim();
  const res = await coupangRequest(
    creds,
    'PUT',
    `/v2/providers/seller_api/apis/api/v1/marketplace/vendor-items/${encodeURIComponent(cleanId)}/sales/resume`,
  );
  const code = String(res.json.code ?? '');
  const ok = res.ok && code !== 'ERROR';
  return {
    ok,
    status: res.status,
    vendorItemId: cleanId,
    action: 'RESUME_SALE',
    code,
    message: ok
      ? `쿠팡 옵션(${cleanId}) 판매재개 완료`
      : `쿠팡 옵션(${cleanId}) 판매재개 실패(${res.status}): ${String(res.json.message ?? '오류')}`,
  };
}

export async function updateCoupangVendorItemQuantity(
  creds: CoupangWingAuthInput,
  vendorItemId: string,
  quantity: number,
): Promise<CoupangVendorItemControlResult> {
  const cleanId = vendorItemId.trim();
  const safeQty = Math.max(0, Math.min(99999, Math.floor(quantity)));
  const res = await coupangRequest(
    creds,
    'PUT',
    `/v2/providers/seller_api/apis/api/v1/marketplace/vendor-items/${encodeURIComponent(cleanId)}/quantities/${safeQty}`,
  );
  const code = String(res.json.code ?? '');
  const ok = res.ok && code !== 'ERROR';
  return {
    ok,
    status: res.status,
    vendorItemId: cleanId,
    action: 'UPDATE_QUANTITY',
    code,
    message: ok
      ? `쿠팡 옵션(${cleanId}) 재고 ${safeQty}개 반영 완료`
      : `쿠팡 옵션(${cleanId}) 재고 반영 실패(${res.status}): ${String(res.json.message ?? '오류')}`,
  };
}

export async function updateCoupangVendorItemPrice(
  creds: CoupangWingAuthInput,
  vendorItemId: string,
  priceKrw: number,
  forceSalePriceUpdate = true,
): Promise<CoupangVendorItemControlResult> {
  const cleanId = vendorItemId.trim();
  const safePrice = Math.max(100, Math.round(priceKrw / 10) * 10);
  const query = forceSalePriceUpdate ? 'forceSalePriceUpdate=true' : '';
  const res = await coupangRequest(
    creds,
    'PUT',
    `/v2/providers/seller_api/apis/api/v1/marketplace/vendor-items/${encodeURIComponent(cleanId)}/prices/${safePrice}`,
    query,
  );
  const code = String(res.json.code ?? '');
  const ok = res.ok && code !== 'ERROR';
  return {
    ok,
    status: res.status,
    vendorItemId: cleanId,
    action: 'UPDATE_PRICE',
    code,
    message: ok
      ? `쿠팡 옵션(${cleanId}) 판매가 ${safePrice.toLocaleString()}원 반영 완료`
      : `쿠팡 옵션(${cleanId}) 판매가 반영 실패(${res.status}): ${String(res.json.message ?? '오류')}`,
  };
}

function formatKstDate(dt: Date): string {
  const kst = new Date(dt.getTime() + 9 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())}`;
}

export function mapKoreanCourierToCoupangCode(courierName: string | null | undefined): string {
  const raw = (courierName ?? '').trim();
  if (/한진/i.test(raw)) return 'HANJIN';
  if (/롯데|현대/i.test(raw)) return 'HYUNDAI';
  if (/우체국/i.test(raw)) return 'EPOST';
  if (/로젠/i.test(raw)) return 'KGB';
  if (/경동/i.test(raw)) return 'KDEXP';
  return 'CJGLS';
}

export async function fetchCoupangOrdersheets(
  creds: CoupangWingAuthInput,
  options?: { status?: 'ACCEPT' | 'INSTRUCT' | 'DEPARTURE'; hoursBack?: number },
): Promise<CoupangOrdersheetPollResult> {
  const vendorId = creds.vendorId.trim();
  const status = options?.status ?? 'ACCEPT';
  const hoursBack = Math.min(24 * 7, Math.max(1, options?.hoursBack ?? 24));
  const now = new Date();
  const from = new Date(now.getTime() - hoursBack * 60 * 60 * 1000);
  const fromKst = encodeURIComponent(`${formatKstDate(from)}+09:00`);
  const toKst = encodeURIComponent(`${formatKstDate(now)}+09:00`);
  const query = `createdAtFrom=${fromKst}&createdAtTo=${toKst}&maxPerPage=50&status=${status}`;

  const res = await coupangRequest(
    creds,
    'GET',
    `/v2/providers/openapi/apis/api/v5/vendors/${encodeURIComponent(vendorId)}/ordersheets`,
    query,
  );
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      orders: [],
      message: `쿠팡 윙 발주서 조회 오류(${res.status}): ${String(res.json.message ?? '조회 실패')}`,
    };
  }
  const rawList = Array.isArray(res.json.data)
    ? (res.json.data as Record<string, unknown>[])
    : [];

  const orders: CoupangOrdersheetRecord[] = rawList.map((row) => {
    const receiver = (row.receiver ?? {}) as Record<string, unknown>;
    const orderer = (row.orderer ?? {}) as Record<string, unknown>;
    const rawItems = Array.isArray(row.orderItems)
      ? (row.orderItems as Record<string, unknown>[])
      : [];
    const shippingObj = (row.shippingPrice ?? {}) as Record<string, unknown>;
    const remoteObj = (row.remotePrice ?? {}) as Record<string, unknown>;

    return {
      shipmentBoxId: String(row.shipmentBoxId ?? ''),
      orderId: String(row.orderId ?? ''),
      orderedAt: String(row.orderedAt ?? new Date().toISOString()),
      status: String(row.status ?? status),
      receiverName: String(receiver.name ?? orderer.name ?? '쿠팡 고객').trim(),
      receiverPhone: String(receiver.safeNumber ?? receiver.receiverNumber ?? orderer.safeNumber ?? '010-0000-0000').trim(),
      postalCode: String(receiver.postCode ?? '06236').replace(/\D/g, '').slice(0, 5) || '06236',
      address: String(receiver.addr1 ?? '').trim() || '주소 확인 필요',
      addressDetail: String(receiver.addr2 ?? '').trim(),
      deliveryMemo: String(row.parcelPrintMessage ?? '문 앞에 놓아주세요').trim(),
      shippingPriceKrw: Number(shippingObj.units ?? row.shippingPrice ?? 0) || 0,
      remotePriceKrw: Number(remoteObj.units ?? row.remotePrice ?? 0) || 0,
      items: rawItems.map((it) => {
        const sp = (it.salesPrice ?? {}) as Record<string, unknown>;
        const op = (it.orderPrice ?? {}) as Record<string, unknown>;
        return {
          vendorItemId: String(it.vendorItemId ?? ''),
          sellerProductId: String(it.sellerProductId ?? ''),
          sellerProductName: String(it.sellerProductName ?? it.vendorItemName ?? '').trim(),
          vendorItemName: String(it.vendorItemName ?? '').trim(),
          externalVendorSkuCode: String(it.externalVendorSkuCode ?? '').trim(),
          shippingCount: Math.max(1, Number(it.shippingCount ?? 1) || 1),
          salesPriceKrw: Number(sp.units ?? it.salesPrice ?? 0) || 0,
          orderPriceKrw: Number(op.units ?? it.orderPrice ?? 0) || 0,
        };
      }),
    };
  });

  return {
    ok: true,
    status: res.status,
    orders,
    message: `쿠팡 윙(${vendorId}) ${status} 발주서 ${orders.length}건 조회 완료`,
  };
}

export async function acknowledgeCoupangOrdersheets(
  creds: CoupangWingAuthInput,
  shipmentBoxIds: string[],
): Promise<{ ok: boolean; status: number; message: string }> {
  const numericIds = shipmentBoxIds
    .map((id) => Number(id))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (numericIds.length === 0) {
    return { ok: true, status: 200, message: '확인할 shipmentBoxId가 없습니다.' };
  }
  const vendorId = creds.vendorId.trim();
  const res = await coupangRequest(
    creds,
    'PATCH',
    `/v2/providers/openapi/apis/api/v4/vendors/${encodeURIComponent(vendorId)}/ordersheets/acknowledgement`,
    '',
    { vendorId, shipmentBoxIds: numericIds },
  );
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `쿠팡 윙 상품준비중(INSTRUCT) 전환 ${numericIds.length}건 완료`
      : `쿠팡 윙 발주확인 오류(${res.status}): ${String(res.json.message ?? '실패')}`,
  };
}

export async function uploadCoupangInvoices(
  creds: CoupangWingAuthInput,
  invoices: Array<{
    shipmentBoxId: string;
    orderId: string;
    vendorItemId: string;
    deliveryCompanyCode: string;
    invoiceNumber: string;
  }>,
): Promise<{ ok: boolean; status: number; message: string }> {
  if (invoices.length === 0) {
    return { ok: true, status: 200, message: '전송할 송장이 없습니다.' };
  }
  const vendorId = creds.vendorId.trim();
  const res = await coupangRequest(
    creds,
    'POST',
    `/v2/providers/openapi/apis/api/v4/vendors/${encodeURIComponent(vendorId)}/orders/invoices`,
    '',
    {
      vendorId,
      orderSheetInvoiceApplyDtos: invoices.map((inv) => ({
        shipmentBoxId: Number(inv.shipmentBoxId),
        orderId: Number(inv.orderId),
        vendorItemId: Number(inv.vendorItemId),
        deliveryCompanyCode: inv.deliveryCompanyCode,
        invoiceNumber: inv.invoiceNumber,
        splitShipping: false,
        preSplitShipped: false,
        estimatedShippingDate: '',
      })),
    },
  );
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `쿠팡 윙 송장 등록 ${invoices.length}건 완료`
      : `쿠팡 윙 송장 등록 오류(${res.status}): ${String(res.json.message ?? '실패')}`,
  };
}
