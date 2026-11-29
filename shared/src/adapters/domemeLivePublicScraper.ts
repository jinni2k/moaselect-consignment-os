import type { SupplierItemRaw } from '../types.js';
import { normalizeBuyerOriginCountry } from '../engines/complianceEngine.js';
import { extractMediaFromSupplierHtml } from '../engines/productPageBuilder.js';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchDecodedHtml(url: string, timeoutMs = 9000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    const buf = await res.arrayBuffer();
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (ct.includes('euc-kr') || ct.includes('ks_c_5601')) {
      return new TextDecoder('euc-kr').decode(buf);
    }
    const utf8 = new TextDecoder('utf-8').decode(buf);
    if (utf8.includes('charset=euc-kr') || utf8.includes('charset="euc-kr"')) {
      return new TextDecoder('euc-kr').decode(buf);
    }
    return utf8;
  } finally {
    clearTimeout(timer);
  }
}

export function inferCategoryFromText(text: string): { code: string; name: string } {
  const t = text.toLowerCase();
  if (/(텀블러|보온|주방|냄비|프라이팬|도마|식기|반찬통|밀폐|행주|규조토|컵|물병)/.test(t)) {
    return { code: '01_04_02_00_00', name: '주방·생활용품' };
  }
  if (/(노트북|거치대|충전기|마우스|키보드|케이블|허브|장패드|데스크|스탠드|usb|pd|gan)/.test(t)) {
    return { code: '03_02_01_00_00', name: '디지털·PC주변' };
  }
  if (/(수납|정리|선반|트롤리|파우치|큐브|바구니|옷걸이|리빙박스|서랍)/.test(t)) {
    return { code: '02_01_03_00_00', name: '수납·정리' };
  }
  if (/(조명|센서등|무드등|시계|스탠드등|led|인테리어|액자|커튼)/.test(t)) {
    return { code: '04_03_01_00_00', name: '홈데코·조명' };
  }
  if (/(캠핑|랜턴|텐트|롤테이블|피크닉|차박|침낭|아이스박스|등산)/.test(t)) {
    return { code: '05_01_04_00_00', name: '캠핑·아웃도어' };
  }
  if (/(차량|자동차|트렁크|송풍구|세차|핸들|블랙박스|청소기)/.test(t)) {
    return { code: '06_02_01_00_00', name: '차량용품' };
  }
  if (/(반려|강아지|고양이|급수기|배변|캣타워|사료|간식|하네스)/.test(t)) {
    return { code: '07_01_02_00_00', name: '반려동물' };
  }
  if (/(요가|홈트|폼롤러|아령|스트레칭|마사지|운동|피트니스)/.test(t)) {
    return { code: '08_02_05_00_00', name: '건강·피트니스' };
  }
  return { code: '01_04_02_00_00', name: '주방·생활용품' };
}

