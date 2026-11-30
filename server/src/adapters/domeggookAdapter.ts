import crypto from 'node:crypto';
import {
  buildDomeggookSetLoginParams,
  checkDomeggookOpenApiHealth,
  fetchDomeggookMyAsset,
  fetchLiveDomeggookApiItem,
  fetchLiveDomemeItem,
  searchLiveDomeggookApiItems,
  searchLiveDomemePublicItems,
  type AdapterMode,
  type DomeggookAssetResult,
  type DomeggookMarket,
  type OrderRecord,
  type SupplierItemRaw,
} from '../../../shared/src/index.js';
import { createInitialSandboxCatalog } from './sandboxCatalog.js';

export interface DomeggookCredentials {
  mode: AdapterMode;
  endpoint: string;
  market: DomeggookMarket;
  apiKey: string;
  userId: string;
  userPw: string;
}

export interface SupplierOrderDispatchResult {
  supplierOrderNo: string;
  chargedEmoneyKrw: number;
  alreadyDispatched: boolean;
  rawStatus: string;
}

export interface SupplierTrackingInfo {
  supplierOrderNo: string;
  status: 'PREPARING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
  courierName: string | null;
  trackingNumber: string | null;
  updatedAt: string;
}

interface SandboxOrderState {
  supplierOrderNo: string;
  idempotencyKey: string;
  status: 'PREPARING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
  courierName: string | null;
  trackingNumber: string | null;
  pollCount: number;
  createdAt: string;
}

const COURIERS = ['CJ대한통운', '한진택배', '롯데택배', '우체국택배'] as const;

