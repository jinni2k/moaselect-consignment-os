import { CHANNEL_FEE_PROFILES } from '../constants.js';
import type { ChannelListingPlan, SalesChannel, StoreProduct } from '../types.js';
import { escapeCsvCell } from '../utils/csv.js';
import { normalizeBuyerOriginCountry, sanitizeBuyerFacingText } from './complianceEngine.js';
import { buildStoreProductRichDetail } from './productPageBuilder.js';

export type ExportableMarketplaceChannel = Exclude<SalesChannel, 'OWN_MALL'>;

export const EXPORTABLE_MARKETPLACE_CHANNELS: readonly ExportableMarketplaceChannel[] = [
  'ELEVEN_ST',
  'GMARKET_AUCTION',
  'KAKAO_TALKSTORE',
  'LOTTE_ON',
  'COUPANG_WING',
  'NAVER_SMARTSTORE',
] as const;

export interface MarketplaceBulkExportResult {
  channel: ExportableMarketplaceChannel;
  channelLabel: string;
  filename: string;
  rowCount: number;
  csv: string;
}

export function isExportableMarketplaceChannel(
  value: string,
): value is ExportableMarketplaceChannel {
  return (EXPORTABLE_MARKETPLACE_CHANNELS as readonly string[]).includes(value);
}

function roundToTen(value: number): number {
  return Math.max(100, Math.round(value / 10) * 10);
}

function formatOptionsForChannel(
  product: StoreProduct,
  channel: ExportableMarketplaceChannel,
): string {
  const active = product.options.filter((o) => o.active && o.stockQty > 0);
  const list = active.length > 0 ? active : product.options;
  if (list.length === 0) return '단품';
  if (channel === 'GMARKET_AUCTION' || channel === 'ELEVEN_ST') {
    return list
      .map(
        (o) =>
          `${sanitizeBuyerFacingText(o.optionName)}^${Math.round(o.sellingDeltaKrw)}^${o.stockQty}`,
      )
      .join('|');
  }
  return list
    .map((o) => {
      const name = sanitizeBuyerFacingText(o.optionName);
      const delta = o.sellingDeltaKrw > 0 ? `(+${o.sellingDeltaKrw}원)` : '';
      return `${name}${delta}:${o.stockQty}개`;
    })
    .join(' / ');
}

function resolveCleanDetailHtml(product: StoreProduct): string {
  if (product.detailHtml && product.detailHtml.trim().length > 40) {
    return sanitizeBuyerFacingText(product.detailHtml);
  }
  const built = buildStoreProductRichDetail(product, {
    target: 'STOREFRONT',
    representativeImageUrl: product.thumbnailUrl,
  });
  return sanitizeBuyerFacingText(built.html);
}

function getChannelHeaders(channel: ExportableMarketplaceChannel): string[] {
  switch (channel) {
    case 'ELEVEN_ST':
      return [
        '판매자상품코드',
        '11번가카테고리코드',
        '상품명',
        '판매가(원)',
        '시중가(원)',
        '재고수량',
        '배송비유형',
        '배송비(원)',
        '반품배송비(원)',
        '원산지',
        'KC인증번호',
        '옵션(옵션명^추가금^재고)',
        '대표이미지URL',
        '추가이미지URL',
        '동영상URL',
        '상세설명HTML',
        '예상순이익(원)',
        '예상순마진율(%)',
      ];
    case 'GMARKET_AUCTION':
      return [
        'ESM판매자관리코드',
        'ESM카테고리코드',
        '상품명',
        '판매가(원)',
        '재고수량',
        '배송비조건',
        '배송비(원)',
        '반품배송비(원)',
        '도서산간추가비(원)',
        '원산지',
        'KC인증번호',
        'ESM옵션(옵션명^추가금^재고)',
        '대표이미지URL',
        '추가이미지URL',
        '상세설명HTML',
        '예상순이익(원)',
        '예상순마진율(%)',
      ];
    case 'KAKAO_TALKSTORE':
      return [
        '판매자상품코드',
        '톡스토어카테고리코드',
        '상품명',
        '판매가(원)',
        '재고수량',
        '배송비유형',
        '기본배송비(원)',
        '반품배송비(원)',
        '원산지',
        'KC인증번호',
        '옵션목록',
        '대표이미지URL',
        '상세이미지URL',
        '상세설명HTML',
        '예상순이익(원)',
        '예상순마진율(%)',
      ];
    case 'LOTTE_ON':
      return [
        '업체상품코드',
        '롯데온전시카테고리',
        '상품명',
        '판매가(원)',
        '재고수량',
        '배송비정책',
        '배송비(원)',
        '반품배송비(원)',
        '원산지',
        'KC인증번호',
        '옵션정보',
        '대표이미지URL',
        '상세이미지URL',
        '상세설명HTML',
        '예상순이익(원)',
        '예상순마진율(%)',
      ];
    case 'COUPANG_WING':
      return [
        '업체상품코드',
        '쿠팡노출카테고리코드',
        '등록상품명',
        '판매가(원)',
        '정상가(원)',
        '재고수량',
        '배송비종류',
        '배송비(원)',
        '반품배송비(원)',
        '원산지',
        'KC인증번호',
        '옵션목록',
        '대표이미지URL',
        '상세설명HTML',
        '예상순이익(원)',
        '예상순마진율(%)',
      ];
    case 'NAVER_SMARTSTORE':
      return [
        '판매자상품코드',
        '네이버카테고리ID',
        '상품명',
        '판매가(원)',
        '재고수량',
        '배송비유형',
        '기본배송비(원)',
        '반품배송비(원)',
        '원산지',
        'KC인증번호',
        '옵션목록',
        '대표이미지URL',
        '상세설명HTML',
        '예상순이익(원)',
        '예상순마진율(%)',
      ];
  }
}

