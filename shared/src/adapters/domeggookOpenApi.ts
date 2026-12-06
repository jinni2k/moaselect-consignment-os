import type {
  DomeggookAssetResult,
  DomeggookMarket,
  ImageBinaryFormat,
  SupplierItemRaw,
  SupplierProductOption,
} from '../types.js';
import { inferCategoryFromText } from './domemeLivePublicScraper.js';
import { normalizeBuyerOriginCountry } from '../engines/complianceEngine.js';
import { extractMediaFromSupplierHtml } from '../engines/productPageBuilder.js';

export const DEFAULT_DOMEGGOOK_ENDPOINT = 'https://www.domeggook.com/ssl/api/';

const B2B_CUSTOM_IMPRINT_RE =
  /(판촉물\s*인쇄|레이저\s*각인|주문제작|맞춤제작|단체인쇄|인쇄제작|기념품\s*제작)/;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function parseDomeggookTieredNumber(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  if (typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return fallback;
  }
  // Tiered format: "1+5900|1000+5800|10000+5700" or "10+3000|10+3000"
  const firstTier = trimmed.split('|')[0] ?? trimmed;
  const valuePart = firstTier.includes('+') ? firstTier.split('+')[1] ?? '' : firstTier;
  const digits = valuePart.replace(/[^\d.-]/g, '');
  const num = Number(digits);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : fallback;
}

export function parseDomeggookSelectOpt(
  selectOptRaw: unknown,
  fallbackStock: number,
  supplierItemNo: string,
): SupplierProductOption[] {
  const parsed: SupplierProductOption[] = [];
  let obj: Record<string, unknown> | null = null;

  if (typeof selectOptRaw === 'string' && selectOptRaw.trim()) {
    try {
      obj = asRecord(JSON.parse(selectOptRaw));
    } catch {
      obj = null;
    }
  } else if (selectOptRaw && typeof selectOptRaw === 'object') {
    obj = asRecord(selectOptRaw);
  }

  if (obj?.data && typeof obj.data === 'object') {
    const dataMap = asRecord(obj.data);
    for (const [optCode, rawEntry] of Object.entries(dataMap)) {
      const entry = asRecord(rawEntry);
      if (String(entry.hid ?? '0') === '1') continue;
      if (entry.sup !== undefined && String(entry.sup) === '0') continue;
      const name = String(entry.name ?? '').trim();
      if (!name) continue;
      const qty = parseDomeggookTieredNumber(entry.qty, 0);
      const priceDelta = parseDomeggookTieredNumber(entry.supPrice ?? entry.domPrice, 0);
      parsed.push({
        optionCode: optCode,
        optionName: name,
        priceDeltaKrw: priceDelta,
        stockQty: qty,
        active: qty > 0,
      });
    }
  }

  if (parsed.length > 0) {
    return parsed.slice(0, 24);
  }

  return [
    {
      optionCode: `DM-${supplierItemNo}-STD`,
      optionName: '기본 구성',
      priceDeltaKrw: 0,
      stockQty: fallbackStock,
      active: fallbackStock > 0,
    },
  ];
}

