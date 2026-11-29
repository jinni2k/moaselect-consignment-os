import type { SupplierItemRaw, SupplierSource } from '../types.js';
import { normalizeBuyerOriginCountry } from './complianceEngine.js';

type SupplierOptionItem = SupplierItemRaw['options'][number];

function inferCategoryFromTitle(text: string): { code: string; name: string } {
  const lower = text.toLowerCase();
  if (/(텀블러|보온|주방|냄비|프라이팬|도마|식기|반찬통|밀폐|행주|규조토|컵|물병|싱크대)/.test(lower)) {
    return { code: '01_04_02_00_00', name: '주방·생활용품' };
  }
  if (/(노트북|거치대|충전기|마우스|키보드|케이블|허브|장패드|데스크|스탠드|usb|pd|gan|모니터)/.test(lower)) {
    return { code: '03_02_01_00_00', name: '디지털·PC주변' };
  }
  if (/(수납|정리|선반|트롤리|파우치|큐브|바구니|옷걸이|리빙박스|서랍|욕실|무타공)/.test(lower)) {
    return { code: '02_01_03_00_00', name: '수납·정리' };
  }
  if (/(조명|센서등|무드등|시계|스탠드등|led|인테리어|액자|커튼)/.test(lower)) {
    return { code: '04_03_01_00_00', name: '홈데코·조명' };
  }
  if (/(캠핑|랜턴|텐트|롤테이블|피크닉|차박|침낭|아이스박스|등산|폴딩박스)/.test(lower)) {
    return { code: '05_01_04_00_00', name: '캠핑·아웃도어' };
  }
  if (/(차량|자동차|트렁크|송풍구|세차|핸들|블랙박스|청소기)/.test(lower)) {
    return { code: '06_02_01_00_00', name: '차량용품' };
  }
  if (/(반려|강아지|고양이|급수기|배변|캣타워|사료|간식|하네스|노즈워크|스크래쳐)/.test(lower)) {
    return { code: '07_01_02_00_00', name: '반려동물' };
  }
  if (/(요가|홈트|폼롤러|아령|스트레칭|마사지|운동|피트니스|푸쉬업)/.test(lower)) {
    return { code: '08_02_05_00_00', name: '건강·피트니스' };
  }
  return { code: '01_04_02_00_00', name: '주방·생활용품' };
}

function parseNumberCell(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const cleaned = raw.replace(/[^0-9.-]/g, '');
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
}

function parseFloatCell(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseCsvLine(line: string, delimiter: ',' | '\t'): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseOptionsCell(raw: string | undefined, itemCode: string, totalStock: number): SupplierOptionItem[] {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return [
      {
        optionCode: `${itemCode}-STD`,
        optionName: '기본 구성',
        priceDeltaKrw: 0,
        stockQty: totalStock,
        active: totalStock > 0,
      },
    ];
  }

  const parts = trimmed
    .split(/[|;\n]/)
    .flatMap((seg) => (seg.includes(',') && !seg.includes('원') ? seg.split(',') : [seg]))
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);

  if (parts.length === 0) {
    return [
      {
        optionCode: `${itemCode}-STD`,
        optionName: '기본 구성',
        priceDeltaKrw: 0,
        stockQty: totalStock,
        active: totalStock > 0,
      },
    ];
  }

  const perOptStock = Math.max(1, Math.floor(totalStock / parts.length));
  return parts.map((part, idx) => {
    const deltaMatch = part.match(/\(\s*([+-]?\s*[0-9,]+)\s*원?\s*\)/);
    const delta = deltaMatch?.[1]
      ? Number(deltaMatch[1].replace(/[^0-9-]/g, '')) || 0
      : 0;
    const optionName = part.replace(/\(\s*[+-]?\s*[0-9,]+\s*원?\s*\)/g, '').trim() || `옵션 ${idx + 1}`;
    return {
      optionCode: `${String(idx + 1).padStart(2, '0')}`,
      optionName: optionName.slice(0, 60),
      priceDeltaKrw: delta,
      stockQty: totalStock > 0 ? perOptStock : 0,
      active: totalStock > 0,
    };
  });
}

