import type {
  ProductPageBlueprint,
  ProductPageMediaAsset,
  ProductPageSpecRow,
  StoreProduct,
  StoreProductOption,
  SupplierItemRaw,
} from '../types.js';
import {
  normalizeBuyerOriginCountry,
  sanitizeBuyerFacingText,
} from './complianceEngine.js';

export interface ExtractedSupplierMedia {
  detailImageUrls: string[];
  videoUrls: string[];
}

export interface ProductHistoricalContext {
  categoryOrderCount: number;
  categoryReturnCount: number;
  commonReturnReasons: string[];
  similarProductCount: number;
  categoryAvgPriceKrw: number | null;
  marketKeywordHint?: string;
}

const UNWANTED_IMAGE_URL_RE =
  /(domeggook\.com\/.*(?:banner|logo|icon|notice|btn|blank|spacer)|domeme\.|\/notice\/|\/logo\/|\/icon\/|1x1|spacer\.gif|blank\.gif|pixel\.|tracking|delivery[_-]?notice|배송공지|교환반품공지|도매공지)/i;

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)(?:[?#].*)?$/i;

function normalizeMediaUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/&amp;/g, '&');
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) {
    return null;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith('http://')) {
    return trimmed.replace(/^http:\/\//i, 'https://');
  }
  if (trimmed.startsWith('https://')) {
    return trimmed;
  }
  return null;
}

export function classifyVideoUrl(url: string): 'VIDEO_MP4' | 'VIDEO_EMBED' | null {
  const normalized = normalizeMediaUrl(url);
  if (!normalized) return null;
  if (VIDEO_EXT_RE.test(normalized)) {
    return 'VIDEO_MP4';
  }
  if (
    /(?:youtube\.com\/(?:embed\/|watch\?v=|shorts\/)|youtu\.be\/|vimeo\.com\/|player\.vimeo\.com\/|tv\.naver\.com\/)/i.test(
      normalized,
    )
  ) {
    return 'VIDEO_EMBED';
  }
  return null;
}

export function toEmbeddableVideoUrl(url: string): string {
  const ytWatch = url.match(/youtube\.com\/watch\?v=([A-Za-z0-9_-]{6,})/i);
  if (ytWatch?.[1]) return `https://www.youtube.com/embed/${ytWatch[1]}`;
  const ytShort = url.match(/(?:youtu\.be\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{6,})/i);
  if (ytShort?.[1]) return `https://www.youtube.com/embed/${ytShort[1]}`;
  const vimeo = url.match(/vimeo\.com\/(\d+)/i);
  if (vimeo?.[1] && !url.includes('player.vimeo.com')) {
    return `https://player.vimeo.com/video/${vimeo[1]}`;
  }
  return url;
}