export function mapDomeggookItemViewToSupplierItem(
  payload: Record<string, unknown>,
  options: {
    supplierItemNo: string;
    market?: DomeggookMarket;
    hintKeyword?: string;
  },
): SupplierItemRaw | null {
  const root = asRecord(payload.domeggook ?? payload);
  const basis = asRecord(root.basis);
  const title = String(basis.title ?? '').trim();
  if (!title) {
    return null;
  }

  if (B2B_CUSTOM_IMPRINT_RE.test(title)) {
    return null;
  }

  const etc = asRecord(root.etc);
  if (String(etc.denyMarket ?? '').toLowerCase() === 'true') {
    return null;
  }

  const price = asRecord(root.price);
  const qty = asRecord(root.qty);
  const deli = asRecord(root.deli);
  const thumb = asRecord(root.thumb);
  const desc = asRecord(root.desc);
  const seller = asRecord(root.seller);
  const detail = asRecord(root.detail);
  const category = asRecord(root.category);
  const ret = asRecord(root.return);
  const market: DomeggookMarket = options.market ?? 'supply';

  const supplyPriceKrw =
    market === 'supply'
      ? parseDomeggookTieredNumber(price.supply, 0) || parseDomeggookTieredNumber(price.dome, 0)
      : parseDomeggookTieredNumber(price.dome, 0) || parseDomeggookTieredNumber(price.supply, 0);
  if (supplyPriceKrw <= 0) {
    return null;
  }

  const statusText = String(basis.status ?? '판매중').trim();
  const rawInventory = parseDomeggookTieredNumber(qty.inventory, 0);
  const isAvailable = statusText === '판매중' && rawInventory > 0;
  const stockQty = isAvailable ? rawInventory : 0;

  const deliMarketNode = asRecord(market === 'supply' ? deli.supply : deli.dome);
  const deliFallbackNode = asRecord(market === 'supply' ? deli.dome : deli.supply);
  const deliType = String(deliMarketNode.type ?? deliFallbackNode.type ?? '');
  const isFreeDelivery =
    deliType.includes('무료') || String(deli.pay ?? '').includes('무료');
  const parsedDeliFee = isFreeDelivery
    ? 0
    : parseDomeggookTieredNumber(
        deliMarketNode.fee ?? deliMarketNode.tbl ?? deliFallbackNode.fee ?? deliFallbackNode.tbl,
        3000,
      );

  const feeExtra = asRecord(deli.feeExtra);
  const jejuFee = parseDomeggookTieredNumber(feeExtra.jeju, 3500);
  const islandFee = parseDomeggookTieredNumber(feeExtra.islands, 5000);
  const remoteAreaShippingFeeKrw = Math.max(jejuFee, islandFee);

  const mergeObj = asRecord(deli.merge);
  const canMergeShipping =
    String(mergeObj.enable ?? deli.merge ?? 'y').toLowerCase() !== 'n';

  const avgDispatchDays = Math.min(
    7,
    Math.max(0.2, Number(deli.sendAvg ?? 1.2) || 1.2),
  );

  const license = asRecord(desc.license);
  const canUseImage = String(license.usable ?? 'true').toLowerCase() !== 'false';
  const taxText = String(basis.tax ?? '과세상품');
  const taxInvoiceAvailable = !taxText.includes('면세');

  const returnShippingFeeKrw = Math.max(
    3000,
    parseDomeggookTieredNumber(ret.deliAmt ?? ret.fee, parsedDeliFee || 3000),
  );

  // Extract KC certificate info if listed in infoDuty
  const infoDuty = asRecord(detail.infoDuty);
  const dutyItems = Array.isArray(infoDuty.item) ? infoDuty.item : [];
  let kcCertNumber: string | null = null;
  for (const item of dutyItems) {
    const rec = asRecord(item);
    const name = String(rec.name ?? '');
    const d = String(rec.desc ?? '');
    if (name.includes('KC') || name.includes('인증')) {
      const m = d.match(/([A-Z]{2}\d{5,6}-\d{4,6}[A-Z]?|R-[A-Z]-[A-Z0-9-]{4,20})/i);
      if (m?.[1]) {
        kcCertNumber = m[1];
        break;
      }
    }
  }
  const kcCertRequired =
    /(전기|충전기|히터|온풍기|센서등|랜턴|청소기|가습기|선풍기|어린이|완구)/.test(title) &&
    !/(거치대|가방|백|파우치|케이스|필름)/.test(title);

  const parentsNode = asRecord(category.parents);
  const parentList = Array.isArray(parentsNode.elem) ? parentsNode.elem : [];
  const currentCat = asRecord(category.current);
  const catText = [
    ...parentList.map((p) => String(asRecord(p).name ?? '')),
    String(currentCat.name ?? ''),
    title,
    options.hintKeyword ?? '',
  ].join(' ');
  const normalizedCat = inferCategoryFromText(catText);

  const resale = asRecord(price.resale);
  const resaleRecommended = parseDomeggookTieredNumber(
    resale.Recommand ?? resale.recommand ?? resale.recommend ?? resale.minimum,
    0,
  );
  const estimatedRetail =
    Math.round((supplyPriceKrw * 2.45 + parsedDeliFee * 1.2) / 100) * 100;
  const marketReferencePriceKrw = Math.max(resaleRecommended, estimatedRetail);

  const thumbUrl =
    String(
      thumb.original ||
        thumb.largePng ||
        thumb.large ||
        thumb.smallPng ||
        thumb.small ||
        (typeof root.thumb === 'string' ? root.thumb : ''),
    ).trim() || `/api/assets/product/${options.supplierItemNo}.svg`;

  const kwNode = asRecord(basis.keywords);
  const rawKwList = Array.isArray(kwNode.kw)
    ? kwNode.kw.map((k) => String(k).trim()).filter(Boolean)
    : typeof basis.keywords === 'string'
      ? basis.keywords
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const sellerRank = Number(seller.rank ?? 5) || 5;
  const isPower = String(seller.power ?? '').toLowerCase() === 'true';
  const isGood = String(seller.good ?? '').toLowerCase() === 'true';
  const supplierGrade: SupplierItemRaw['supplierGrade'] =
    isPower || avgDispatchDays <= 0.8
      ? 'PLATINUM'
      : isGood || sellerRank >= 5 || avgDispatchDays <= 1.5
        ? 'GOLD'
        : 'SILVER';

  const parsedOptions = parseDomeggookSelectOpt(
    root.selectOpt,
    stockQty,
    options.supplierItemNo,
  );
  const optionTotalStock = parsedOptions.reduce((sum, o) => sum + o.stockQty, 0);
  const effectiveStock = isAvailable ? Math.max(stockQty, optionTotalStock) : 0;

  const minOrderQty =
    market === 'supply'
      ? Math.max(1, parseDomeggookTieredNumber(qty.supplyUnit, 1))
      : Math.max(1, parseDomeggookTieredNumber(qty.domeMoq, 1));

  const originCountry = normalizeBuyerOriginCountry(String(detail.country ?? '대한민국'));
  const optionHint =
    parsedOptions.length > 1
      ? ` 총 ${parsedOptions.length}가지 옵션 중 선택 가능합니다.`
      : '';

  const descContents = asRecord(desc.contents);
  const descHtml = String(descContents.item ?? '');
  const extractedMedia = extractMediaFromSupplierHtml(descHtml, {
    canUseImage,
    extraVideoCandidates: [
      typeof root.movie === 'string' ? root.movie : undefined,
      typeof asRecord(root.movie).url === 'string' ? String(asRecord(root.movie).url) : undefined,
      typeof root.video === 'string' ? root.video : undefined,
      typeof asRecord(basis.movie).url === 'string' ? String(asRecord(basis.movie).url) : undefined,
      typeof descContents.video === 'string' ? String(descContents.video) : undefined,
    ],
    maxDetailImages: 10,
  });

  const rawSpecEntries: Array<{ label: string; value: string }> = [];
  for (const dutyItem of dutyItems) {
    const rec = asRecord(dutyItem);
    const label = String(rec.name ?? '').trim();
    const val = String(rec.desc ?? '').trim();
    if (
      label &&
      val &&
      !/상세정보|별도표기|참조/.test(val) &&
      !/제조사|공급사|전화번호|약관|청약철회|분쟁/.test(label)
    ) {
      rawSpecEntries.push({ label, value: val });
    }
  }
  const sizeStr = String(detail.size ?? '').trim();
  const weightStr = String(detail.weight ?? '').trim();
  if (sizeStr && sizeStr !== '0' && sizeStr !== '0.0') {
    rawSpecEntries.push({ label: '제품 크기', value: sizeStr });
  }
  if (weightStr && weightStr !== '0' && weightStr !== '0.0') {
    rawSpecEntries.push({ label: '제품 무게', value: weightStr });
  }

  return {
    supplierSource: 'DOMEGGOOK',
    supplierItemNo: options.supplierItemNo,
    market,
    title,
    categoryCode: String(currentCat.code ?? normalizedCat.code),
    categoryName: normalizedCat.name,
    supplyPriceKrw,
    marketReferencePriceKrw,
    minOrderQty,
    stockQty: effectiveStock,
    canUseImage,
    taxInvoiceAvailable,
    kcCertRequired,
    kcCertNumber,
    originCountry,
    shippingType: parsedDeliFee === 0 ? 'FREE' : 'PAID',
    supplierShippingFeeKrw: parsedDeliFee,
    canMergeShipping,
    remoteAreaShippingFeeKrw,
    returnShippingFeeKrw,
    supplierId: String(seller.id ?? 'dome_seller'),
    supplierName: String(seller.nick ?? '협력 제조사'),
    supplierGrade,
    avgDispatchDays,
    supplierReturnRate: 0.018,
    demandScore: Math.min(96, Math.max(74, 72 + Math.min(18, sellerRank * 3) + (isPower ? 6 : 0))),
    thumbnailUrl: thumbUrl,
    imageUrls: [thumbUrl, ...extractedMedia.detailImageUrls.slice(0, 6)],
    detailImageUrls: extractedMedia.detailImageUrls,
    videoUrls: extractedMedia.videoUrls,
    rawSpecEntries,
    imageWidthPx: 1000,
    imageHeightPx: 1000,
    hasWhiteBackground: true,
    hasImageWatermark: false,
    detailDescription: `${title}.${optionHint} 제조국 ${originCountry}. 결제 확인 후 평일 기준 순차 출고됩니다.`,
    options: parsedOptions,
    keywords: rawKwList.slice(0, 10),
    sourceUrl:
      market === 'supply'
        ? `https://domeme.domeggook.com/s/${options.supplierItemNo}`
        : `https://www.domeggook.com/${options.supplierItemNo}`,
    fetchedAt: new Date().toISOString(),
  };
}