function sanitizePipeField(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildDomeggookSetOrderParams(
  creds: Pick<DomeggookCredentials, 'apiKey' | 'userId' | 'market'>,
  sId: string,
  order: OrderRecord,
  options?: {
    hasOptionsByItemNo?: Record<string, boolean>;
  },
): URLSearchParams {
  const body = new URLSearchParams();
  body.set('ver', '4.3');
  body.set('mode', 'setOrder');
  body.set('aid', creds.apiKey);
  body.set('id', creds.userId);
  body.set('sId', sId);
  body.set('market', creds.market);
  body.set('receipt', '1');
  body.set('ie', 'utf-8');
  body.set('oe', 'utf-8');
  body.set('om', 'json');

  // Official Domeggook setOrder v4.3 pipe-delimited deliinfo format:
  // 수령인이름|이메일|우편번호|기본주소|상세주소|휴대폰번호|전화번호|배송지(상호)명
  const customerName = sanitizePipeField(order.customerName);
  const phone = sanitizePipeField(order.customerPhone);
  const memo = sanitizePipeField(order.deliveryMemo);
  const deliinfo = [
    customerName,
    sanitizePipeField(order.customerEmail),
    sanitizePipeField(order.postalCode),
    sanitizePipeField(order.address),
    sanitizePipeField(order.addressDetail),
    phone,
    phone,
    customerName,
  ].join('|');
  body.set('deliinfo', deliinfo);

  // Official Domeggook setOrder v4.3 item[{itemNo}] format:
  // {market}||{hasOption:P|N}||{optionCode}|{qty}||{sellerMsg}||{deliveryMemo}
  // IMPORTANT: On multi-option items, option #1 has code "00" and MUST send P||00 (not N||00).
  for (const line of order.items) {
    const itemNo = line.supplierItemNo.replace(/\D/g, '') || line.supplierItemNo;
    const rawOpt = sanitizePipeField(line.optionCode);
    const isSyntheticSingle = !rawOpt || /^DM-\d+-STD$/i.test(rawOpt) || /^STD$/i.test(rawOpt);
    const explicitHasOpt = options?.hasOptionsByItemNo?.[itemNo];
    const hasOptions = typeof explicitHasOpt === 'boolean' ? explicitHasOpt : !isSyntheticSingle;
    const hasOptFlag = hasOptions ? 'P' : 'N';
    const optCode = hasOptions ? (isSyntheticSingle ? '00' : rawOpt) : '00';
    body.set(
      `item[${itemNo}]`,
      `${creds.market}||${hasOptFlag}||${optCode}|${line.quantity}||||${memo}`,
    );
  }

  return body;
}

export function parseDomeggookSetOrderResponse(json: Record<string, unknown>): {
  supplierOrderNo: string;
} {
  if ('errors' in json && json.errors && typeof json.errors === 'object') {
    const errObj = json.errors as Record<string, unknown>;
    const code = String(errObj.dcode ?? errObj.code ?? '');
    const msg = String(errObj.dmessage ?? errObj.message ?? JSON.stringify(json.errors));
    throw new Error(`도매꾹 setOrder 실패 (${code}): ${msg}`);
  }

  const root = (json.domeggook ?? json) as Record<string, unknown>;
  const itemsRaw = root.items;
  const firstItem = (
    Array.isArray(itemsRaw) ? itemsRaw[0] : itemsRaw && typeof itemsRaw === 'object' ? itemsRaw : null
  ) as Record<string, unknown> | null;
  const ordersRaw = root.orders;
  const firstOrder = (
    Array.isArray(ordersRaw) ? ordersRaw[0] : ordersRaw && typeof ordersRaw === 'object' ? ordersRaw : null
  ) as Record<string, unknown> | null;

  const candidates = [
    root.orderNo,
    root.no,
    root.uid,
    firstItem?.orderNo,
    firstItem?.orderUid,
    firstItem?.no,
    firstOrder?.orderNo,
    firstOrder?.no,
  ];
  for (const cand of candidates) {
    const s = cand !== undefined && cand !== null ? String(cand).trim() : '';
    if (s && s !== '0') {
      return { supplierOrderNo: s };
    }
  }
  throw new Error(`도매꾹 setOrder 응답에서 주문번호를 확인하지 못했습니다: ${JSON.stringify(json).slice(0, 240)}`);
}

export function parseDomeggookOrderViewResponse(
  data: Record<string, unknown>,
  supplierOrderNo: string,
): SupplierTrackingInfo {
  const root = (data.domeggook ?? data) as Record<string, unknown>;
  const itemsRaw = root.items;
  const itemObj = (
    Array.isArray(itemsRaw) ? itemsRaw[0] : itemsRaw && typeof itemsRaw === 'object' ? itemsRaw : {}
  ) as Record<string, unknown>;
  const deli = ((itemObj.deli ?? root.deli ?? {}) as Record<string, unknown>);

  const pickStr = (...vals: unknown[]): string | null => {
    for (const v of vals) {
      if (typeof v === 'string' && v.trim()) return v.trim();
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) return String(v);
    }
    return null;
  };

  const tracking = pickStr(
    deli.invoice,
    deli.invoiceNo,
    deli.trackingNo,
    itemObj.deliInvoice,
    itemObj.invoice,
    itemObj.trackingNo,
    root.invoice,
    root.trackingNo,
  );
  const courier = pickStr(
    deli.company,
    deli.courierName,
    deli.name,
    itemObj.deliCompany,
    itemObj.courierName,
    root.courierName,
  );

  const statusMode = String(itemObj.statusMode ?? root.statusMode ?? '').trim().toUpperCase();
  const rawStatus = String(itemObj.status ?? root.status ?? deli.status ?? 'PREPARING');

  let status: SupplierTrackingInfo['status'] = 'PREPARING';
  if (statusMode === 'DENYBUY' || statusMode === 'DENYSELL' || statusMode === 'WAITDENY' || /취소|CANCEL/i.test(rawStatus)) {
    status = 'CANCELLED';
  } else if (statusMode === 'WAITRCPT' || /DELIVERED|배송완료|구매확정/i.test(rawStatus)) {
    status = 'DELIVERED';
  } else if (statusMode === 'WAITOK' || /SHIPPED|배송중/i.test(rawStatus) || Boolean(tracking)) {
    status = tracking ? 'SHIPPED' : 'PREPARING';
  }

  return {
    supplierOrderNo,
    status,
    courierName: courier,
    trackingNumber: tracking,
    updatedAt: new Date().toISOString(),
  };
}