export function extractDomemeCardItemNos(listHtml: string, limit: number): string[] {
  // Real-world bug fix: Extract ONLY from actual search result product cards (sub_cont_bane1),
  // ignoring left/top promo banners like #leftBan2 that also contain itemInfo(...)!
  const cardBlocks = listHtml.split(/<div\s+class="sub_cont_bane1\b/i).slice(1);
  const nos: string[] = [];
  const seen = new Set<string>();

  for (const block of cardBlocks) {
    const head = block.slice(0, 1400);
    const match =
      head.match(/name="item\[\]"[^>]*value="(\d{6,9})"/i) ??
      head.match(/onClick="itemInfo\((\d{6,9})\);"/i) ??
      head.match(/domeggookGo\((\d{6,9})\)/i);
    const itemNo = match?.[1];
    if (itemNo && !seen.has(itemNo)) {
      seen.add(itemNo);
      nos.push(itemNo);
      if (nos.length >= limit) break;
    }
  }
  return nos;
}

export async function fetchLiveDomemeItem(
  supplierItemNo: string,
  hintKeyword = '',
): Promise<SupplierItemRaw | null> {
  const cleanNo = supplierItemNo.replace(/\D/g, '');
  if (cleanNo.length < 6) return null;

  try {
    const [domeHtml, supplyHtml] = await Promise.all([
      fetchDecodedHtml(`https://www.domeggook.com/${cleanNo}`),
      fetchDecodedHtml(`https://domeme.domeggook.com/s/${cleanNo}`),
    ]);

    const domeBody = domeHtml
      .slice(Math.max(0, domeHtml.indexOf('<body')))
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '');
    const supBody = supplyHtml
      .slice(Math.max(0, supplyHtml.indexOf('<body')))
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '');

    const infoBodyStart = supBody.indexOf('id="lInfoBody"');
    const supInfoSection =
      infoBodyStart >= 0 ? supBody.slice(Math.max(0, infoBodyStart - 400), infoBodyStart + 14000) : supBody;

    const rawTitle = decodeHtmlEntities(
      domeBody.match(/id=["']lInfoItemTitle["'][^>]*>([\s\S]*?)<\//i)?.[1] ??
        supBody.match(/id=["']lInfoItemTitle["'][^>]*>([\s\S]*?)<\//i)?.[1] ??
        '',
    );
    if (!rawTitle) {
      return null;
    }

    // Filter out B2B custom-imprint / made-to-order promotional items unsuitable for 1-piece retail consignment
    if (/(판촉물\s*인쇄|레이저\s*각인|주문제작|맞춤제작|단체인쇄|인쇄제작)/.test(rawTitle)) {
      return null;
    }

    // Parse supply price from Domeggook public lItemPrice block
    const priceDiv =
      domeBody.match(/class=["'][^"']*lItemPrice[^"']*["'][^>]*>([\s\S]{0,180})<\/div>/i)?.[1] ?? '';
    const supplyPriceKrw = Number(
      (priceDiv.replace(/<[^>]+>/g, '').match(/([0-9,]{3,9})/)?.[1] ?? '0').replace(/,/g, ''),
    );
    if (supplyPriceKrw <= 0) {
      return null;
    }

    // Parse real-time inventory quantity from visible #lInfoBody DOM only (avoids CSS .lSoldOut false positives!)
    const qtyBlock = supInfoSection.match(/class=["']lInfoQty["'][\s\S]{0,240}/i)?.[0] ?? '';
    const parsedStock = Number(
      (qtyBlock.match(/([0-9,]+)\s*개/)?.[1] ?? '0').replace(/,/g, ''),
    );
    const isSoldOut =
      parsedStock <= 0 ||
      /판매\s*종료된\s*상품|현재\s*품절된\s*상품/.test(supInfoSection);
    const stockQty = isSoldOut ? 0 : parsedStock;

    // Domeme (supply) products are 1-piece consignment by design unless detail explicitly restricts MOQ
    const supMoqMatch = supInfoSection.match(/최소구매수량[^\d]{0,20}(\d+)\s*개/);
    const minOrderQty = supMoqMatch ? Math.max(1, Number(supMoqMatch[1])) : 1;

    // Parse dispatch speed, shipping fee, Jeju/remote island surcharges, merge shipping
    const avgDispatchDays = Math.min(
      7,
      Math.max(0.2, Number(supInfoSection.match(/평균출고일[^\d]*([\d.]+)/)?.[1] ?? '1.2')),
    );
    const isFreeShip = /무료배송/.test(
      supInfoSection.match(/class=["']lInfoDeli["'][\s\S]{0,400}/i)?.[0] ?? '',
    );
    const parsedShipFee = Number(
      (supInfoSection.match(/택배\s*([0-9,]+)\s*원/)?.[1] ?? '3000').replace(/,/g, ''),
    );
    const supplierShippingFeeKrw = isFreeShip ? 0 : parsedShipFee;
    const jejuFee = Number(
      (supInfoSection.match(/제주지역\s*\+[^\d]*([0-9,]+)/)?.[1] ?? '3000').replace(/,/g, ''),
    );
    const islandFee = Number(
      (supInfoSection.match(/도서산간\s*\+[^\d]*([0-9,]+)/)?.[1] ?? '5000').replace(/,/g, ''),
    );
    const remoteAreaShippingFeeKrw = Math.max(jejuFee, islandFee);
    const canMergeShipping = /묶음배송[\s\S]{0,80}가능/.test(supInfoSection);

    // Image rights & tax invoice & KC cert (scoped strictly to #lInfoBody so footer notices never false-trigger!)
    const canUseImage = !/이미지\s*사용\s*불가|상세이미지\s*사용불가/.test(supInfoSection);
    const taxInvoiceAvailable = !/세금계산서\s*미발행|영수증\s*발행불가/.test(supInfoSection);

    const kcCertNumber =
      domeBody.match(
        /(?:KC|인증번호|안전인증)[^A-Z0-9]{0,30}([A-Z]{2}\d{5,6}-\d{4,6}[A-Z]?|R-[A-Z]-[A-Z0-9-]{4,20})/i,
      )?.[1] ?? null;
    const kcCertRequired =
      /(전기|충전기|히터|온풍기|센서등|랜턴|청소기|가습기|선풍기|어린이|완구)/.test(rawTitle) &&
      !/(거치대|가방|백|파우치|케이스|필름)/.test(rawTitle);

    // Seller name extraction (captures inner HTML AFTER id="lInfoSellerId"> tag!)
    const sellerInner =
      supBody.match(/id=["']lInfoSellerId["'][^>]*>([\s\S]{0,400})<\/div>/i)?.[1] ??
      supBody.match(/id=["']lBtnShowSellerInfo["'][^>]*>([\s\S]{0,200})<\/button>/i)?.[1] ??
      '';
    const sellerText = decodeHtmlEntities(
      sellerInner
        .replace(/<[^>]+>/g, ' ')
        .replace(/판매자정보|더보기|우수판매자|단골등록|파워판매자/g, ''),
    );
    const sellerName = sellerText.split(' ').filter(Boolean)[0]?.slice(0, 28) || '협력 제조사';

    // Origin country
    const originRaw = decodeHtmlEntities(
      (supBody.match(/원산지<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i)?.[1] ?? '대한민국').replace(
        /<[^>]+>/g,
        ' ',
      ),
    );
    const originCountry = originRaw.slice(0, 40) || '대한민국';

    // Real CDN Thumbnail
    const ogImg =
      domeHtml.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1] ??
      supBody.match(/https:\/\/cdn\d*\.domeggook\.com\/upload\/item\/[^"'\s)]+/i)?.[0] ??
      `/api/assets/product/${cleanNo}.svg`;

    // Market reference / MAP price estimation (respecting real Domeme MAP if published)
    const mapPrice = Number(
      (supBody.match(/(?:최저가|준수가|권장소비자가)[^\d]{0,30}([0-9,]{4,9})\s*원/)?.[1] ?? '0').replace(
        /,/g,
        '',
      ),
    );
    const category = inferCategoryFromText(`${rawTitle} ${hintKeyword}`);
    // Realistic retail benchmark: ~2.35x wholesale for typical Korean lifestyle/tech items, or MAP if higher
    const estimatedRetail = Math.round((supplyPriceKrw * 2.45 + supplierShippingFeeKrw * 1.2) / 100) * 100;
    const marketReferencePriceKrw = Math.max(mapPrice, estimatedRetail);

    // Ranking score -> demand score (0~100)
    const rankNum = Number(
      (supBody.match(/id=["']lInfoItemRank["'][\s\S]{0,200}?([0-9,]{2,6})/i)?.[1] ?? '2200').replace(
        /,/g,
        '',
      ),
    );
    const demandScore = Math.min(98, Math.max(68, Math.round(62 + Math.log10(Math.max(10, rankNum)) * 9)));

    const keywords = Array.from(
      new Set(
        [
          ...hintKeyword.split(/\s+/),
          ...rawTitle
            .replace(/[^\p{L}\p{N}\s]/gu, ' ')
            .split(/\s+/)
            .filter((w) => w.length >= 2 && w.length <= 12),
        ].filter(Boolean),
      ),
    ).slice(0, 8);

      const extractedMedia = extractMediaFromSupplierHtml(supBody, {
      canUseImage,
      maxDetailImages: 10,
    });

    return {
      supplierSource: 'DOMEGGOOK',
      supplierItemNo: cleanNo,
      market: 'supply',
      title: rawTitle,
      categoryCode: category.code,
      categoryName: category.name,
      supplyPriceKrw,
      marketReferencePriceKrw,
      minOrderQty,
      stockQty,
      canUseImage,
      taxInvoiceAvailable,
      kcCertRequired,
      kcCertNumber,
      originCountry: normalizeBuyerOriginCountry(originCountry),
      shippingType: supplierShippingFeeKrw === 0 ? 'FREE' : 'PAID',
      supplierShippingFeeKrw,
      canMergeShipping,
      remoteAreaShippingFeeKrw,
      returnShippingFeeKrw: Math.max(3000, supplierShippingFeeKrw),
      supplierId: `domeme_${sellerName.slice(0, 12)}`,
      supplierName: sellerName,
      supplierGrade: avgDispatchDays <= 1.0 ? 'PLATINUM' : avgDispatchDays <= 1.6 ? 'GOLD' : 'SILVER',
      avgDispatchDays,
      supplierReturnRate: 0.018,
      demandScore,
      thumbnailUrl: ogImg,
      imageUrls: [ogImg, ...extractedMedia.detailImageUrls.slice(0, 6)],
      detailImageUrls: extractedMedia.detailImageUrls,
      videoUrls: extractedMedia.videoUrls,
      imageWidthPx: 1000,
      imageHeightPx: 1000,
      hasWhiteBackground: true,
      hasImageWatermark: false,
      detailDescription: `${rawTitle}. 제조국 ${normalizeBuyerOriginCountry(originCountry)}. 결제 확인 후 평일 기준 순차 출고됩니다.`,
      options: [
        {
          optionCode: `DM-${cleanNo}-STD`,
          optionName: '기본 구성',
          priceDeltaKrw: 0,
          stockQty,
          active: stockQty > 0,
        },
      ],
      keywords,
      sourceUrl: `https://domeme.domeggook.com/s/${cleanNo}`,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function searchLiveDomemePublicItems(params: {
  keyword?: string;
  limit?: number;
}): Promise<SupplierItemRaw[]> {
  const kw = (params.keyword?.trim() || '노트북거치대').trim();
  const limit = Math.min(12, Math.max(1, params.limit ?? 8));

  // fromOversea=2 filters to Domestic Korea Fast Shipping only + so=rd (ranking order)
  const url = `https://domemedb.domeggook.com/index/item/supplyList.php?sf=subject&enc=utf8&fromOversea=2&so=rd&mode=search&sw=${encodeURIComponent(kw)}`;
  const listHtml = await fetchDecodedHtml(url, 10000);
  const itemNos = extractDomemeCardItemNos(listHtml, Math.min(24, limit * 3));

  const results: SupplierItemRaw[] = [];
  // Polite concurrency batch of 4
  for (let i = 0; i < itemNos.length && results.length < limit; i += 4) {
    const chunk = itemNos.slice(i, i + 4);
    const fetched = await Promise.all(chunk.map((no) => fetchLiveDomemeItem(no, kw)));
    for (const item of fetched) {
      if (item && results.length < limit) {
        results.push(item);
      }
    }
  }
  return results;
}