export async function checkDomeggookOpenApiHealth(params: {
  apiKey: string;
  endpoint?: string;
  market?: DomeggookMarket;
  sampleItemNo?: string;
}): Promise<{ ok: boolean; totalItems?: number; message: string }> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    return { ok: false, message: '도매꾹 Open API 키(aid)가 설정되지 않았습니다.' };
  }
  const endpoint = params.endpoint || DEFAULT_DOMEGGOOK_ENDPOINT;
  const sampleItemNo = (params.sampleItemNo || '18277016').replace(/\D/g, '') || '18277016';

  // Primary lightweight probe: getItemView (~200ms) strictly authenticates aid (401 on invalid key)
  // and stays immune to Domeggook's midnight full-text search index rebuild timeouts.
  try {
    const viewUrl = new URL(endpoint);
    viewUrl.searchParams.set('ver', '4.6');
    viewUrl.searchParams.set('mode', 'getItemView');
    viewUrl.searchParams.set('aid', apiKey);
    viewUrl.searchParams.set('no', sampleItemNo);
    viewUrl.searchParams.set('om', 'json');

    const viewRes = await fetch(viewUrl.toString(), { signal: AbortSignal.timeout(6000) });
    if (viewRes.ok) {
      const viewData = asRecord(await viewRes.json());
      if (viewData.errors) {
        const err = asRecord(viewData.errors);
        const code = String(err.code ?? '');
        const dcode = String(err.dcode ?? '').toUpperCase();
        if (code === '401' || code === '403' || dcode === 'UNAUTHORIZED' || dcode === 'FORBIDDEN') {
          return {
            ok: false,
            message: `도매꾹 API 인증 오류(${code || dcode}): ${String(err.dmessage ?? err.message ?? JSON.stringify(err))}`,
          };
        }
        // Non-auth error (e.g., sample item retired) falls through to getItemList fallback below
      } else {
        const basis = asRecord(asRecord(viewData.domeggook).basis);
        const itemTitle = String(basis.title ?? '').trim();
        if (itemTitle || basis.no) {
          return {
            ok: true,
            message: `도매꾹·도매매 LIVE Open API 정상 연결 (단건 조회 응답 정상)`,
          };
        }
      }
    }
  } catch {
    // Fall through to getItemList fallback below
  }

  try {
    const url = new URL(endpoint);
    url.searchParams.set('ver', '4.1');
    url.searchParams.set('mode', 'getItemList');
    url.searchParams.set('aid', apiKey);
    url.searchParams.set('market', params.market ?? 'supply');
    url.searchParams.set('kw', '거치대');
    url.searchParams.set('sz', '1');
    url.searchParams.set('pg', '1');
    url.searchParams.set('om', 'json');

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(7000) });
    if (!res.ok) {
      return { ok: false, message: `도매꾹 Open API HTTP 오류(${res.status})` };
    }
    const data = asRecord(await res.json());
    if (data.errors) {
      const err = asRecord(data.errors);
      return {
        ok: false,
        message: `도매꾹 API 오류(${String(err.code ?? '')}): ${String(err.dmessage ?? err.message ?? JSON.stringify(err))}`,
      };
    }
    const header = asRecord(asRecord(data.domeggook).header);
    const totalItems = Number(header.numberOfItems ?? 0) || 0;
    return {
      ok: true,
      totalItems,
      message: `도매꾹·도매매 LIVE Open API 정상 연결 (검색 응답 ${totalItems.toLocaleString()}건)`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `도매꾹 LIVE Open API 접속 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function buildDomeggookSetLoginParams(params: {
  apiKey: string;
  userId: string;
  userPw: string;
  ip?: string;
}): URLSearchParams {
  return new URLSearchParams({
    ver: '4.1',
    mode: 'setLogin',
    aid: params.apiKey.trim(),
    id: params.userId.trim(),
    pw: params.userPw.trim(),
    om: 'json',
    loginKeep: 'on',
    ip: (params.ip || '35.212.218.148').trim(),
    device: 'Third Party',
  });
}

export function parseDomeggookMyAssetResponse(
  payload: Record<string, unknown>,
  checkedAt = new Date().toISOString(),
  operationLabel = 'getMyAsset',
): DomeggookAssetResult {
  if (payload.errors && typeof payload.errors === 'object') {
    const err = asRecord(payload.errors);
    const code = String(err.code ?? '');
    const dcode = String(err.dcode ?? '');
    const msg = String(err.dmessage ?? err.message ?? 'API 오류');
    const isForbidden = code === '403' || dcode.toUpperCase() === 'FORBIDDEN';
    return {
      ok: false,
      source: isForbidden ? 'PENDING_APPROVAL' : 'ERROR',
      pendingPrivateApiApproval: isForbidden,
      emoneyTotalKrw: 0,
      emoneyCashKrw: 0,
      emoneyCardKrw: 0,
      pointKrw: 0,
      checkedAt,
      message: isForbidden
        ? '도매꾹 Private API 권한 승인 대기 중 (403 FORBIDDEN). 승인 완료 즉시 getMyAsset 실잔액이 자동 동기화됩니다.'
        : `도매꾹 ${operationLabel} 오류(${code || dcode}): ${msg}`,
    };
  }

  const root = asRecord(payload.domeggook ?? payload);
  const data = asRecord(root.data ?? root);
  const currEmoney = asRecord(data.currEmoney ?? data.emoney);
  const cash = parseDomeggookTieredNumber(currEmoney.cash, 0);
  const card = parseDomeggookTieredNumber(currEmoney.card, 0);
  const totalRaw = parseDomeggookTieredNumber(currEmoney.total, cash + card);
  const total = Math.max(totalRaw, cash + card);
  const point = parseDomeggookTieredNumber(data.currPoint ?? data.point, 0);

  return {
    ok: true,
    source: 'LIVE_PRIVATE_API',
    emoneyTotalKrw: total,
    emoneyCashKrw: cash,
    emoneyCardKrw: card,
    pointKrw: point,
    checkedAt,
    message: `도매꾹 실잔액 조회 완료 (현금성 ${cash.toLocaleString()}원 / 카드성 ${card.toLocaleString()}원 / 합계 ${total.toLocaleString()}원, 포인트 ${point.toLocaleString()}P)`,
  };
}

export async function fetchDomeggookMyAsset(params: {
  apiKey: string;
  userId: string;
  userPw: string;
  endpoint?: string;
  sessionId?: string | null;
}): Promise<DomeggookAssetResult> {
  const checkedAt = new Date().toISOString();
  const endpoint = params.endpoint || DEFAULT_DOMEGGOOK_ENDPOINT;
  const apiKey = params.apiKey.trim();
  const userId = params.userId.trim();
  const userPw = params.userPw.trim();

  if (!apiKey || !userId || !userPw) {
    return {
      ok: false,
      source: 'ERROR',
      emoneyTotalKrw: 0,
      emoneyCashKrw: 0,
      emoneyCardKrw: 0,
      pointKrw: 0,
      checkedAt,
      message: '실잔액 조회를 위해 도매꾹 Open API 키, 회원 ID, 비밀번호를 모두 설정하세요.',
    };
  }

  try {
    let sId = params.sessionId?.trim() || '';
    if (!sId) {
      const loginBody = buildDomeggookSetLoginParams({
        apiKey,
        userId,
        userPw,
      });
      const loginRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: loginBody,
        signal: AbortSignal.timeout(8000),
      });
      const loginJson = asRecord(await loginRes.json());
      if (loginJson.errors) {
        return parseDomeggookMyAssetResponse(loginJson, checkedAt, 'setLogin');
      }
      const root = asRecord(loginJson.domeggook ?? loginJson);
      sId = String(root.sId ?? '').trim();
      if (!sId) {
        return {
          ok: false,
          source: 'ERROR',
          emoneyTotalKrw: 0,
          emoneyCashKrw: 0,
          emoneyCardKrw: 0,
          pointKrw: 0,
          checkedAt,
          message: '도매꾹 setLogin 응답에서 세션 ID(sId)를 확보하지 못했습니다.',
        };
      }
    }

    const assetBody = new URLSearchParams({
      ver: '1.0',
      mode: 'getMyAsset',
      aid: apiKey,
      id: userId,
      sId,
      om: 'json',
    });
    const assetRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: assetBody,
      signal: AbortSignal.timeout(8000),
    });
    const assetJson = asRecord(await assetRes.json());
    const parsed = parseDomeggookMyAssetResponse(assetJson, checkedAt);
    return { ...parsed, sessionId: sId };
  } catch (err) {
    return {
      ok: false,
      source: 'ERROR',
      emoneyTotalKrw: 0,
      emoneyCashKrw: 0,
      emoneyCardKrw: 0,
      pointKrw: 0,
      checkedAt,
      message: `도매꾹 getMyAsset 접속 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function fetchLiveDomeggookApiItem(params: {
  apiKey: string;
  endpoint?: string;
  market?: DomeggookMarket;
  supplierItemNo: string;
  hintKeyword?: string;
}): Promise<SupplierItemRaw | null> {
  const apiKey = params.apiKey.trim();
  const cleanNo = params.supplierItemNo.replace(/\D/g, '');
  if (!apiKey || cleanNo.length < 5) {
    return null;
  }
  try {
    const url = new URL(params.endpoint || DEFAULT_DOMEGGOOK_ENDPOINT);
    url.searchParams.set('ver', '4.6');
    url.searchParams.set('mode', 'getItemView');
    url.searchParams.set('aid', apiKey);
    url.searchParams.set('no', cleanNo);
    url.searchParams.set('om', 'json');

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      return null;
    }
    const data = asRecord(await res.json());
    if (data.errors) {
      return null;
    }
    return mapDomeggookItemViewToSupplierItem(data, {
      supplierItemNo: cleanNo,
      market: params.market ?? 'supply',
      hintKeyword: params.hintKeyword,
    });
  } catch {
    return null;
  }
}

