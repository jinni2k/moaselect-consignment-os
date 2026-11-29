import crypto from 'node:crypto';
import {
  normalizeBuyerOriginCountry,
  sanitizeBuyerFacingText,
  type ChannelListingPlan,
  type SinglePlatformHealthResult,
  type StoreProduct,
} from '../../../shared/src/index.js';

export interface ExtendedSupplierCredentials {
  ownerclanEnabled: boolean;
  ownerclanUserId: string;
  ownerclanApiToken: string;
  onchannelEnabled: boolean;
  onchannelUserId: string;
  onchannelApiKey: string;
  dometopiaEnabled: boolean;
  dometopiaUserId: string;
  dometopiaApiKey: string;
  zentradeEnabled: boolean;
  zentradeUserId: string;
  zentradeApiKey: string;
}

export interface ExtendedChannelCredentials {
  elevenStEnabled: boolean;
  elevenStApiKey: string;
  gmarketAuctionEnabled: boolean;
  esmMasterId: string;
  esmApiKey: string;
  esmSecretKey: string;
  kakaoTalkStoreEnabled: boolean;
  kakaoSellerId: string;
  kakaoApiKey: string;
  lotteOnEnabled: boolean;
  lotteOnSellerId: string;
  lotteOnApiKey: string;
}

export interface ExtendedIntegrationsHealthBundle {
  suppliers: {
    OWNERCLAN: SinglePlatformHealthResult;
    ONCHANNEL: SinglePlatformHealthResult;
    DOMETOPIA: SinglePlatformHealthResult;
    ZENTRADE: SinglePlatformHealthResult;
  };
  channels: {
    ELEVEN_ST: SinglePlatformHealthResult;
    GMARKET_AUCTION: SinglePlatformHealthResult;
    KAKAO_TALKSTORE: SinglePlatformHealthResult;
    LOTTE_ON: SinglePlatformHealthResult;
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function notConnected(enabled: boolean, configured: boolean, message: string): SinglePlatformHealthResult {
  return {
    ok: false,
    state: 'NOT_CONNECTED',
    configured,
    enabled,
    message,
    checkedAt: nowIso(),
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function buildEsmJwtToken(params: {
  masterId: string;
  apiKey: string;
  secretKey: string;
  nowSec?: number;
}): string {
  const iat = params.nowSec ?? Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: params.apiKey,
      sub: params.masterId,
      iat,
      exp: iat + 300,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const sig = crypto
    .createHmac('sha256', params.secretKey)
    .update(signingInput)
    .digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

// =========================================================================
// 4 ADDITIONAL WHOLESALE SUPPLIER HEALTH PROBES
// =========================================================================

export async function checkOwnerclanHealth(params: {
  enabled: boolean;
  userId: string;
  token: string;
}): Promise<SinglePlatformHealthResult> {
  const token = params.token.trim();
  const configured = Boolean(token);
  if (!configured) {
    return notConnected(params.enabled, false, '오너클랜 GraphQL API 토큰 미등록');
  }
  if (!params.enabled) {
    return notConnected(false, true, '오너클랜 토큰은 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    const res = await fetch('https://api.ownerclan.com/v1/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query: 'query { viewer { id } }' }),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let parsed: { data?: { viewer?: { id?: string } }; errors?: Array<{ message?: string }> } = {};
    try {
      parsed = JSON.parse(text) as typeof parsed;
    } catch {
      parsed = {};
    }

    if (res.ok && parsed.data?.viewer?.id && (!parsed.errors || parsed.errors.length === 0)) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: `오너클랜 GraphQL v1 실연동 인증 완료 (계정 ${parsed.data.viewer.id})`,
        checkedAt: nowIso(),
      };
    }

    const errMsg = parsed.errors?.[0]?.message || `HTTP ${res.status}`;
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `오너클랜 GraphQL 인증 실패 (${errMsg}) — 오너클랜 API 센터 토큰 만료·권한 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `오너클랜 API 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

async function checkPartnerWholesaleHost(params: {
  label: string;
  enabled: boolean;
  userId: string;
  apiKey: string;
  probeUrl: string;
}): Promise<SinglePlatformHealthResult> {
  const apiKey = params.apiKey.trim();
  const userId = params.userId.trim();
  const configured = Boolean(apiKey);

  if (!configured) {
    return notConnected(params.enabled, false, `${params.label} API 키 미등록`);
  }
  if (!params.enabled) {
    return notConnected(false, true, `${params.label} API 키는 저장되었으나 연동 사용 스위치가 꺼져 있음`);
  }
  if (!userId) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `${params.label} 회원 ID가 비어 있습니다. 사업자 회원 ID를 함께 입력하세요.`,
      checkedAt: nowIso(),
    };
  }

  try {
    const res = await fetch(params.probeUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(7000),
    });
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message:
        res.status < 500
          ? `${params.label} 계정(${userId})·API 키 저장 완료 (파트너사 고정 IP 35.212.218.148 화이트리스트 승인 후 실조회·발주 활성화)`
          : `${params.label} 호스트 응답 지연 (HTTP ${res.status})`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `${params.label} 계정·키 저장됨 (엔드포인트 접속 확인 지연: ${err instanceof Error ? err.message : String(err)})`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkOnchannelHealth(params: {
  enabled: boolean;
  userId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  return checkPartnerWholesaleHost({
    label: '온채널',
    enabled: params.enabled,
    userId: params.userId,
    apiKey: params.apiKey,
    probeUrl: 'https://www.onch3.co.kr/',
  });
}

export async function checkDometopiaHealth(params: {
  enabled: boolean;
  userId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  return checkPartnerWholesaleHost({
    label: '도매토피아',
    enabled: params.enabled,
    userId: params.userId,
    apiKey: params.apiKey,
    probeUrl: 'https://www.dometopia.com/',
  });
}

export async function checkZentradeHealth(params: {
  enabled: boolean;
  userId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  return checkPartnerWholesaleHost({
    label: '젠트레이드',
    enabled: params.enabled,
    userId: params.userId,
    apiKey: params.apiKey,
    probeUrl: 'https://www.zentrade.co.kr/',
  });
}

// =========================================================================
// 4 ADDITIONAL SALES CHANNEL HEALTH PROBES
// =========================================================================

export async function checkElevenStHealth(params: {
  enabled: boolean;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  const apiKey = params.apiKey.trim();
  const configured = Boolean(apiKey);
  if (!configured) {
    return notConnected(params.enabled, false, '11번가 Open API Key 미등록');
  }
  if (!params.enabled) {
    return notConnected(false, true, '11번가 Open API Key는 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    // /rest/areaservice/outboundarea strictly validates seller openapikey (unlike public /cateservice/category)
    const res = await fetch('https://api.11st.co.kr/rest/areaservice/outboundarea', {
      method: 'GET',
      headers: {
        openapikey: apiKey,
        Accept: 'application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });
    const rawBuf = await res.arrayBuffer();
    const body = new TextDecoder('euc-kr').decode(rawBuf);
    const authErrMatch = body.match(/<resultMessage>([^<]+)<\/resultMessage>/i);
    const isAuthFail =
      !res.ok ||
      /<AuthMessage>/i.test(body) ||
      Boolean(authErrMatch) ||
      !/inOutAddress|addrSeq|outbound/i.test(body);

    if (res.ok && !isAuthFail) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: '11번가 Open API 실연동 인증 완료 (판매자 출고지 조회 정상)',
        checkedAt: nowIso(),
      };
    }

    const detail = authErrMatch?.[1]?.trim() || `HTTP ${res.status}`;
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `11번가 Open API 인증 실패 (${detail}) — 셀러오피스 Open API 키 및 허용 IP 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `11번가 Open API 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkEsmHealth(params: {
  enabled: boolean;
  masterId: string;
  apiKey: string;
  secretKey: string;
}): Promise<SinglePlatformHealthResult> {
  const masterId = params.masterId.trim();
  const apiKey = params.apiKey.trim();
  const secretKey = params.secretKey.trim();
  const configured = Boolean(apiKey && secretKey);

  if (!configured || !masterId) {
    return notConnected(
      params.enabled,
      configured,
      'G마켓·옥션 ESM+ 2.0 Master ID 및 API Key/Secret 미등록',
    );
  }
  if (!params.enabled) {
    return notConnected(false, true, 'ESM+ 키는 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    const jwt = buildEsmJwtToken({ masterId, apiKey, secretKey });
    const res = await fetch('https://sa2.esmplus.com/item/v1/categories', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: `G마켓·옥션 ESM+ 2.0 JWT 인증 성공 (Master ID ${masterId})`,
        checkedAt: nowIso(),
      };
    }
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `G마켓·옥션 ESM+ 2.0 인증 실패 (HTTP ${res.status}) — ESM+ 계정 연동 승인 및 Secret Key 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `G마켓·옥션 ESM+ 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkKakaoTalkStoreHealth(params: {
  enabled: boolean;
  sellerId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  const sellerId = params.sellerId.trim();
  const apiKey = params.apiKey.trim();
  const configured = Boolean(apiKey);

  if (!configured || !sellerId) {
    return notConnected(
      params.enabled,
      configured,
      '카카오톡 쇼핑하기 판매자 ID 및 API Key 미등록',
    );
  }
  if (!params.enabled) {
    return notConnected(false, true, '톡스토어 키는 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    const res = await fetch('https://api-store-sell.kakao.com/v1/categories', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: `카카오톡 쇼핑하기 Open API 실연동 인증 완료 (판매자 ${sellerId})`,
        checkedAt: nowIso(),
      };
    }
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `카카오톡 쇼핑하기 API 인증 실패 (HTTP ${res.status}) — 카카오 비즈니스 앱 키·권한 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `카카오톡 쇼핑하기 API 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkLotteOnHealth(params: {
  enabled: boolean;
  sellerId: string;
  apiKey: string;
}): Promise<SinglePlatformHealthResult> {
  const sellerId = params.sellerId.trim();
  const apiKey = params.apiKey.trim();
  const configured = Boolean(apiKey);

  if (!configured || !sellerId) {
    return notConnected(params.enabled, configured, '롯데온 거래처코드(Seller ID) 및 Open API Key 미등록');
  }
  if (!params.enabled) {
    return notConnected(false, true, '롯데온 키는 저장되었으나 연동 사용 스위치가 꺼져 있음');
  }

  try {
    const res = await fetch('https://openapi.lotteon.com/v1/openapi/common/v1/code/list', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ codeGroupId: 'DV_CO_CD' }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      return {
        ok: true,
        state: 'LIVE_CONNECTED',
        configured: true,
        enabled: true,
        message: `롯데온 Open API 실연동 인증 완료 (거래처 ${sellerId})`,
        checkedAt: nowIso(),
      };
    }
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `롯데온 Open API 인증 실패 (HTTP ${res.status}) — 롯데온 스토어센터 API 키·IP 승인 확인 필요`,
      checkedAt: nowIso(),
    };
  } catch (err) {
    return {
      ok: false,
      state: 'CONFIGURED_UNVERIFIED',
      configured: true,
      enabled: true,
      message: `롯데온 Open API 연결 오류: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt: nowIso(),
    };
  }
}

export async function checkAllExtendedPlatformsHealth(
  supplierCreds: ExtendedSupplierCredentials,
  channelCreds: ExtendedChannelCredentials,
): Promise<ExtendedIntegrationsHealthBundle> {
  const [ownerclan, onchannel, dometopia, zentrade, elevenSt, esm, kakao, lotteOn] =
    await Promise.all([
      checkOwnerclanHealth({
        enabled: supplierCreds.ownerclanEnabled,
        userId: supplierCreds.ownerclanUserId,
        token: supplierCreds.ownerclanApiToken,
      }),
      checkOnchannelHealth({
        enabled: supplierCreds.onchannelEnabled,
        userId: supplierCreds.onchannelUserId,
        apiKey: supplierCreds.onchannelApiKey,
      }),
      checkDometopiaHealth({
        enabled: supplierCreds.dometopiaEnabled,
        userId: supplierCreds.dometopiaUserId,
        apiKey: supplierCreds.dometopiaApiKey,
      }),
      checkZentradeHealth({
        enabled: supplierCreds.zentradeEnabled,
        userId: supplierCreds.zentradeUserId,
        apiKey: supplierCreds.zentradeApiKey,
      }),
      checkElevenStHealth({
        enabled: channelCreds.elevenStEnabled,
        apiKey: channelCreds.elevenStApiKey,
      }),
      checkEsmHealth({
        enabled: channelCreds.gmarketAuctionEnabled,
        masterId: channelCreds.esmMasterId,
        apiKey: channelCreds.esmApiKey,
        secretKey: channelCreds.esmSecretKey,
      }),
      checkKakaoTalkStoreHealth({
        enabled: channelCreds.kakaoTalkStoreEnabled,
        sellerId: channelCreds.kakaoSellerId,
        apiKey: channelCreds.kakaoApiKey,
      }),
      checkLotteOnHealth({
        enabled: channelCreds.lotteOnEnabled,
        sellerId: channelCreds.lotteOnSellerId,
        apiKey: channelCreds.lotteOnApiKey,
      }),
    ]);

  return {
    suppliers: {
      OWNERCLAN: ownerclan,
      ONCHANNEL: onchannel,
      DOMETOPIA: dometopia,
      ZENTRADE: zentrade,
    },
    channels: {
      ELEVEN_ST: elevenSt,
      GMARKET_AUCTION: esm,
      KAKAO_TALKSTORE: kakao,
      LOTTE_ON: lotteOn,
    },
  };
}

// =========================================================================
// STANDARD MARKETPLACE LISTING PAYLOAD BUILDERS (BUYER-SAFE, ZERO WHOLESALE LEAKS)
// =========================================================================

export function buildElevenStProductXml(
  product: StoreProduct,
  plan: ChannelListingPlan,
): string {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 50);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  const detailBody = product.detailHtml || sanitizeBuyerFacingText(product.description);
  const price = Math.round(plan.recommendedSellingPriceKrw / 10) * 10;

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Product>',
    `  <selMthdCd>01</selMthdCd>`,
    `  <dispCtgrNo>${escapeXml(plan.displayCategoryCode || '1001312')}</dispCtgrNo>`,
    `  <prdNm>${escapeXml(cleanTitle)}</prdNm>`,
    `  <sellerPrdCd>${escapeXml(product.catalogCode.replace(/\s+/g, ''))}</sellerPrdCd>`,
    `  <prdStatCd>01</prdStatCd>`,
    `  <minorSelCnYn>Y</minorSelCnYn>`,
    `  <prdImage01>${escapeXml(product.thumbnailUrl)}</prdImage01>`,
    `  <htmlDetail><![CDATA[${detailBody}]]></htmlDetail>`,
    `  <selPrc>${price}</selPrc>`,
    `  <prdSelQty>${Math.max(1, product.stockQty)}</prdSelQty>`,
    `  <dlvCstInstBasiCd>${plan.customerShippingFeeKrw === 0 ? '01' : '02'}</dlvCstInstBasiCd>`,
    `  <dlvCst1>${plan.customerShippingFeeKrw}</dlvCst1>`,
    `  <rtngdDlvCst>${product.returnShippingFeeKrw}</rtngdDlvCst>`,
    `  <exchDlvCst>${product.returnShippingFeeKrw * 2}</exchDlvCst>`,
    `  <orgnNmVal>${escapeXml(cleanOrigin)}</orgnNmVal>`,
    `  <selStatCd>104</selStatCd>`, // 104 = 판매중지(비공개 대기) 기본 안전값
    '</Product>',
  ].join('\n');
}

export function buildEsmProductPayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  masterId: string,
): Record<string, unknown> {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 50);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  return {
    masterId,
    itemBasicInfo: {
      goodsName: cleanTitle,
      sellerManagementCode: product.catalogCode.replace(/\s+/g, ''),
      categoryCode: plan.displayCategoryCode,
      sellingPrice: Math.round(plan.recommendedSellingPriceKrw / 10) * 10,
      stockQuantity: Math.max(1, product.stockQty),
      origin: cleanOrigin,
      displayStatus: 'STOP_SELLING',
    },
    shippingInfo: {
      feeType: plan.customerShippingFeeKrw === 0 ? 'FREE' : 'PAID',
      shippingFee: plan.customerShippingFeeKrw,
      returnFee: product.returnShippingFeeKrw,
      jejuExtraFee: product.remoteAreaShippingFeeKrw,
    },
    media: {
      mainImageUrl: product.thumbnailUrl,
      detailHtml: product.detailHtml || sanitizeBuyerFacingText(product.description),
    },
  };
}

export function buildKakaoTalkStorePayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  sellerId: string,
): Record<string, unknown> {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 100);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  return {
    sellerId,
    name: cleanTitle,
    sellerProductCode: product.catalogCode.replace(/\s+/g, ''),
    categoryId: plan.displayCategoryCode,
    status: 'SUSPENDED',
    price: Math.round(plan.recommendedSellingPriceKrw / 10) * 10,
    stockQuantity: Math.max(1, product.stockQty),
    originArea: cleanOrigin,
    deliveryFee: plan.customerShippingFeeKrw,
    returnDeliveryFee: product.returnShippingFeeKrw,
    representativeImageUrl: product.thumbnailUrl,
    detailHtml: product.detailHtml || sanitizeBuyerFacingText(product.description),
  };
}

export function buildLotteOnProductPayload(
  product: StoreProduct,
  plan: ChannelListingPlan,
  sellerId: string,
): Record<string, unknown> {
  const cleanTitle = sanitizeBuyerFacingText(product.title).slice(0, 100);
  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  return {
    trNo: sellerId,
    spdNm: cleanTitle,
    epdNo: product.catalogCode.replace(/\s+/g, ''),
    scatNo: plan.displayCategoryCode,
    slStatCd: 'SOUT', // 판매중지(비공개 대기) 기본 안전값
    slPrc: Math.round(plan.recommendedSellingPriceKrw / 10) * 10,
    stkQty: Math.max(1, product.stockQty),
    orgplNm: cleanOrigin,
    dvCst: plan.customerShippingFeeKrw,
    rtrvDvCst: product.returnShippingFeeKrw,
    imgUrl: product.thumbnailUrl,
    epnCnts: product.detailHtml || sanitizeBuyerFacingText(product.description),
  };
}