const SUPPLIER_DEFAULTS: Record<
  SupplierSource,
  { prefix: string; defaultShippingFeeKrw: number; label: string; baseUrl: string }
> = {
  DOMEGGOOK: {
    prefix: 'DG',
    defaultShippingFeeKrw: 2500,
    label: '도매꾹·도매매',
    baseUrl: 'https://domeme.domeggook.com/s/',
  },
  OWNERCLAN: {
    prefix: 'OC',
    defaultShippingFeeKrw: 2500,
    label: '오너클랜',
    baseUrl: 'https://ownerclan.com/V2/product/view.php?selfcode=',
  },
  ONCHANNEL: {
    prefix: 'ON',
    defaultShippingFeeKrw: 3000,
    label: '온채널',
    baseUrl: 'https://www.onch3.co.kr/dbcenter_renewal/dbcenter_view.html?num=',
  },
  DOMETOPIA: {
    prefix: 'DT',
    defaultShippingFeeKrw: 2500,
    label: '도매토피아',
    baseUrl: 'https://www.dometopia.com/goods/view?no=',
  },
  ZENTRADE: {
    prefix: 'ZT',
    defaultShippingFeeKrw: 3000,
    label: '젠트레이드',
    baseUrl: 'https://www.zentrade.co.kr/shop/goods/goods_view.php?goodsno=',
  },
};

interface ColumnMap {
  itemNo: number;
  title: number;
  supplyPrice: number;
  marketPrice: number;
  shippingFee: number;
  stockQty: number;
  origin: number;
  category: number;
  thumbnail: number;
  detailImages: number;
  options: number;
  tax: number;
  kcCert: number;
  dispatchDays: number;
  supplierName: number;
  sourceUrl: number;
  description: number;
}

function resolveColumnMap(headers: string[]): ColumnMap {
  const norm = headers.map((h) => h.replace(/[\s_-]/g, '').toLowerCase());
  const findIdx = (patterns: RegExp[]): number =>
    norm.findIndex((h) => patterns.some((re) => re.test(h)));

  return {
    itemNo: findIdx([/상품코드|상품번호|오너클랜코드|제품코드|공급코드|자체코드|goodsno|itemno|selfcode|^key$|^code$|^sku$/]),
    title: findIdx([/상품명|제품명|품명|타이틀|^title$|^name$|goodsnm/]),
    supplyPrice: findIdx([/공급가|도매가|판매원가|공급단가|매입가|도매단가|supplyprice|wholesaleprice|^price$/]),
    marketPrice: findIdx([/소비자가|시중가|권장소비자가|권장가|정가|판매가|marketprice|retailprice|consumerprice/]),
    shippingFee: findIdx([/배송비|택배비|기본배송비|선불배송비|shippingfee|deliveryfee|delivfee/]),
    stockQty: findIdx([/재고|재고수량|가용재고|수량|stock|qty|quantity/]),
    origin: findIdx([/원산지|제조국|생산국|origin|country/]),
    category: findIdx([/카테고리|분류|품목군|category/]),
    thumbnail: findIdx([/대표이미지|이미지url|대표사진|썸네일|thumbnail|mainimage|^image$|imageurl/]),
    detailImages: findIdx([/상세이미지|상세사진|detailimage|detailurl/]),
    options: findIdx([/옵션|옵션명|옵션구성|option/]),
    tax: findIdx([/과세|면세|세금계산서|tax/]),
    kcCert: findIdx([/kc|인증번호|안전인증|cert/]),
    dispatchDays: findIdx([/출고일|평균출고일|배송소요일|dispatch|leadday/]),
    supplierName: findIdx([/공급사|제조사|브랜드|판매자|supplier|maker/]),
    sourceUrl: findIdx([/상품url|원본url|링크|sourceurl|^url$/]),
    description: findIdx([/설명|상품설명|상세설명|요약|description|desc/]),
  };
}

export interface ParsedSupplierCsvResult {
  items: SupplierItemRaw[];
  skippedRows: Array<{ rowNumber: number; reason: string }>;
  detectedDelimiter: ',' | '\t';
}

