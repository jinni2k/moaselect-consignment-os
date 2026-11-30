import {
  CUSTOM_B2B_KEYWORDS,
  PROHIBITED_ADVERTISING_TERMS,
  PROTECTED_BRAND_TERMS,
  RESTRICTED_CATEGORY_KEYWORDS,
  TITLE_SPAM_PATTERNS,
} from '../constants.js';
import type { ComplianceIssue, ComplianceResult, SupplierItemRaw } from '../types.js';

const KC_NUMBER_PATTERN = /^[A-Z0-9]{2,6}-[A-Z0-9-]{4,24}$/i;

export const BUYER_FORBIDDEN_WHOLESALE_RE =
  /(도매꾹|도매매|오너클랜|온채널|도매토피아|젠트레이드|Open\s*API(?:\(v[\d.]+\))?|공급코드|위탁공급|위탁판매|자사\s*위탁몰|위탁몰|실시간\s*동기화|실시간\s*연동|자동화\s*고객센터|협력공급사)/gi;

export function normalizeBuyerOriginCountry(rawOrigin?: string | null): string {
  const cleaned = String(rawOrigin ?? '').trim();
  if (!cleaned) return '상세페이지 표기';
  if (/대한민국|한국|국산|국내산|^국내(?:[|_\s]|$)/.test(cleaned)) return '대한민국';

  // Domeggook ("수입산_아시아_중국") and Ownerclan ("해외|아시아|중국") return hierarchical codes
  if (cleaned.includes('_') || cleaned.includes('|')) {
    const parts = cleaned
      .split(/[_|]/)
      .map((p) => p.trim())
      .filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && !/^(수입산|해외|기타|아시아|유럽|북미|남미|오세아니아|아프리카)$/.test(last)) {
      return last;
    }
    if (last && last !== '수입산' && last !== '기타') {
      return `해외(${last})`;
    }
    return '해외 수입산';
  }

  return cleaned.replace(/^수입산\s*[:/-]?\s*/i, '').trim() || '상세페이지 표기';
}

export function sanitizeBuyerFacingText(rawText: string): string {
  let cleaned = String(rawText ?? '');
  cleaned = cleaned
    .replace(/도매꾹[·\s/,-]*도매매/gi, '')
    .replace(BUYER_FORBIDDEN_WHOLESALE_RE, '')
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned;
}

const WHOLESALE_MODEL_HYPHEN_RE = /\b[A-Z]{1,5}-\d[A-Z0-9-]{2,}\b/gi;
const WHOLESALE_MODEL_MIXED_RE =
  /\b(?=[A-Za-z0-9+_-]{6,}\b)(?=.*[A-Za-z])(?=.*\d)(?!(?:\d+(?:cm|mm|ml|kg|mg|gb|tb|mb|mah|hz|w|v|l|ea|p|pk|pcs|set|in|inch))\b)[A-Za-z0-9+_-]+\b/gi;

/**
 * Strips raw wholesale/supplier catalog codes (e.g. DD-10685, CHAM5063320, zac6340Gr,
 * UI50QX58, (113545)) from marketplace titles to prevent Coupang from auto-binding our
 * listing to wholesale-clone low-price item-winner catalogs while keeping real specs
 * (24cm, 11mm, A4, 304, 14단, 900ml).
 */
export function stripWholesaleCatalogCodes(rawTitle: string): string {
  const cleaned = String(rawTitle ?? '')
    .replace(/\(\s*\d{4,10}\s*\)/g, ' ')
    .replace(/\[[^\]]{1,24}\]/g, ' ')
    .replace(WHOLESALE_MODEL_HYPHEN_RE, ' ')
    .replace(WHOLESALE_MODEL_MIXED_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || String(rawTitle ?? '').trim();
}

export function sanitizeProductTitle(rawTitle: string): string {
  let cleaned = rawTitle;
  for (const pattern of TITLE_SPAM_PATTERNS) {
    cleaned = cleaned.replace(pattern, ' ');
  }
  // Clean slash-stuffed wholesale SEO spam (e.g. "A/B/C/D/E") while preserving concise phrasing
  const slashParts = cleaned.split('/').map((s) => s.trim()).filter(Boolean);
  if (slashParts.length >= 4) {
    cleaned = slashParts.slice(0, 3).join(' ');
  }
  cleaned = cleaned
    .replace(/[_/|+]{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length > 80) {
    cleaned = cleaned.slice(0, 80).trim();
  }
  return cleaned || rawTitle.trim().slice(0, 80);
}

export function sanitizeDescriptionText(rawDesc: string): string {
  let cleaned = rawDesc;
  for (const term of PROHIBITED_ADVERTISING_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'gi'), '[법정표기 정제됨]');
  }
  return sanitizeBuyerFacingText(cleaned.replace(/\s+\n/g, '\n'));
}