function buildRowForChannel(
  channel: ExportableMarketplaceChannel,
  product: StoreProduct,
  plan: ChannelListingPlan,
): Array<string | number> {
  const sku = product.catalogCode.replace(/\s+/g, '') || `MS-${product.supplierItemNo}`;
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 100);
  const salePrice = roundToTen(plan.recommendedSellingPriceKrw);
  const marketPrice = roundToTen(Math.max(salePrice, product.marketReferencePriceKrw));
  const shippingFee = plan.customerShippingFeeKrw;
  const shippingType = shippingFee === 0 ? '무료배송' : '조건부무료(5만원이상무료)';
  const origin = normalizeBuyerOriginCountry(product.originCountry);
  const kc = product.kcCertNumber ?? '해당없음';
  const optionsText = formatOptionsForChannel(product, channel);
  const extraImages = (product.detailImageUrls ?? product.imageUrls.slice(1))
    .filter((u) => u && u !== product.thumbnailUrl)
    .slice(0, 8)
    .join(' | ');
  const videoText = (product.videoUrls ?? []).slice(0, 3).join(' | ');
  const detailHtml = resolveCleanDetailHtml(product);
  const profit = Math.round(plan.estimatedNetProfitKrw);
  const marginPct = Number((plan.estimatedNetMarginRate * 100).toFixed(1));

  switch (channel) {
    case 'ELEVEN_ST':
      return [
        sku,
        plan.displayCategoryCode,
        cleanTitle,
        salePrice,
        marketPrice,
        product.stockQty,
        shippingType,
        shippingFee,
        product.returnShippingFeeKrw,
        origin,
        kc,
        optionsText,
        product.thumbnailUrl,
        extraImages,
        videoText,
        detailHtml,
        profit,
        marginPct,
      ];
    case 'GMARKET_AUCTION':
      return [
        sku,
        plan.displayCategoryCode,
        cleanTitle,
        salePrice,
        product.stockQty,
        shippingType,
        shippingFee,
        product.returnShippingFeeKrw,
        product.remoteAreaShippingFeeKrw,
        origin,
        kc,
        optionsText,
        product.thumbnailUrl,
        extraImages,
        detailHtml,
        profit,
        marginPct,
      ];
    case 'KAKAO_TALKSTORE':
      return [
        sku,
        plan.displayCategoryCode,
        cleanTitle,
        salePrice,
        product.stockQty,
        shippingType,
        shippingFee,
        product.returnShippingFeeKrw,
        origin,
        kc,
        optionsText,
        product.thumbnailUrl,
        extraImages,
        detailHtml,
        profit,
        marginPct,
      ];
    case 'LOTTE_ON':
      return [
        sku,
        plan.displayCategoryCode,
        cleanTitle,
        salePrice,
        product.stockQty,
        shippingType,
        shippingFee,
        product.returnShippingFeeKrw,
        origin,
        kc,
        optionsText,
        product.thumbnailUrl,
        extraImages,
        detailHtml,
        profit,
        marginPct,
      ];
    case 'COUPANG_WING':
      return [
        sku,
        plan.displayCategoryCode,
        cleanTitle,
        salePrice,
        marketPrice,
        product.stockQty,
        shippingFee === 0 ? 'FREE' : 'CONDITIONAL_FREE',
        shippingFee,
        product.returnShippingFeeKrw,
        origin,
        kc,
        optionsText,
        product.thumbnailUrl,
        detailHtml,
        profit,
        marginPct,
      ];
    case 'NAVER_SMARTSTORE':
      return [
        sku,
        plan.displayCategoryCode,
        cleanTitle,
        salePrice,
        product.stockQty,
        shippingFee === 0 ? '무료' : '조건부무료',
        shippingFee,
        product.returnShippingFeeKrw,
        origin,
        kc,
        optionsText,
        product.thumbnailUrl,
        detailHtml,
        profit,
        marginPct,
      ];
  }
}

export function buildMarketplaceBulkExportCsv(params: {
  channel: ExportableMarketplaceChannel;
  products: readonly StoreProduct[];
  includeReviewQueue?: boolean;
  dateStamp?: string;
}): MarketplaceBulkExportResult {
  const { channel, products, includeReviewQueue = false } = params;
  const dateStamp = params.dateStamp ?? new Date().toISOString().slice(0, 10);
  const channelLabel = CHANNEL_FEE_PROFILES[channel].label;
  const headers = getChannelHeaders(channel);

  const rows: string[] = [];
  for (const product of products) {
    const allowedStatus =
      product.status === 'PUBLISHED' ||
      (includeReviewQueue && product.status === 'REVIEW_QUEUE');
    if (!allowedStatus || product.stockQty <= 0) continue;

    const plan = product.channelPlans.find((cp) => cp.channel === channel);
    if (!plan || plan.status !== 'SYNCED') continue;

    const cells = buildRowForChannel(channel, product, plan);
    rows.push(cells.map((c) => escapeCsvCell(c)).join(','));
  }

  const headerLine = headers.map((h) => escapeCsvCell(h)).join(',');
  const csv = `\uFEFF${headerLine}${rows.length > 0 ? `\n${rows.join('\n')}` : ''}`;
  const slug = channel.toLowerCase().replace(/_/g, '-');

  return {
    channel,
    channelLabel,
    filename: `moaselect-${slug}-bulk-${dateStamp}.csv`,
    rowCount: rows.length,
    csv,
  };
}