export function extractMediaFromSupplierHtml(
  html: string,
  options?: {
    canUseImage?: boolean;
    extraVideoCandidates?: Array<string | null | undefined>;
    maxDetailImages?: number;
  },
): ExtractedSupplierMedia {
  const canUseImage = options?.canUseImage !== false;
  const maxImages = Math.min(14, Math.max(1, options?.maxDetailImages ?? 10));
  const detailImageSet = new Set<string>();
  const videoSet = new Set<string>();

  if (options?.extraVideoCandidates) {
    for (const candidate of options.extraVideoCandidates) {
      if (!candidate) continue;
      const norm = normalizeMediaUrl(candidate);
      if (norm && classifyVideoUrl(norm)) {
        videoSet.add(norm);
      }
    }
  }

  const rawHtml = String(html ?? '');
  if (rawHtml) {
    // Extract direct video tags, source tags, iframe embeds, and raw MP4/WebM URLs
    const videoTagMatches = [
      ...rawHtml.matchAll(/<(?:video|source|iframe)[^>]+(?:src|data-src)=['"]([^'"]+)['"]/gi),
    ];
    for (const m of videoTagMatches) {
      const norm = normalizeMediaUrl(m[1] ?? '');
      if (norm && classifyVideoUrl(norm)) {
        videoSet.add(norm);
      }
    }
    const rawMp4Matches = [...rawHtml.matchAll(/https?:\/\/[^\s"'<>]+\.(?:mp4|webm|mov)(?:\?[^\s"'<>]*)?/gi)];
    for (const m of rawMp4Matches) {
      const norm = normalizeMediaUrl(m[0] ?? '');
      if (norm) {
        videoSet.add(norm);
      }
    }

    if (canUseImage) {
      const imgMatches = [
        ...rawHtml.matchAll(/<img[^>]+(?:src|data-src|data-original)=['"]([^'"]+)['"]/gi),
      ];
      for (const m of imgMatches) {
        if (detailImageSet.size >= maxImages) break;
        const norm = normalizeMediaUrl(m[1] ?? '');
        if (!norm) continue;
        if (UNWANTED_IMAGE_URL_RE.test(norm)) continue;
        // Skip animated/spacer GIFs (Coupang rejects GIF assets)
        if (/\.gif(?:[?#].*)?$/i.test(norm)) continue;
        detailImageSet.add(norm);
      }
    }
  }

  return {
    detailImageUrls: Array.from(detailImageSet),
    videoUrls: Array.from(videoSet).slice(0, 4),
  };
}

interface AnalyzedAttributes {
  mountingModes: string[];
  materials: string[];
  spaces: string[];
  functionalTraits: string[];
  variantTypes: string[];
  capacityOrSize: string[];
}

function analyzeProductAttributes(
  title: string,
  categoryName: string,
  options: Array<{ optionName: string }>,
  keywords: string[],
): AnalyzedAttributes {
  const combined = `${title} ${categoryName} ${options.map((o) => o.optionName).join(' ')} ${keywords.join(' ')}`;

  const pick = (patterns: Array<[RegExp, string]>): string[] => {
    const out: string[] = [];
    for (const [re, label] of patterns) {
      if (re.test(combined) && !out.includes(label)) {
        out.push(label);
      }
    }
    return out;
  };

  const mountingModes = pick([
    [/무타공/, '무타공 벽면 부착'],
    [/벽부착|벽걸이/, '벽면 거치형'],
    [/흡착/, '강력 흡착식'],
    [/자석|마그네틱/, '자석 부착식'],
    [/접이식|폴딩/, '접이식 공간 절약'],
    [/회전|360/, '각도·방향 회전 지원'],
    [/슬라이딩|서랍/, '슬라이딩 수납 구조'],
  ]);

  const materials = pick([
    [/스테인리스\s*304|스텐\s*304/, '스테인리스 304'],
    [/스테인리스|스텐/, '스테인리스 소재'],
    [/알루미늄/, '알루미늄 합금'],
    [/실리콘/, '실리콘 마감'],
    [/아크릴|투명/, '투명 아크릴'],
    [/방수|생활방수/, '생활 방수 처리'],
    [/옥스포드|패브릭/, '고밀도 패브릭'],
    [/원목|대나무|우드/, '우드 마감'],
  ]);

  const spaces = pick([
    [/욕실|화장실|세면대|변기/, '욕실·세면대'],
    [/주방|싱크대|조리대|식기/, '주방·싱크대'],
    [/트렁크|차량|자동차/, '차량·트렁크'],
    [/책상|데스크|노트북|모니터|사무실/, '데스크·업무 공간'],
    [/캠핑|아웃도어|피크닉/, '캠핑·야외 활동'],
    [/옷장|서랍|드레스룸|현관|신발장/, '수납장·드레스룸'],
  ]);

  const functionalTraits = pick([
    [/배수|물빠짐/, '물빠짐·통풍 설계'],
    [/대용량|확장|다단|2단|3단/, '넉넉한 다단 수납력'],
    [/틈새|슬림/, '좁은 틈새 공간 최적화'],
    [/보온|보냉|진공/, '이중 진공 온도 유지'],
    [/미끄럼방지|논슬립/, '미끄럼 방지 안정 지지'],
    [/휴대용|경량|미니/, '가벼운 휴대·보관성'],
    [/2개입|세트/, '실속형 세트 구성'],
  ]);

  const variantTypes = pick([
    [/일자형/, '일자형'],
    [/U자형|유자형/, 'U자형'],
    [/화이트/, '화이트'],
    [/블랙/, '블랙'],
    [/그레이|웜그레이/, '그레이'],
    [/실버/, '실버'],
  ]);

  const sizeMatches = combined.match(/\d+(?:\.\d+)?\s*(?:ml|L|cm|mm|인치|단|칸|kg|g)/gi) ?? [];
  const capacityOrSize = Array.from(new Set(sizeMatches.map((s) => s.replace(/\s+/g, '')))).slice(0, 4);

  return {
    mountingModes,
    materials,
    spaces,
    functionalTraits,
    variantTypes,
    capacityOrSize,
  };
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildProductPageBlueprint(input: {
  title: string;
  catalogCode: string;
  categoryName: string;
  originCountry: string;
  avgDispatchDays: number;
  sellingPriceKrw: number;
  marketReferencePriceKrw: number;
  customerShippingFeeKrw: number;
  returnShippingFeeKrw: number;
  kcCertNumber: string | null;
  thumbnailUrl: string;
  detailImageUrls?: string[];
  videoUrls?: string[];
  options: Array<Pick<StoreProductOption, 'optionName' | 'sellingDeltaKrw' | 'stockQty' | 'active'>>;
  keywords: string[];
  rawSpecEntries?: Array<{ label: string; value: string }>;
  historicalContext?: ProductHistoricalContext;
}): ProductPageBlueprint {
  const cleanTitle = sanitizeBuyerFacingText(input.title);
  const origin = normalizeBuyerOriginCountry(input.originCountry);
  const attrs = analyzeProductAttributes(cleanTitle, input.categoryName, input.options, input.keywords);

  const activeOptions = input.options.filter((o) => o.active && o.stockQty > 0);
  const usableOptions = activeOptions.length > 0 ? activeOptions : input.options;
  const dispatchLabel =
    input.avgDispatchDays <= 1.2
      ? '평일 1~2일 출고'
      : `평일 1~${Math.min(5, Math.ceil(input.avgDispatchDays) + 1)}일 출고`;

  const eyebrow =
    attrs.spaces.length > 0
      ? `${input.categoryName} · ${attrs.spaces[0]}`
      : input.categoryName;

  const subheadlineParts: string[] = [];
  if (attrs.mountingModes.length > 0) subheadlineParts.push(`${attrs.mountingModes[0]} 구조`);
  if (attrs.materials.length > 0) subheadlineParts.push(`${attrs.materials[0]} 적용`);
  if (attrs.functionalTraits[0]) subheadlineParts.push(attrs.functionalTraits[0]);
  const subheadline =
    subheadlineParts.length > 0
      ? `${subheadlineParts.join(', ')}로 실사용 편의성과 공간 정리 효율을 높인 생활 실용 제품입니다.`
      : `${input.categoryName} 환경에서 안정적으로 사용할 수 있도록 구성과 마감 품질을 선별한 제품입니다.`;

  const highlights: Array<{ title: string; body: string }> = [];

  if (attrs.mountingModes.length > 0) {
    highlights.push({
      title: attrs.mountingModes.includes('무타공 벽면 부착')
        ? '타일 손상 없는 간편 설치'
        : `${attrs.mountingModes[0]} 설계`,
      body: attrs.mountingModes.includes('무타공 벽면 부착')
        ? '드릴 타공 없이 벽면에 깔끔하게 설치할 수 있어 전세·월세 주거 공간에서도 부담 없이 활용할 수 있습니다.'
        : `${attrs.mountingModes.join(' 및 ')} 방식으로 복잡한 도구 없이 설치하고 정리할 수 있습니다.`,
    });
  }

  if (usableOptions.length > 1) {
    const sampleNames = usableOptions
      .slice(0, 4)
      .map((o) => sanitizeBuyerFacingText(o.optionName))
      .join(', ');
    highlights.push({
      title: `공간 맞춤 ${usableOptions.length}가지 옵션 선택`,
      body: `${sampleNames}${usableOptions.length > 4 ? ` 외 ${usableOptions.length - 4}종` : ''} 구성 중 설치 위치와 인테리어 톤에 맞춰 정확하게 선택할 수 있습니다.`,
    });
  } else if (attrs.materials.length > 0) {
    highlights.push({
      title: `${attrs.materials[0]} 실용 마감`,
      body: `일상 사용 환경에 적합한 ${attrs.materials.join(', ')} 특성을 갖춰 관리가 간편하고 오래 사용할 수 있습니다.`,
    });
  }

  if (attrs.functionalTraits.length > 0 || attrs.spaces.length > 0) {
    const spaceLabel = attrs.spaces[0] ?? input.categoryName;
    const spaceHeading = spaceLabel.endsWith('공간')
      ? `${spaceLabel} 효율 극대화`
      : `${spaceLabel} 공간 효율 극대화`;
    const isDeskContext = spaceLabel === '데스크·업무 공간' || input.categoryName === '디지털·PC주변';
    const isOutdoorContext =
      spaceLabel === '캠핑·야외 활동' || input.categoryName === '캠핑·아웃도어';
    const traitLabel =
      attrs.functionalTraits[0] ??
      (isDeskContext
        ? '안정적인 거치와 깔끔한 데스크 정돈'
        : isOutdoorContext
          ? '간편한 휴대와 현장 배치 편의성'
          : '깔끔한 수납 정리');
    const bodyText = isDeskContext
      ? `${traitLabel} 중심으로 작업 자세를 안정적으로 유지하고 책상 위 업무 동선을 간결하게 정돈할 수 있습니다.`
      : isOutdoorContext
        ? `${traitLabel} 중심으로 야외 활동과 이동 시에도 부담 없이 설치하고 정리할 수 있습니다.`
        : `${traitLabel} 중심으로 자주 쓰는 생활용품을 한눈에 정돈하고 동선을 간결하게 유지할 수 있습니다.`;
    highlights.push({
      title: spaceHeading,
      body: bodyText,
    });
  }

  highlights.push({
    title: '신속 출고 및 투명한 교환·반품 보장',
    body: `결제 확인 후 ${dispatchLabel} 원칙으로 발송되며, 상품 불량이나 오배송 발생 시 반품 배송비 부담 없이 100% 무상 교환 또는 전액 환불을 지원합니다.`,
  });

  // Deduplicate and keep 3 to 4 crisp highlights
  const finalHighlights = highlights.slice(0, 4).map((h) => ({
    title: sanitizeBuyerFacingText(h.title),
    body: sanitizeBuyerFacingText(h.body),
  }));

  // Structured option comparison
  const optionComparisons = usableOptions.slice(0, 12).map((o) => ({
    optionName: sanitizeBuyerFacingText(o.optionName),
    priceKrw: input.sellingPriceKrw + (o.sellingDeltaKrw || 0),
    priceDeltaKrw: o.sellingDeltaKrw || 0,
    available: o.active && o.stockQty > 0,
  }));

  // Build verified factual spec rows
  const specRows: ProductPageSpecRow[] = [
    { label: '제품명', value: cleanTitle },
    { label: '상품 관리번호', value: input.catalogCode },
    { label: '카테고리', value: input.categoryName },
    { label: '제조국(원산지)', value: origin },
    {
      label: '옵션 구성',
      value:
        usableOptions.length > 1
          ? `${usableOptions.length}종 (${usableOptions
              .slice(0, 4)
              .map((o) => sanitizeBuyerFacingText(o.optionName))
              .join(' / ')})`
          : sanitizeBuyerFacingText(usableOptions[0]?.optionName ?? '단품'),
    },
    { label: 'KC 안전인증', value: input.kcCertNumber ?? '해당없음' },
    {
      label: '배송 및 출고',
      value: `${dispatchLabel} · ${
        input.customerShippingFeeKrw === 0
          ? '무료배송'
          : `기본 배송비 ${input.customerShippingFeeKrw.toLocaleString()}원`
      }`,
    },
  ];

  if (attrs.materials.length > 0) {
    specRows.splice(3, 0, { label: '주요 소재·특징', value: attrs.materials.join(', ') });
  }
  if (attrs.capacityOrSize.length > 0) {
    specRows.splice(4, 0, { label: '표기 규격', value: attrs.capacityOrSize.join(', ') });
  }
  if (input.rawSpecEntries) {
    for (const entry of input.rawSpecEntries) {
      const cleanLabel = sanitizeBuyerFacingText(entry.label);
      const cleanVal = sanitizeBuyerFacingText(entry.value);
      if (
        cleanLabel &&
        cleanVal &&
        !/상세정보|별도표기|제조사|공급사/.test(cleanVal) &&
        !specRows.some((r) => r.label === cleanLabel)
      ) {
        specRows.push({ label: cleanLabel, value: cleanVal });
      }
    }
  }

  // Category & historical return-prevention care tips
  const careAndInstallTips: string[] = [];
  if (attrs.mountingModes.includes('무타공 벽면 부착') || attrs.mountingModes.includes('벽면 거치형')) {
    careAndInstallTips.push(
      '부착할 벽면(유광 타일, 유리, 매끄러운 금속면)의 물기·유분·먼지를 마른 천으로 완전히 제거한 뒤 부착하세요.',
    );
    careAndInstallTips.push(
      '접착 패드 부착 후 공기를 완전히 빼내고 최소 12~24시간 경화시킨 뒤 물품을 수납하면 지지력이 가장 안정적입니다.',
    );
    careAndInstallTips.push(
      '요철이 심한 벽지, 페인트 도장면, 시멘트 벽면은 접착력이 떨어질 수 있으므로 설치 전 벽면 재질을 확인해 주세요.',
    );
  } else if (attrs.spaces.includes('데스크·업무 공간')) {
    careAndInstallTips.push(
      '사용 중인 노트북·태블릿의 인치와 무게를 확인한 뒤 거치 각도를 조절해 안정적으로 사용해 주세요.',
    );
    careAndInstallTips.push(
      '초기 설치 시 힌지 장력이 단단할 수 있으므로 양손으로 균형을 맞춰 각도를 조절하는 것을 권장합니다.',
    );
  } else if (attrs.spaces.includes('차량·트렁크') || attrs.spaces.includes('캠핑·야외 활동')) {
    careAndInstallTips.push(
      '구매 전 설치할 트렁크·수납 공간의 가로 및 세로 여유 치수를 확인하시면 더욱 정확하게 배치할 수 있습니다.',
    );
    careAndInstallTips.push(
      '오염 시 중성세제를 묻힌 부드러운 천으로 가볍게 닦아 그늘에서 건조해 주세요.',
    );
  } else {
    careAndInstallTips.push(
      '설치 및 배치 전 사용 공간의 가로·세로 치수와 선택 옵션을 한 번 더 확인해 주세요.',
    );
    careAndInstallTips.push(
      '수령 직후 구성품과 외관 상태를 먼저 확인해 주시고, 파손이나 누락이 있으면 즉시 1:1 문의를 남겨 주세요.',
    );
  }

  if (
    input.historicalContext &&
    input.historicalContext.commonReturnReasons.length > 0
  ) {
    if (input.historicalContext.commonReturnReasons.includes('WRONG_ITEM')) {
      careAndInstallTips.push(
        '유사한 색상·형태 옵션이 함께 제공되는 상품이므로 장바구니 결제 전 선택 옵션명을 꼭 재확인해 주세요.',
      );
    }
    if (input.historicalContext.commonReturnReasons.includes('SHIPPING_DAMAGE')) {
      careAndInstallTips.push(
        '배송 중 파손이 확인된 경우 개봉 사진과 함께 접수하시면 고객 부담금 0원으로 즉시 새 상품 교환 또는 전액 환불해 드립니다.',
      );
    }
  }

  // Optional buyer-facing market value note (strictly consumer-safe, zero wholesale info)
  let marketBenchmarkSummary: string | null = null;
  if (
    input.marketReferencePriceKrw > input.sellingPriceKrw &&
    input.marketReferencePriceKrw - input.sellingPriceKrw >= 1000
  ) {
    const discountPct = Math.round(
      ((input.marketReferencePriceKrw - input.sellingPriceKrw) / input.marketReferencePriceKrw) * 100,
    );
    if (discountPct >= 5 && discountPct <= 60) {
      marketBenchmarkSummary = `동일 사양 시중 참고가(${input.marketReferencePriceKrw.toLocaleString()}원) 대비 약 ${discountPct}% 합리적인 가격대로 구성했습니다.`;
    }
  }

  // Assemble media assets: videos first, then detail images
  const media: ProductPageMediaAsset[] = [];
  const cleanVideos = Array.from(new Set(input.videoUrls ?? []));
  for (const vUrl of cleanVideos) {
    const kind = classifyVideoUrl(vUrl);
    if (!kind) continue;
    media.push({
      type: kind,
      url: kind === 'VIDEO_EMBED' ? toEmbeddableVideoUrl(vUrl) : vUrl,
      posterUrl: input.thumbnailUrl,
      caption: `${cleanTitle} 실사용 소개 영상`,
    });
  }

  const detailImages = Array.from(
    new Set((input.detailImageUrls ?? []).filter((u) => u && u.startsWith('http'))),
  );
  for (let i = 0; i < detailImages.length; i += 1) {
    media.push({
      type: 'IMAGE',
      url: detailImages[i]!,
      caption: `${cleanTitle} 상세 이미지 ${i + 1}`,
    });
  }

  return {
    eyebrow: sanitizeBuyerFacingText(eyebrow),
    headline: cleanTitle,
    subheadline: sanitizeBuyerFacingText(subheadline),
    keyMetrics: [
      { label: '제조국', value: origin },
      { label: '옵션 구성', value: `${usableOptions.length}종` },
      { label: '출고 기준', value: dispatchLabel },
    ],
    highlights: finalHighlights,
    optionComparisons,
    specRows,
    careAndInstallTips: careAndInstallTips.slice(0, 4).map((t) => sanitizeBuyerFacingText(t)),
    marketBenchmarkSummary: marketBenchmarkSummary
      ? sanitizeBuyerFacingText(marketBenchmarkSummary)
      : null,
    media,
    hasVideo: media.some((m) => m.type === 'VIDEO_MP4' || m.type === 'VIDEO_EMBED'),
    detailImageCount: detailImages.length,
    generatedAt: new Date().toISOString(),
  };
}

export function renderPremiumProductDetailHtml(
  blueprint: ProductPageBlueprint,
  legalNotice: string,
  options?: {
    target?: 'STOREFRONT' | 'COUPANG' | 'NAVER';
    representativeImageUrl?: string;
    detailImageUrlOverrides?: string[];
  },
): string {
  const target = options?.target ?? 'STOREFRONT';
  const videos = blueprint.media.filter((m) => m.type === 'VIDEO_MP4' || m.type === 'VIDEO_EMBED');
  const detailImages =
    options?.detailImageUrlOverrides && options.detailImageUrlOverrides.length > 0
      ? options.detailImageUrlOverrides
      : blueprint.media.filter((m) => m.type === 'IMAGE').map((m) => m.url);

  const fontStack =
    "'Pretendard','Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif";

  const metricsHtml = blueprint.keyMetrics
    .map(
      (m) => `
      <td style="width:33.33%;padding:12px 10px;border:1px solid #E5E3DB;background:#FFFFFF;text-align:center;">
        <div style="font-size:11px;color:#6B7280;letter-spacing:0.04em;margin-bottom:4px;">${escapeHtml(m.label)}</div>
        <div style="font-size:14px;font-weight:700;color:#14161A;">${escapeHtml(m.value)}</div>
      </td>`,
    )
    .join('');

  const videoSectionHtml =
    videos.length > 0
      ? `
    <div style="margin:28px 0;padding:20px;border:1px solid #E5E3DB;border-radius:12px;background:#F7F6F2;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#0F4C3A;text-transform:uppercase;margin-bottom:8px;">PRODUCT VIDEO</div>
      <div style="font-size:18px;font-weight:700;color:#14161A;margin-bottom:14px;">제품 실사용 영상 안내</div>
      ${videos
        .map((v) => {
          if (v.type === 'VIDEO_MP4' && target !== 'COUPANG') {
            return `<div style="margin-bottom:12px;border-radius:10px;overflow:hidden;background:#14161A;">
              <video controls playsinline preload="metadata" poster="${escapeHtml(v.posterUrl ?? options?.representativeImageUrl ?? '')}" style="width:100%;max-height:520px;display:block;">
                <source src="${escapeHtml(v.url)}" type="video/mp4" />
              </video>
            </div>`;
          }
          if (v.type === 'VIDEO_EMBED' && target === 'STOREFRONT') {
            return `<div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:10px;margin-bottom:12px;background:#14161A;">
              <iframe src="${escapeHtml(v.url)}" title="${escapeHtml(v.caption ?? blueprint.headline)}" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;" allowfullscreen loading="lazy"></iframe>
            </div>`;
          }
          // Channel-safe card for Coupang / Naver iframe restrictions
          return `<div style="padding:14px 16px;border:1px solid #DFDDD4;border-radius:8px;background:#FFFFFF;margin-bottom:10px;">
            ${
              v.posterUrl || options?.representativeImageUrl
                ? `<img src="${escapeHtml(v.posterUrl ?? options?.representativeImageUrl ?? '')}" alt="${escapeHtml(v.caption ?? blueprint.headline)}" style="width:100%;max-height:380px;object-fit:cover;border-radius:6px;display:block;margin-bottom:12px;" />`
                : ''
            }
            <div style="font-size:14px;font-weight:700;color:#14161A;margin-bottom:6px;">${escapeHtml(v.caption ?? '제품 소개 영상')}</div>
            <div style="font-size:13px;color:#4B5563;">영상 주소: <a href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer" style="color:#0F4C3A;font-weight:700;text-decoration:underline;">실사용 영상 바로 보기</a></div>
          </div>`;
        })
        .join('')}
    </div>`
      : '';

  const highlightsHtml = blueprint.highlights
    .map(
      (h, idx) => `
      <div style="padding:16px 18px;border-bottom:1px solid #ECEAE2;">
        <div style="font-size:11px;font-weight:700;color:#0F4C3A;letter-spacing:0.06em;margin-bottom:4px;">POINT 0${idx + 1}</div>
        <div style="font-size:16px;font-weight:700;color:#14161A;margin-bottom:6px;">${escapeHtml(h.title)}</div>
        <div style="font-size:14px;color:#4B5563;line-height:1.65;">${escapeHtml(h.body)}</div>
      </div>`,
    )
    .join('');

  const galleryImages =
    detailImages.length > 0
      ? detailImages
      : options?.representativeImageUrl
        ? [options.representativeImageUrl]
        : [];

  const galleryHtml =
    galleryImages.length > 0
      ? `
    <div style="margin:28px 0;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#0F4C3A;margin-bottom:6px;">DETAIL VIEW</div>
      <div style="font-size:18px;font-weight:700;color:#14161A;margin-bottom:14px;">제품 상세 이미지</div>
      <div style="border:1px solid #ECEAE2;border-radius:10px;overflow:hidden;background:#FFFFFF;">
        ${galleryImages
          .map(
            (imgUrl, idx) =>
              `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(blueprint.headline)} 상세 이미지 ${idx + 1}" style="display:block;width:100%;max-width:860px;height:auto;margin:0 auto;border:0;" />`,
          )
          .join('')}
      </div>
    </div>`
      : '';

  const optionsTableHtml =
    blueprint.optionComparisons.length > 1
      ? `
    <div style="margin:28px 0;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#0F4C3A;margin-bottom:6px;">OPTION LINEUP</div>
      <div style="font-size:18px;font-weight:700;color:#14161A;margin-bottom:12px;">옵션별 구성 안내</div>
      <table style="width:100%;border-collapse:collapse;border-top:2px solid #14161A;font-size:13px;">
        <thead>
          <tr style="background:#F7F6F2;border-bottom:1px solid #DFDDD4;">
            <th style="padding:11px 14px;text-align:left;font-weight:700;color:#14161A;">옵션명</th>
            <th style="padding:11px 14px;text-align:right;font-weight:700;color:#14161A;">옵션 차액</th>
            <th style="padding:11px 14px;text-align:center;font-weight:700;color:#14161A;">출고 상태</th>
          </tr>
        </thead>
        <tbody>
          ${blueprint.optionComparisons
            .map(
              (o) => `
          <tr style="border-bottom:1px solid #ECEAE2;">
            <td style="padding:11px 14px;color:#14161A;font-weight:600;">${escapeHtml(o.optionName)}</td>
            <td style="padding:11px 14px;text-align:right;color:#374151;">${
              o.priceDeltaKrw > 0 ? `+${o.priceDeltaKrw.toLocaleString()}원` : '기본가'
            }</td>
            <td style="padding:11px 14px;text-align:center;color:${o.available ? '#0F4C3A' : '#9CA3AF'};font-weight:700;">${
              o.available ? '즉시 출고 가능' : '일시 품절'
            }</td>
          </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`
      : '';

  const specTableHtml = `
    <div style="margin:28px 0;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#0F4C3A;margin-bottom:6px;">SPECIFICATION</div>
      <div style="font-size:18px;font-weight:700;color:#14161A;margin-bottom:12px;">제품 상세 정보</div>
      <table style="width:100%;border-collapse:collapse;border-top:2px solid #14161A;font-size:13px;">
        <tbody>
          ${blueprint.specRows
            .map(
              (r) => `
          <tr style="border-bottom:1px solid #ECEAE2;">
            <th style="width:28%;padding:11px 14px;background:#F7F6F2;text-align:left;font-weight:700;color:#374151;vertical-align:top;">${escapeHtml(r.label)}</th>
            <td style="padding:11px 14px;color:#14161A;line-height:1.6;">${escapeHtml(r.value)}</td>
          </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;

  const tipsHtml =
    blueprint.careAndInstallTips.length > 0
      ? `
    <div style="margin:28px 0;padding:18px 20px;border:1px solid #E5E3DB;border-radius:10px;background:#FAF9F6;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#0F4C3A;margin-bottom:6px;">USAGE GUIDE</div>
      <div style="font-size:16px;font-weight:700;color:#14161A;margin-bottom:10px;">설치 및 사용 전 확인 사항</div>
      <ul style="margin:0;padding-left:18px;color:#374151;font-size:13px;line-height:1.75;">
        ${blueprint.careAndInstallTips.map((tip) => `<li style="margin-bottom:6px;">${escapeHtml(tip)}</li>`).join('')}
      </ul>
    </div>`
      : '';

  const cleanLegalLines = sanitizeBuyerFacingText(legalNotice)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const legalHtml = `
    <div style="margin:28px 0 8px 0;padding:18px 20px;border-top:2px solid #14161A;background:#F7F6F2;">
      <div style="font-size:14px;font-weight:700;color:#14161A;margin-bottom:10px;">배송 · 교환 · 반품 및 필수 고시 정보</div>
      <div style="font-size:12.5px;color:#4B5563;line-height:1.75;">
        ${cleanLegalLines.map((line) => `<div style="margin-bottom:4px;">${escapeHtml(line)}</div>`).join('')}
      </div>
    </div>`;

  const html = `
<div style="max-width:860px;margin:0 auto;padding:24px 16px;font-family:${fontStack};color:#14161A;background:#FFFFFF;line-height:1.65;">
  <div style="padding:28px 24px;border:1px solid #E5E3DB;border-radius:12px;background:#FAF9F6;text-align:center;">
    <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#0F4C3A;margin-bottom:10px;">${escapeHtml(blueprint.eyebrow)}</div>
    <h1 style="margin:0 0 12px 0;font-size:24px;font-weight:800;color:#14161A;line-height:1.35;">${escapeHtml(blueprint.headline)}</h1>
    <p style="margin:0 auto 18px auto;max-width:640px;font-size:14.5px;color:#4B5563;line-height:1.7;">${escapeHtml(blueprint.subheadline)}</p>
    ${
      blueprint.marketBenchmarkSummary
        ? `<div style="display:inline-block;padding:6px 14px;border:1px solid #0F4C3A;border-radius:999px;font-size:12.5px;font-weight:700;color:#0F4C3A;background:#FFFFFF;margin-bottom:18px;">${escapeHtml(blueprint.marketBenchmarkSummary)}</div>`
        : ''
    }
    <table style="width:100%;border-collapse:collapse;margin-top:8px;">
      <tr>${metricsHtml}</tr>
    </table>
  </div>

  ${videoSectionHtml}

  <div style="margin:28px 0;border-top:2px solid #14161A;background:#FFFFFF;">
    ${highlightsHtml}
  </div>

  ${galleryHtml}
  ${optionsTableHtml}
  ${specTableHtml}
  ${tipsHtml}
  ${legalHtml}
</div>`.trim();

  return sanitizeBuyerFacingText(html);
}

export function buildStoreProductRichDetail(
  product: StoreProduct,
  options?: {
    target?: 'STOREFRONT' | 'COUPANG' | 'NAVER';
    representativeImageUrl?: string;
    detailImageUrlOverrides?: string[];
    historicalContext?: ProductHistoricalContext;
  },
): { blueprint: ProductPageBlueprint; html: string } {
  const blueprint =
    product.pageBlueprint && !options?.historicalContext
      ? product.pageBlueprint
      : buildProductPageBlueprint({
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
          thumbnailUrl: options?.representativeImageUrl ?? product.thumbnailUrl,
          detailImageUrls: product.detailImageUrls ?? product.imageUrls.slice(1),
          videoUrls: product.videoUrls ?? [],
          options: product.options,
          keywords: product.keywords,
          historicalContext: options?.historicalContext,
        });

  const html = renderPremiumProductDetailHtml(blueprint, product.legalNotice, {
    target: options?.target ?? 'STOREFRONT',
    representativeImageUrl: options?.representativeImageUrl ?? product.thumbnailUrl,
    detailImageUrlOverrides: options?.detailImageUrlOverrides,
  });

  return { blueprint, html };
}

export function buildSupplierRawRichSummary(raw: SupplierItemRaw): string {
  const origin = normalizeBuyerOriginCountry(raw.originCountry);
  const attrs = analyzeProductAttributes(raw.title, raw.categoryName, raw.options, raw.keywords);
  const fragments: string[] = [];
  if (attrs.mountingModes.length > 0) fragments.push(attrs.mountingModes[0]!);
  if (attrs.materials.length > 0) fragments.push(attrs.materials[0]!);
  if (attrs.functionalTraits.length > 0) fragments.push(attrs.functionalTraits[0]!);

  const featureLine =
    fragments.length > 0
      ? `${fragments.join(' · ')} 구성으로 실사용 편의성을 높인 제품입니다.`
      : `${raw.categoryName} 환경에 맞춰 선별한 실용 제품입니다.`;
  const optionLine =
    raw.options.length > 1 ? ` 총 ${raw.options.length}가지 옵션 중 선택할 수 있습니다.` : '';
  return sanitizeBuyerFacingText(
    `${raw.title}. ${featureLine}${optionLine} 제조국 ${origin}.`,
  );
}