export async function detectImageBinaryFormat(url: string): Promise<ImageBinaryFormat> {
  const trimmed = url.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return 'UNKNOWN';
  }
  try {
    const res = await fetch(trimmed, {
      headers: {
        Range: 'bytes=0-15',
        Referer: 'https://www.domeggook.com/',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return 'UNKNOWN';
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) return 'JPEG';
    if (
      buf.length >= 4 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return 'PNG';
    }
    if (buf.length >= 3 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
      return 'GIF';
    }
    if (
      buf.length >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return 'WEBP';
    }
    return 'UNKNOWN';
  } catch {
    return 'UNKNOWN';
  }
}

export async function searchLiveDomeggookApiItems(params: {
  apiKey: string;
  endpoint?: string;
  market?: DomeggookMarket;
  keyword?: string;
  categoryCode?: string;
  itemNo?: string;
  sort?: 'rd' | 'ha' | 'aa' | 'da';
  limit?: number;
}): Promise<SupplierItemRaw[]> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    return [];
  }
  const endpoint = params.endpoint || DEFAULT_DOMEGGOOK_ENDPOINT;
  const market: DomeggookMarket = params.market ?? 'supply';
  const limit = Math.min(30, Math.max(1, params.limit ?? 12));

  if (params.itemNo?.trim()) {
    const single = await fetchLiveDomeggookApiItem({
      apiKey,
      endpoint,
      market,
      supplierItemNo: params.itemNo,
      hintKeyword: params.keyword,
    });
    return single ? [single] : [];
  }

  const url = new URL(endpoint);
  url.searchParams.set('ver', '4.1');
  url.searchParams.set('mode', 'getItemList');
  url.searchParams.set('aid', apiKey);
  url.searchParams.set('market', market);
  url.searchParams.set('om', 'json');
  url.searchParams.set('sz', String(Math.min(50, Math.max(limit * 2, 10))));
  url.searchParams.set('pg', '1');
  url.searchParams.set('so', params.sort ?? 'rd');
  url.searchParams.set('fO', 'false');

  if (params.keyword?.trim()) {
    url.searchParams.set('kw', params.keyword.trim());
  } else if (params.categoryCode?.trim()) {
    url.searchParams.set('ca', params.categoryCode.trim());
  } else {
    url.searchParams.set('kw', '생활용품');
  }

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    return [];
  }
  const data = asRecord(await res.json());
  if (data.errors) {
    return [];
  }
  const dg = asRecord(data.domeggook);
  const listNode = asRecord(dg.list ?? dg.items);
  const rawList = Array.isArray(listNode.item)
    ? listNode.item
    : listNode.item
      ? [listNode.item]
      : [];

  const candidateNos: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    const rec = asRecord(raw);
    if (String(rec.adultOnly ?? '').toLowerCase() === 'true') continue;
    const deliRec = asRecord(rec.deli);
    if (String(deliRec.fromOversea ?? '').toLowerCase() === 'true') continue;
    const no = String(rec.no ?? '').replace(/\D/g, '');
    if (no && !seen.has(no)) {
      seen.add(no);
      candidateNos.push(no);
    }
  }

  const results: SupplierItemRaw[] = [];
  for (let i = 0; i < candidateNos.length && results.length < limit; i += 4) {
    const chunk = candidateNos.slice(i, i + 4);
    const fetched = await Promise.all(
      chunk.map((no) =>
        fetchLiveDomeggookApiItem({
          apiKey,
          endpoint,
          market,
          supplierItemNo: no,
          hintKeyword: params.keyword,
        }),
      ),
    );
    for (const item of fetched) {
      if (item && results.length < limit) {
        results.push(item);
      }
    }
  }
  return results;
}