export function parseSupplierCatalogCsv(
  rawCsvText: string,
  supplierSource: SupplierSource,
): ParsedSupplierCsvResult {
  const cleanedText = rawCsvText.replace(/^\uFEFF/, '').trim();
  const lines = cleanedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) {
    return {
      items: [],
      skippedRows: [{ rowNumber: 1, reason: '헤더 행과 최소 1개 이상의 상품 데이터 행이 필요합니다.' }],
      detectedDelimiter: ',',
    };
  }

  const headerLine = lines[0] ?? '';
  const tabCount = (headerLine.match(/\t/g) ?? []).length;
  const commaCount = (headerLine.match(/,/g) ?? []).length;
  const delimiter: ',' | '\t' = tabCount > commaCount ? '\t' : ',';

  const headers = parseCsvLine(headerLine, delimiter);
  const col = resolveColumnMap(headers);
  const defaults = SUPPLIER_DEFAULTS[supplierSource];

  const items: SupplierItemRaw[] = [];
  const skippedRows: Array<{ rowNumber: number; reason: string }> = [];
  const seenCodes = new Set<string>();

  for (let i = 1; i < lines.length && items.length < 100; i += 1) {
    const cells = parseCsvLine(lines[i] ?? '', delimiter);
    const get = (idx: number): string => (idx >= 0 ? (cells[idx] ?? '').trim() : '');

    const title = get(col.title);
    const supplyPriceKrw = parseNumberCell(get(col.supplyPrice), 0);

    if (!title || title.length < 2) {
      skippedRows.push({ rowNumber: i + 1, reason: '상품명이 비어 있습니다.' });
      continue;
    }
    if (supplyPriceKrw <= 0) {
      skippedRows.push({ rowNumber: i + 1, reason: `공급가(${get(col.supplyPrice) || '없음'})가 유효하지 않습니다.` });
      continue;
    }

    const rawCode = get(col.itemNo).replace(/[^A-Za-z0-9_-]/g, '');
    const supplierItemNo = rawCode
      ? supplierSource === 'DOMEGGOOK'
        ? rawCode
        : rawCode.toUpperCase().startsWith(`${defaults.prefix}-`)
          ? rawCode
          : `${defaults.prefix}-${rawCode}`
      : `${defaults.prefix}-${Date.now().toString(36).slice(-5).toUpperCase()}${String(i).padStart(2, '0')}`;

    if (seenCodes.has(supplierItemNo)) {
      skippedRows.push({ rowNumber: i + 1, reason: `중복 상품코드(${supplierItemNo}) 제외` });
      continue;
    }
    seenCodes.add(supplierItemNo);

    const shippingFeeKrw = parseNumberCell(get(col.shippingFee), defaults.defaultShippingFeeKrw);
    const parsedMarket = parseNumberCell(get(col.marketPrice), 0);
    const estimatedMarket = Math.round((supplyPriceKrw * 2.45 + shippingFeeKrw * 1.2) / 100) * 100;
    const marketReferencePriceKrw = parsedMarket > supplyPriceKrw ? parsedMarket : estimatedMarket;
    const stockQty = parseNumberCell(get(col.stockQty), 100);
    const originCountry = normalizeBuyerOriginCountry(get(col.origin) || '중국');
    const inferredCat = inferCategoryFromTitle(`${title} ${get(col.category)}`);
    const categoryName = get(col.category) || inferredCat.name;
    const thumbnailRaw = get(col.thumbnail);
    const thumbnailUrl =
      thumbnailRaw.startsWith('http://') || thumbnailRaw.startsWith('https://')
        ? thumbnailRaw.replace(/^http:\/\//i, 'https://')
        : `/api/assets/product/${encodeURIComponent(supplierItemNo)}.svg`;

    const detailImagesRaw = get(col.detailImages);
    const detailImageUrls = detailImagesRaw
      ? detailImagesRaw
          .split(/[|;\s]+/)
          .map((u) => u.trim().replace(/^http:\/\//i, 'https://'))
          .filter((u) => u.startsWith('https://'))
          .slice(0, 10)
      : [];

    const taxRaw = get(col.tax);
    const taxInvoiceAvailable = !/면세|불가|미발행|false|no|0/i.test(taxRaw);
    const kcCertRaw = get(col.kcCert);
    const kcCertNumber =
      kcCertRaw && !/^(없음|해당없음|none|n\/a|-)$/i.test(kcCertRaw) ? kcCertRaw : null;
    const kcCertRequired =
      /(전기|충전기|히터|온풍기|센서등|랜턴|청소기|가습기|선풍기|어린이|완구)/.test(title) &&
      !/(거치대|가방|백|파우치|케이스|필름)/.test(title);
    const avgDispatchDays = Math.min(7, Math.max(0.3, parseFloatCell(get(col.dispatchDays), 1.2)));
    const supplierName = get(col.supplierName) || `${defaults.label} 공급사`;
    const sourceUrlRaw = get(col.sourceUrl);
    const sourceUrl =
      sourceUrlRaw.startsWith('http://') || sourceUrlRaw.startsWith('https://')
        ? sourceUrlRaw
        : `${defaults.baseUrl}${encodeURIComponent(rawCode || supplierItemNo)}`;

    const options = parseOptionsCell(get(col.options), supplierItemNo, stockQty);
    const descRaw = get(col.description);
    const detailDescription = descRaw
      ? descRaw
      : `${title}. 제조국 ${originCountry}. 결제 확인 후 평일 기준 순차 출고됩니다.`;

    const keywords = Array.from(
      new Set(
        title
          .replace(/[^\p{L}\p{N}\s]/gu, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 2 && w.length <= 12),
      ),
    ).slice(0, 8);

    items.push({
      supplierSource,
      supplierItemNo,
      market: 'supply',
      title,
      categoryCode: inferredCat.code,
      categoryName,
      supplyPriceKrw,
      marketReferencePriceKrw,
      minOrderQty: 1,
      stockQty,
      canUseImage: true,
      taxInvoiceAvailable,
      kcCertRequired,
      kcCertNumber,
      originCountry,
      shippingType: shippingFeeKrw === 0 ? 'FREE' : 'PAID',
      supplierShippingFeeKrw: shippingFeeKrw,
      canMergeShipping: true,
      remoteAreaShippingFeeKrw: 3500,
      returnShippingFeeKrw: Math.max(3000, shippingFeeKrw),
      supplierId: `${supplierSource.toLowerCase()}_${supplierName.slice(0, 12)}`,
      supplierName,
      supplierGrade: avgDispatchDays <= 1.0 ? 'PLATINUM' : avgDispatchDays <= 1.5 ? 'GOLD' : 'SILVER',
      avgDispatchDays,
      supplierReturnRate: 0.018,
      demandScore: 84,
      thumbnailUrl,
      imageUrls: [thumbnailUrl, ...detailImageUrls.slice(0, 6)],
      detailImageUrls,
      videoUrls: [],
      imageWidthPx: 1000,
      imageHeightPx: 1000,
      hasWhiteBackground: true,
      hasImageWatermark: false,
      detailDescription,
      options,
      keywords,
      sourceUrl,
      fetchedAt: new Date().toISOString(),
    });
  }

  return { items, skippedRows, detectedDelimiter: delimiter };
}

export function buildSupplierCsvTemplate(supplierSource: SupplierSource): string {
  const prefix = SUPPLIER_DEFAULTS[supplierSource].prefix;
  return [
    '상품코드,상품명,공급가,소비자가,배송비,재고,원산지,카테고리,옵션,대표이미지URL',
    `${prefix}1001,알루미늄 접이식 360도 회전 노트북 거치대,9800,29900,2500,150,중국,디지털·PC주변,실버|다크그레이(+1000),`,
    `${prefix}1002,무타공 스테인리스 욕실 틈새 수납 선반 2단,8900,25900,3000,220,대한민국,수납·정리,화이트|블랙,`,
  ].join('\n');
}

function extractXmlTag(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const re = new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))</${tag}>`, 'i');
    const m = block.match(re);
    const val = (m?.[1] ?? m?.[2] ?? '').trim();
    if (val) return val;
  }
  return '';
}

export function parseZentradeXmlItems(xmlText: string): SupplierItemRaw[] {
  const matches = [...xmlText.matchAll(/<(?:product|item|goods)\b[^>]*>([\s\S]*?)<\/(?:product|item|goods)>/gi)];
  const items: SupplierItemRaw[] = [];
  const seen = new Set<string>();

  for (const match of matches) {
    const block = match[1] ?? '';
    const rawCode = extractXmlTag(block, ['goodsno', 'code', 'product_code', 'itemCode', 'id']).replace(
      /[^A-Za-z0-9_-]/g,
      '',
    );
    const title = extractXmlTag(block, ['goodsnm', 'name', 'product_name', 'itemName', 'title']);
    const supplyPriceKrw = parseNumberCell(
      extractXmlTag(block, ['supply_price', 'wholesalePrice', 'goods_price', 'price']),
      0,
    );
    if (!title || supplyPriceKrw <= 0) continue;

    const code = rawCode ? `ZT-${rawCode}` : `ZT-${items.length + 1}`;
    if (seen.has(code)) continue;
    seen.add(code);

    const shippingFeeKrw = parseNumberCell(
      extractXmlTag(block, ['delivery_cost', 'deliveryCost', 'deliv_fee', 'shippingFee']),
      3000,
    );
    const marketRaw = parseNumberCell(
      extractXmlTag(block, ['consumer_price', 'retail_price', 'marketPrice']),
      0,
    );
    const marketReferencePriceKrw =
      marketRaw > supplyPriceKrw
        ? marketRaw
        : Math.round((supplyPriceKrw * 2.45 + shippingFeeKrw * 1.2) / 100) * 100;
    const stockQty = parseNumberCell(
      extractXmlTag(block, ['totstock', 'stock', 'stockQty', 'qty']),
      80,
    );
    const originCountry = normalizeBuyerOriginCountry(
      extractXmlTag(block, ['origin', 'country', 'maker_country']) || '중국',
    );
    const categoryRaw = extractXmlTag(block, ['category', 'categoryName', 'catnm']);
    const inferred = inferCategoryFromTitle(`${title} ${categoryRaw}`);
    const thumbRaw = extractXmlTag(block, ['img_l', 'img', 'image', 'thumbnailUrl']);
    const thumbnailUrl = thumbRaw.startsWith('http')
      ? thumbRaw.replace(/^http:\/\//i, 'https://')
      : `/api/assets/product/${encodeURIComponent(code)}.svg`;
    const optionRaw = extractXmlTag(block, ['option', 'options', 'optnm']);

    items.push({
      supplierSource: 'ZENTRADE',
      supplierItemNo: code,
      market: 'supply',
      title,
      categoryCode: inferred.code,
      categoryName: categoryRaw || inferred.name,
      supplyPriceKrw,
      marketReferencePriceKrw,
      minOrderQty: 1,
      stockQty,
      canUseImage: true,
      taxInvoiceAvailable: true,
      kcCertRequired: false,
      kcCertNumber: null,
      originCountry,
      shippingType: shippingFeeKrw === 0 ? 'FREE' : 'PAID',
      supplierShippingFeeKrw: shippingFeeKrw,
      canMergeShipping: true,
      remoteAreaShippingFeeKrw: 3500,
      returnShippingFeeKrw: Math.max(3000, shippingFeeKrw),
      supplierId: 'zentrade_official',
      supplierName: '젠트레이드 공급사',
      supplierGrade: 'GOLD',
      avgDispatchDays: 1.2,
      supplierReturnRate: 0.018,
      demandScore: 84,
      thumbnailUrl,
      imageUrls: [thumbnailUrl],
      detailImageUrls: [],
      videoUrls: [],
      imageWidthPx: 1000,
      imageHeightPx: 1000,
      hasWhiteBackground: true,
      hasImageWatermark: false,
      detailDescription: `${title}. 제조국 ${originCountry}. 결제 확인 후 평일 기준 순차 출고됩니다.`,
      options: parseOptionsCell(optionRaw, code, stockQty),
      keywords: title
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
        .slice(0, 8),
      sourceUrl: `https://www.zentrade.co.kr/shop/goods/goods_view.php?goodsno=${encodeURIComponent(rawCode || code)}`,
      fetchedAt: new Date().toISOString(),
    });
  }

  return items;
}