export function generateLegalNotice(item: SupplierItemRaw, cleanTitle: string): string {
  const origin = normalizeBuyerOriginCountry(item.originCountry);
  const kcLine = item.kcCertRequired
    ? `KC 안전인증번호: ${item.kcCertNumber ?? '미확인(판매불가)'}`
    : 'KC 안전인증 대상 여부: 해당없음';
  const dispatchWindow =
    item.avgDispatchDays <= 1.2
      ? '평일 기준 1~2일 이내 출고'
      : `평일 기준 1~${Math.min(5, Math.ceil(item.avgDispatchDays) + 1)}일 이내 출고`;

  return [
    `품명 및 모델명: ${cleanTitle}`,
    kcLine,
    `제조국(원산지): ${origin}`,
    '판매원/제조원: 마켓스탑 (제조원 상세페이지 표기)',
    `배송 안내: 결제 확인 후 ${dispatchWindow} (제주·도서산간 지역 추가 배송비 발생)`,
    `교환·반품 안내: 수령 후 7일 이내 신청 가능. 단순 변심 시 왕복 반품 배송비 ${(item.returnShippingFeeKrw * 2).toLocaleString()}원(편도 ${item.returnShippingFeeKrw.toLocaleString()}원), 상품 불량·오배송 시 판매자 전액 부담.`,
    '소비자 상담 및 A/S 안내: 마켓스탑 고객센터 (주문 채널 1:1 문의 이용)',
  ].join('\n');
}

export function screenCompliance(item: SupplierItemRaw): ComplianceResult {
  const issues: ComplianceIssue[] = [];
  const combinedText = `${item.title} ${item.detailDescription} ${item.keywords.join(' ')} ${item.categoryName}`.toLowerCase();

  if (!item.canUseImage) {
    issues.push({
      severity: 'BLOCK',
      ruleCode: 'IMAGE_RIGHTS_DENIED',
      matchedTerm: 'canUseImage=false',
      message: '공급사가 상세페이지 및 대표이미지 사용을 허용하지 않아 저작권 침해 위험이 있습니다.',
    });
  }

  if (!item.taxInvoiceAvailable) {
    issues.push({
      severity: 'BLOCK',
      ruleCode: 'NO_TAX_INVOICE',
      matchedTerm: 'taxInvoiceAvailable=false',
      message: '매입 세금계산서 발행 불가 공급사로 부가세 매입세액 공제가 불가능합니다.',
    });
  }

  for (const restricted of RESTRICTED_CATEGORY_KEYWORDS) {
    if (combinedText.includes(restricted.toLowerCase())) {
      issues.push({
        severity: 'BLOCK',
        ruleCode: 'RESTRICTED_CATEGORY',
        matchedTerm: restricted,
        message: `취급 불가 또는 법정 제한 품목 키워드("${restricted}")가 감지되었습니다.`,
      });
    }
  }

  for (const b2b of CUSTOM_B2B_KEYWORDS) {
    if (combinedText.includes(b2b.toLowerCase())) {
      issues.push({
        severity: 'BLOCK',
        ruleCode: 'RESTRICTED_CATEGORY',
        matchedTerm: b2b,
        message: `B2B 주문제작·인쇄 판촉 상품("${b2b}")은 낱개 위탁판매 대상에서 자동 제외됩니다.`,
      });
    }
  }

  for (const brand of PROTECTED_BRAND_TERMS) {
    if (combinedText.includes(brand.toLowerCase())) {
      issues.push({
        severity: 'BLOCK',
        ruleCode: 'IP_BRAND_RISK',
        matchedTerm: brand,
        message: `지식재산권·상표권 보호 대상 브랜드("${brand}") 무단 도용 위험이 감지되었습니다.`,
      });
    }
  }

  for (const term of PROHIBITED_ADVERTISING_TERMS) {
    if (combinedText.includes(term.toLowerCase())) {
      issues.push({
        severity: 'BLOCK',
        ruleCode: 'PROHIBITED_CLAIM_WORD',
        matchedTerm: term,
        message: `의료기기법·식품표시광고법 위반 소지 금지어("${term}")가 감지되었습니다.`,
      });
    }
  }

  if (item.kcCertRequired) {
    const validKc = Boolean(item.kcCertNumber && KC_NUMBER_PATTERN.test(item.kcCertNumber.trim()));
    if (!validKc) {
      issues.push({
        severity: 'BLOCK',
        ruleCode: 'KC_CERT_MISSING',
        matchedTerm: item.kcCertNumber ?? 'MISSING',
        message: 'KC 안전인증 필수 카테고리이나 유효한 KC 인증번호가 확인되지 않았습니다.',
      });
    }
  }

  const sanitizedTitle = sanitizeProductTitle(item.title);
  const sanitizedDescription = sanitizeDescriptionText(item.detailDescription);
  const legalNoticeHtml = generateLegalNotice(item, sanitizedTitle);
  const passed = !issues.some((issue) => issue.severity === 'BLOCK');

  return {
    passed,
    issues,
    sanitizedTitle,
    sanitizedDescription,
    legalNoticeHtml,
  };
}