export interface DomeggookCrossRankedCandidate {
  item: SupplierItemRaw;
  popularityRankHa: number | null;
  rankingPosRd: number | null;
  crossRankHit: boolean;
}

async function fetchSortedItemNos(params: {
  apiKey: string;
  endpoint: string;
  market: DomeggookMarket;
  keyword: string;
  sort: 'ha' | 'rd';
  size: number;
}): Promise<string[]> {
  const url = new URL(params.endpoint);
  url.searchParams.set('ver', '4.1');
  url.searchParams.set('mode', 'getItemList');
  url.searchParams.set('aid', params.apiKey);
  url.searchParams.set('market', params.market);
  url.searchParams.set('om', 'json');
  url.searchParams.set('sz', String(params.size));
  url.searchParams.set('pg', '1');
  url.searchParams.set('so', params.sort);
  url.searchParams.set('fO', 'false');
  url.searchParams.set('kw', params.keyword);

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(9000) });
  if (!res.ok) return [];
  const data = asRecord(await res.json());
  if (data.errors) return [];
  const dg = asRecord(data.domeggook);
  const listNode = asRecord(dg.list ?? dg.items);
  const rawList = Array.isArray(listNode.item)
    ? listNode.item
    : listNode.item
      ? [listNode.item]
      : [];

  const nos: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    const rec = asRecord(raw);
    if (String(rec.adultOnly ?? '').toLowerCase() === 'true') continue;
    const deliRec = asRecord(rec.deli);
    if (String(deliRec.fromOversea ?? '').toLowerCase() === 'true') continue;
    const no = String(rec.no ?? '').replace(/\D/g, '');
    if (no && !seen.has(no)) {
      seen.add(no);
      nos.push(no);
    }
  }
  return nos;
}