export function parseDomeggookItemNo(input: string): string | null {
  const trimmed = input.trim();
  if (/^\d{5,12}$/.test(trimmed)) {
    return trimmed;
  }
  const urlMatch = trimmed.match(/(?:domeggook\.com\/(?:item\/item\.php\?no=|sc\/|)|no=)(\d{5,12})/i);
  return urlMatch?.[1] ?? null;
}

export class DomeggookAdapter {
  private sandboxItems = new Map<string, SupplierItemRaw>();
  private phantomStockoutItems = new Set<string>();
  private sandboxOrdersByIdempotency = new Map<string, SandboxOrderState>();
  private sandboxOrdersByNo = new Map<string, SandboxOrderState>();
  private cachedSessionId: string | null = null;

  constructor() {
    for (const item of createInitialSandboxCatalog()) {
      this.sandboxItems.set(item.supplierItemNo, structuredClone(item));
    }
  }

  public getSandboxItemCount(): number {
    return this.sandboxItems.size;
  }

  public isPhantomStockoutArmed(supplierItemNo: string): boolean {
    return this.phantomStockoutItems.has(supplierItemNo);
  }

  public applyMarketShock(params: {
    supplierItemNo: string;
    action: 'PRICE_HIKE' | 'OUT_OF_STOCK' | 'RESTOCK' | 'SHIPPING_HIKE' | 'PHANTOM_STOCKOUT';
    value?: number;
  }): SupplierItemRaw | null {
    const item = this.sandboxItems.get(params.supplierItemNo);
    if (!item) {
      return null;
    }
    const updated: SupplierItemRaw = structuredClone(item);
    switch (params.action) {
      case 'PRICE_HIKE': {
        const multiplier = params.value && params.value > 1 ? params.value : 1.38;
        updated.supplyPriceKrw = Math.round((updated.supplyPriceKrw * multiplier) / 100) * 100;
        break;
      }
      case 'SHIPPING_HIKE': {
        updated.supplierShippingFeeKrw =
          params.value && params.value >= 0 ? Math.round(params.value) : 6500;
        break;
      }
      case 'OUT_OF_STOCK': {
        this.phantomStockoutItems.delete(params.supplierItemNo);
        updated.stockQty = 0;
        updated.options = updated.options.map((o) => ({ ...o, stockQty: 0, active: false }));
        break;
      }
      case 'PHANTOM_STOCKOUT': {
        // Simulates supplier warehouse failing to update online stock: online still shows stock,
        // but dispatch API fails due to supplier-side inventory management error!
        this.phantomStockoutItems.add(params.supplierItemNo);
        break;
      }
      case 'RESTOCK': {
        this.phantomStockoutItems.delete(params.supplierItemNo);
        const qty = params.value && params.value > 0 ? Math.round(params.value) : 120;
        updated.stockQty = qty;
        updated.options = updated.options.map((o) => ({
          ...o,
          stockQty: Math.max(20, Math.floor(qty / Math.max(1, updated.options.length))),
          active: true,
        }));
        break;
      }
    }
    updated.fetchedAt = new Date().toISOString();
    this.sandboxItems.set(updated.supplierItemNo, updated);
    return structuredClone(updated);
  }

  public async healthCheck(
    creds: DomeggookCredentials,
  ): Promise<{ ok: boolean; mode: AdapterMode; message: string }> {
    if (creds.mode === 'SANDBOX' || !creds.apiKey.trim()) {
      return {
        ok: true,
        mode: 'SANDBOX',
        message: `도매꾹·도매매 시뮬레이터 정상 가동 중 (${this.sandboxItems.size}개 도매 상품 DB 연동)`,
      };
    }

    const res = await checkDomeggookOpenApiHealth({
      apiKey: creds.apiKey,
      endpoint: creds.endpoint,
      market: creds.market,
    });
    return { ok: res.ok, mode: 'LIVE', message: res.message };
  }

