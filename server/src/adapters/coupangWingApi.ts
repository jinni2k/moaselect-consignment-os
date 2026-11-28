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
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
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
    signal: AbortSignal.timeout(12000),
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
      return {
        code: String(item.outboundShippingPlaceCode ?? ''),
        name: String(item.shippingPlaceName ?? '출고지'),
        usable: item.usable !== false,
        address: String(addrs[0]?.returnAddress ?? ''),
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
      return {
        code: String(item.returnCenterCode ?? ''),
        name: String(item.shippingPlaceName ?? '반품지'),
        usable: item.usable !== false,
        address: String(addrs[0]?.returnAddress ?? ''),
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
