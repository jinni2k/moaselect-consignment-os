import {
  CUSTOM_B2B_KEYWORDS,
  PROHIBITED_ADVERTISING_TERMS,
  PROTECTED_BRAND_TERMS,
  RESTRICTED_CATEGORY_KEYWORDS,
  TITLE_SPAM_PATTERNS,
} from '../constants.js';
import type { ComplianceIssue, ComplianceResult, SupplierItemRaw } from '../types.js';

const KC_NUMBER_PATTERN = /^[A-Z0-9]{2,6}-[A-Z0-9-]{4,24}$/i;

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
  return cleaned.replace(/\s+\n/g, '\n').trim();
}

export function generateLegalNotice(item: SupplierItemRaw, cleanTitle: string): string {
  const kcLine = item.kcCertRequired
    ? `KC 안전인증번호: ${item.kcCertNumber ?? '미확인(판매불가)'}`
    : 'KC 안전인증 대상 여부: 해당없음';

  return [
    `품명 및 모델명: ${cleanTitle} (공급코드 ${item.supplierItemNo})`,
    kcLine,
    `제조국(원산지): ${item.originCountry}`,
    `공급사/제조원: ${item.supplierName} (도매꾹·도매매 공식 위탁공급)`,
    `배송 안내: 결제 확인 후 평균 ${item.avgDispatchDays}영업일 이내 출고 (제주·도서산간 추가 배송비 ${item.remoteAreaShippingFeeKrw.toLocaleString()}원)`,
    `교환·반품 안내: 수령 후 7일 이내 신청 가능. 단순 변심 시 왕복 반품 배송비 ${(item.returnShippingFeeKrw * 2).toLocaleString()}원(편도 ${item.returnShippingFeeKrw.toLocaleString()}원), 상품 불량·오배송 시 판매자 전액 부담.`,
    '소비자 상담 및 A/S 책임: 모아셀렉트 자동화 고객센터 (1:1 문의 및 24시간 내 자동 응답 지원)',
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