  public async fetchMyAsset(
    creds: DomeggookCredentials,
    sandboxBalanceKrw = 0,
  ): Promise<DomeggookAssetResult> {
    const checkedAt = new Date().toISOString();
    if (creds.mode === 'SANDBOX') {
      return {
        ok: true,
        source: 'SANDBOX',
        emoneyTotalKrw: sandboxBalanceKrw,
        emoneyCashKrw: sandboxBalanceKrw,
        emoneyCardKrw: 0,
        pointKrw: 0,
        checkedAt,
        message: `샌드박스 모의 예치금 잔액 ${sandboxBalanceKrw.toLocaleString()}원`,
      };
    }

    const first = await fetchDomeggookMyAsset({
      apiKey: creds.apiKey,
      userId: creds.userId,
      userPw: creds.userPw,
      endpoint: creds.endpoint,
      sessionId: this.cachedSessionId,
    });

    if (first.ok && first.sessionId) {
      this.cachedSessionId = first.sessionId;
      return first;
    }

    // If a previously cached session expired, clear it and retry once cleanly
    if (!first.ok && !first.pendingPrivateApiApproval && this.cachedSessionId) {
      this.cachedSessionId = null;
      const retry = await fetchDomeggookMyAsset({
        apiKey: creds.apiKey,
        userId: creds.userId,
        userPw: creds.userPw,
        endpoint: creds.endpoint,
        sessionId: null,
      });
      if (retry.ok && retry.sessionId) {
        this.cachedSessionId = retry.sessionId;
      }
      return retry;
    }

    return first;
  }

  public async searchItems(
    creds: DomeggookCredentials,
    query: { keyword?: string; categoryCode?: string; itemNo?: string; limit?: number },
  ): Promise<SupplierItemRaw[]> {
    const limit = query.limit ?? 30;

    if (creds.mode === 'LIVE' && creds.apiKey.trim()) {
      return this.searchItemsLive(creds, query, limit);
    }

    // If user requests a specific Domeggook/Domeme URL/number or keyword starting with "live:",
    // attempt REAL live Domeme public catalog sourcing first!
    if (query.itemNo) {
      const parsed = parseDomeggookItemNo(query.itemNo) ?? query.itemNo.trim();
      const exact = this.sandboxItems.get(parsed);
      if (exact) {
        return [structuredClone(exact)];
      }
      const realLive = await fetchLiveDomemeItem(parsed);
      if (realLive) {
        this.sandboxItems.set(realLive.supplierItemNo, realLive);
        return [structuredClone(realLive)];
      }
      const generated = this.synthesizeItemFromNumber(parsed);
      this.sandboxItems.set(generated.supplierItemNo, generated);
      return [structuredClone(generated)];
    }

    if (query.keyword?.trim().toLowerCase().startsWith('live:')) {
      const liveKw = query.keyword.trim().slice(5).trim() || '노트북거치대';
      const liveItems = await searchLiveDomemePublicItems({
        keyword: liveKw,
        limit: Math.min(limit, 10),
      });
      for (const item of liveItems) {
        this.sandboxItems.set(item.supplierItemNo, item);
      }
      return liveItems;
    }

    let items = Array.from(this.sandboxItems.values());

    if (query.categoryCode) {
      items = items.filter(
        (i) =>
          i.categoryCode.startsWith(query.categoryCode!) ||
          i.categoryName.includes(query.categoryCode!),
      );
    }

    if (query.keyword?.trim()) {
      const kw = query.keyword.trim().toLowerCase();
      items = items.filter(
        (i) =>
          i.title.toLowerCase().includes(kw) ||
          i.categoryName.toLowerCase().includes(kw) ||
          i.keywords.some((k) => k.toLowerCase().includes(kw)) ||
          i.supplierItemNo.includes(kw),
      );
    }

    return items.slice(0, limit).map((i) => structuredClone(i));
  }