export async function searchDomeggookCrossRankPopularItems(params: {
  apiKey: string;
  endpoint?: string;
  market?: DomeggookMarket;
  keyword: string;
  limit?: number;
}): Promise<DomeggookCrossRankedCandidate[]> {
  const apiKey = params.apiKey.trim();
  if (!apiKey || !params.keyword.trim()) return [];
  const endpoint = params.endpoint || DEFAULT_DOMEGGOOK_ENDPOINT;
  const market: DomeggookMarket = params.market ?? 'supply';
  const limit = Math.min(20, Math.max(1, params.limit ?? 10));
  const fetchSize = Math.min(40, Math.max(limit * 2, 16));

  const [haList, rdList] = await Promise.all([
    fetchSortedItemNos({ apiKey, endpoint, market, keyword: params.keyword.trim(), sort: 'ha', size: fetchSize }).catch(() => []),
    fetchSortedItemNos({ apiKey, endpoint, market, keyword: params.keyword.trim(), sort: 'rd', size: fetchSize }).catch(() => []),
  ]);

  const haRank = new Map<string, number>();
  haList.forEach((no, idx) => haRank.set(no, idx + 1));
  const rdRank = new Map<string, number>();
  rdList.forEach((no, idx) => rdRank.set(no, idx + 1));

  // Prioritize cross-rank hits (in BOTH 인기순 ha AND 랭킹순 rd), then top 인기순 ha, then rd
  const allNos = Array.from(new Set([...haList, ...rdList]));
  allNos.sort((a, b) => {
    const aBoth = haRank.has(a) && rdRank.has(a) ? 0 : 1;
    const bBoth = haRank.has(b) && rdRank.has(b) ? 0 : 1;
    if (aBoth !== bBoth) return aBoth - bBoth;
    const aScore = (haRank.get(a) ?? 99) * 1.0 + (rdRank.get(a) ?? 99) * 1.1;
    const bScore = (haRank.get(b) ?? 99) * 1.0 + (rdRank.get(b) ?? 99) * 1.1;
    return aScore - bScore;
  });

  const targetNos = allNos.slice(0, Math.min(allNos.length, limit * 2));
  const out: DomeggookCrossRankedCandidate[] = [];

  for (let i = 0; i < targetNos.length && out.length < limit; i += 4) {
    const chunk = targetNos.slice(i, i + 4);
    const items = await Promise.all(
      chunk.map((no) =>
        fetchLiveDomeggookApiItem({
          apiKey,
          endpoint,
          market,
          supplierItemNo: no,
          hintKeyword: params.keyword,
        }),
      ),
    );
    for (const item of items) {
      if (!item || out.length >= limit) continue;
      const pHa = haRank.get(item.supplierItemNo) ?? null;
      const pRd = rdRank.get(item.supplierItemNo) ?? null;
      out.push({
        item,
        popularityRankHa: pHa,
        rankingPosRd: pRd,
        crossRankHit: pHa !== null && pRd !== null,
      });
    }
  }
  return out;
}