  public async fetchItemDetail(
    creds: DomeggookCredentials,
    supplierItemNo: string,
  ): Promise<SupplierItemRaw | null> {
    if (creds.mode === 'LIVE' && creds.apiKey.trim()) {
      return this.fetchItemViewLive(creds, supplierItemNo);
    }
    const found = this.sandboxItems.get(supplierItemNo);
    return found ? structuredClone(found) : null;
  }

  public async placeConsignmentOrder(
    creds: DomeggookCredentials,
    params: {
      idempotencyKey: string;
      order: OrderRecord;
      hasOptionsByItemNo?: Record<string, boolean>;
    },
  ): Promise<SupplierOrderDispatchResult> {
    const existing = this.sandboxOrdersByIdempotency.get(params.idempotencyKey);
    if (existing) {
      return {
        supplierOrderNo: existing.supplierOrderNo,
        chargedEmoneyKrw: 0,
        alreadyDispatched: true,
        rawStatus: existing.status,
      };
    }

    const totalSupplierCharge =
      params.order.supplySubtotalKrw +
      params.order.supplierShippingFeeKrw +
      (params.order.isRemoteArea ? params.order.remoteAreaSurchargeKrw : 0);

    if (creds.mode === 'LIVE' && creds.apiKey.trim() && creds.userId.trim()) {
      const submitSetOrder = async (sId: string): Promise<Record<string, unknown>> => {
        const body = buildDomeggookSetOrderParams(creds, sId, params.order, {
          hasOptionsByItemNo: params.hasOptionsByItemNo,
        });
        const res = await fetch(creds.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          signal: AbortSignal.timeout(10000),
        });
        return (await res.json()) as Record<string, unknown>;
      };

      const hadCached = Boolean(this.cachedSessionId);
      const sId = await this.ensureLiveSession(creds);
      let json = await submitSetOrder(sId);

      // If a cached session expired, refresh sId once and retry cleanly
      if (hadCached && 'errors' in json && json.errors && typeof json.errors === 'object') {
        const errText = JSON.stringify(json.errors);
        if (/session|login|로그인|세션/i.test(errText) && !/403|FORBIDDEN|호출 권한/i.test(errText)) {
          this.cachedSessionId = null;
          const freshSid = await this.ensureLiveSession(creds);
          json = await submitSetOrder(freshSid);
        }
      }

      const parsed = parseDomeggookSetOrderResponse(json);
      return {
        supplierOrderNo: parsed.supplierOrderNo,
        chargedEmoneyKrw: totalSupplierCharge,
        alreadyDispatched: false,
        rawStatus: 'PREPARING',
      };
    }

    // SANDBOX dispatch: deduct sandbox stock & register order state
    for (const line of params.order.items) {
      const item = this.sandboxItems.get(line.supplierItemNo);
      if (item) {
        item.stockQty = Math.max(0, item.stockQty - line.quantity);
        for (const opt of item.options) {
          if (opt.optionCode === line.optionCode) {
            opt.stockQty = Math.max(0, opt.stockQty - line.quantity);
          }
        }
      }
    }

    const hash = crypto
      .createHash('sha256')
      .update(params.idempotencyKey)
      .digest('hex')
      .slice(0, 8)
      .toUpperCase();
    const supplierOrderNo = `DG-${new Date().getFullYear()}-${hash}`;

    const state: SandboxOrderState = {
      supplierOrderNo,
      idempotencyKey: params.idempotencyKey,
      status: 'PREPARING',
      courierName: null,
      trackingNumber: null,
      pollCount: 0,
      createdAt: new Date().toISOString(),
    };

    this.sandboxOrdersByIdempotency.set(params.idempotencyKey, state);
    this.sandboxOrdersByNo.set(supplierOrderNo, state);

    return {
      supplierOrderNo,
      chargedEmoneyKrw: totalSupplierCharge,
      alreadyDispatched: false,
      rawStatus: 'PREPARING',
    };
  }

  public async pollOrderTracking(
    creds: DomeggookCredentials,
    supplierOrderNo: string,
    advanceSimulation = true,
  ): Promise<SupplierTrackingInfo> {
    if (creds.mode === 'LIVE' && creds.apiKey.trim() && creds.userId.trim()) {
      const queryOrderView = async (sId: string): Promise<Record<string, unknown>> => {
        const url = new URL(creds.endpoint);
        url.searchParams.set('ver', '4.1');
        url.searchParams.set('mode', 'getOrderView');
        url.searchParams.set('aid', creds.apiKey);
        url.searchParams.set('id', creds.userId);
        url.searchParams.set('sId', sId);
        url.searchParams.set('for', 'buy');
        url.searchParams.set('no', supplierOrderNo.replace(/\D/g, '') || supplierOrderNo);
        url.searchParams.set('om', 'json');
        const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
        return (await res.json()) as Record<string, unknown>;
      };

      const hadCached = Boolean(this.cachedSessionId);
      const sId = await this.ensureLiveSession(creds);
      let data = await queryOrderView(sId);
      if (hadCached && 'errors' in data && data.errors && typeof data.errors === 'object') {
        const errText = JSON.stringify(data.errors);
        if (/session|login|로그인|세션/i.test(errText)) {
          this.cachedSessionId = null;
          const freshSid = await this.ensureLiveSession(creds);
          data = await queryOrderView(freshSid);
        }
      }
      return parseDomeggookOrderViewResponse(data, supplierOrderNo);
    }

    let state = this.sandboxOrdersByNo.get(supplierOrderNo);
    if (!state) {
      state = {
        supplierOrderNo,
        idempotencyKey: supplierOrderNo,
        status: 'PREPARING',
        courierName: null,
        trackingNumber: null,
        pollCount: 0,
        createdAt: new Date().toISOString(),
      };
      this.sandboxOrdersByNo.set(supplierOrderNo, state);
    }

    if (advanceSimulation && state.status !== 'CANCELLED') {
      state.pollCount += 1;
      if (state.status === 'PREPARING' && state.pollCount >= 1) {
        const numericSeed =
          Math.abs(
            supplierOrderNo
              .split('')
              .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 1000000000, 7),
          ) + 600000000000;
        state.courierName = COURIERS[numericSeed % COURIERS.length] ?? 'CJ대한통운';
        state.trackingNumber = String(numericSeed).slice(0, 12);
        state.status = 'SHIPPED';
      } else if (state.status === 'SHIPPED' && state.pollCount >= 2) {
        state.status = 'DELIVERED';
      }
    }

    return {
      supplierOrderNo,
      status: state.status,
      courierName: state.courierName,
      trackingNumber: state.trackingNumber,
      updatedAt: new Date().toISOString(),
    };
  }

  public async cancelSupplierOrder(supplierOrderNo: string): Promise<{ cancelled: boolean; message: string }> {
    const state = this.sandboxOrdersByNo.get(supplierOrderNo);
    if (state) {
      if (state.status === 'SHIPPED' || state.status === 'DELIVERED') {
        return { cancelled: false, message: '이미 송장이 등록되어 단순 취소 불가(반품 전환 필요)' };
      }
      state.status = 'CANCELLED';
    }
    return { cancelled: true, message: `공급사 발주(${supplierOrderNo}) 취소 완료 및 예치금 환원` };
  }

  public async submitSupplierClaim(params: {
    supplierOrderNo: string | null;
    reason: string;
    detail: string;
  }): Promise<{ supplierClaimRef: string }> {
    const ref = `DG-CLM-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    return { supplierClaimRef: ref };
  }

  private async ensureLiveSession(creds: DomeggookCredentials): Promise<string> {
    if (this.cachedSessionId) {
      return this.cachedSessionId;
    }
    const body = buildDomeggookSetLoginParams({
      apiKey: creds.apiKey,
      userId: creds.userId,
      userPw: creds.userPw,
    });
    const res = await fetch(creds.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as Record<string, unknown>;
    if ('errors' in data && data.errors && typeof data.errors === 'object') {
      const err = data.errors as Record<string, unknown>;
      const dcode = String(err.dcode ?? err.code ?? '');
      const dmsg = String(err.dmessage ?? err.message ?? '권한 없음');
      throw new Error(`도매꾹 Private API 세션 발급 실패 (${dcode}: ${dmsg})`);
    }
    const root = (data.domeggook ?? data) as Record<string, unknown>;
    const sId = typeof root.sId === 'string' ? root.sId : null;
    if (!sId) {
      throw new Error('도매꾹 setLogin 세션 발급 실패');
    }
    this.cachedSessionId = sId;
    return sId;
  }

  private async searchItemsLive(
    creds: DomeggookCredentials,
    query: { keyword?: string; categoryCode?: string; itemNo?: string },
    limit: number,
  ): Promise<SupplierItemRaw[]> {
    const parsedItemNo = query.itemNo
      ? parseDomeggookItemNo(query.itemNo) ?? query.itemNo
      : undefined;
    return searchLiveDomeggookApiItems({
      apiKey: creds.apiKey,
      endpoint: creds.endpoint,
      market: creds.market,
      keyword: query.keyword,
      categoryCode: query.categoryCode,
      itemNo: parsedItemNo,
      limit,
    });
  }

  private async fetchItemViewLive(
    creds: DomeggookCredentials,
    supplierItemNo: string,
  ): Promise<SupplierItemRaw | null> {
    return fetchLiveDomeggookApiItem({
      apiKey: creds.apiKey,
      endpoint: creds.endpoint,
      market: creds.market,
      supplierItemNo,
    });
  }

  private synthesizeItemFromNumber(itemNo: string): SupplierItemRaw {
    const seed = Number(itemNo.slice(-4)) || 1234;
    const supply = 8500 + (seed % 7) * 1200;
    return {
      supplierItemNo: itemNo,
      market: 'supply',
      title: `프리미엄 생활 수납 멀티 정리 트레이 #${itemNo.slice(-4)}`,
      categoryCode: '02_01_01_00_00',
      categoryName: '수납·정리',
      supplyPriceKrw: supply,
      marketReferencePriceKrw: Math.round(supply * 2.55),
      minOrderQty: 1,
      stockQty: 120,
      canUseImage: true,
      taxInvoiceAvailable: true,
      kcCertRequired: false,
      kcCertNumber: null,
      originCountry: '대한민국',
      shippingType: 'PAID',
      supplierShippingFeeKrw: 2500,
      canMergeShipping: true,
      remoteAreaShippingFeeKrw: 3500,
      returnShippingFeeKrw: 3000,
      supplierId: 'sup_direct_sc',
      supplierName: '협력 제조사',
      supplierGrade: 'GOLD',
      avgDispatchDays: 1.2,
      supplierReturnRate: 0.018,
      demandScore: 86,
      thumbnailUrl: `/api/assets/product/${itemNo}.svg`,
      imageUrls: [`/api/assets/product/${itemNo}.svg`],
      imageWidthPx: 1000,
      imageHeightPx: 1000,
      hasWhiteBackground: true,
      hasImageWatermark: false,
      detailDescription: '실용적인 공간 활용이 가능한 프리미엄 생활 수납 멀티 정리 트레이입니다.',
      options: [
        { optionCode: 'STD-WHT', optionName: '화이트 기본형', priceDeltaKrw: 0, stockQty: 70, active: true },
        { optionCode: 'STD-GRY', optionName: '웜그레이 기본형', priceDeltaKrw: 500, stockQty: 50, active: true },
      ],
      keywords: ['수납트레이', '정리함', '생활수납'],
      sourceUrl: `https://www.domeggook.com/${itemNo}`,
      fetchedAt: new Date().toISOString(),
    };
  }
}
