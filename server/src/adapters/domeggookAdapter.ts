import crypto from 'node:crypto';
import {
  fetchLiveDomemeItem,
  searchLiveDomemePublicItems,
  type AdapterMode,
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

    try {
      const url = new URL(creds.endpoint);
      url.searchParams.set('ver', '4.1');
      url.searchParams.set('mode', 'getCategoryList');
      url.searchParams.set('aid', creds.apiKey);
      url.searchParams.set('om', 'json');
      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
      if (!res.ok) {
        return { ok: false, mode: 'LIVE', message: `도매꾹 API HTTP 오류(${res.status})` };
      }
      const data = (await res.json()) as Record<string, unknown>;
      if ('errors' in data) {
        return {
          ok: false,
          mode: 'LIVE',
          message: `도매꾹 API 인증 오류: ${JSON.stringify(data.errors)}`,
        };
      }
      return { ok: true, mode: 'LIVE', message: '도매꾹 LIVE Open API 연결 정상' };
    } catch (err) {
      return {
        ok: false,
        mode: 'LIVE',
        message: `도매꾹 LIVE API 접속 실패: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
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
      const sId = await this.ensureLiveSession(creds);
      const body = new URLSearchParams();
      body.set('ver', '4.3');
      body.set('mode', 'setOrder');
      body.set('aid', creds.apiKey);
      body.set('id', creds.userId);
      body.set('sId', sId);
      body.set('om', 'json');
      body.set('receipt', '1');
      body.set(
        'deliinfo',
        JSON.stringify({
          name: params.order.customerName,
          email: params.order.customerEmail,
          zip: params.order.postalCode,
          addr1: params.order.address,
          addr2: params.order.addressDetail,
          tel: params.order.customerPhone,
          memo: params.order.deliveryMemo,
        }),
      );
      params.order.items.forEach((line, idx) => {
        body.set(
          `item[${idx}]`,
          JSON.stringify({
            no: line.supplierItemNo,
            opt: line.optionCode,
            qty: line.quantity,
          }),
        );
      });

      const res = await fetch(creds.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(10000),
      });
      const json = (await res.json()) as Record<string, unknown>;
      if ('errors' in json) {
        throw new Error(`도매꾹 setOrder 실패: ${JSON.stringify(json.errors)}`);
      }
      const orderNo = String(
        (json.domeggook as Record<string, unknown> | undefined)?.orderNo ??
          `DG-LIVE-${Date.now()}`,
      );
      return {
        supplierOrderNo: orderNo,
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
      const sId = await this.ensureLiveSession(creds);
      const url = new URL(creds.endpoint);
      url.searchParams.set('ver', '4.3');
      url.searchParams.set('mode', 'getOrderView');
      url.searchParams.set('aid', creds.apiKey);
      url.searchParams.set('id', creds.userId);
      url.searchParams.set('sId', sId);
      url.searchParams.set('no', supplierOrderNo);
      url.searchParams.set('om', 'json');
      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
      const data = (await res.json()) as Record<string, unknown>;
      const root = (data.domeggook ?? {}) as Record<string, unknown>;
      const tracking = typeof root.trackingNo === 'string' && root.trackingNo ? root.trackingNo : null;
      const courier = typeof root.courierName === 'string' && root.courierName ? root.courierName : null;
      const rawStatus = String(root.status ?? 'PREPARING');
      const status =
        rawStatus === 'DELIVERED'
          ? 'DELIVERED'
          : tracking
            ? 'SHIPPED'
            : 'PREPARING';
      return {
        supplierOrderNo,
        status,
        courierName: courier,
        trackingNumber: tracking,
        updatedAt: new Date().toISOString(),
      };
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
    const body = new URLSearchParams({
      ver: '4.1',
      mode: 'setLogin',
      aid: creds.apiKey,
      id: creds.userId,
      pw: creds.userPw,
      om: 'json',
    });
    const res = await fetch(creds.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as Record<string, unknown>;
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
    const url = new URL(creds.endpoint);
    url.searchParams.set('ver', '4.1');
    url.searchParams.set('mode', 'getItemList');
    url.searchParams.set('aid', creds.apiKey);
    url.searchParams.set('market', creds.market);
    url.searchParams.set('om', 'json');
    url.searchParams.set('sz', String(Math.min(50, limit)));
    url.searchParams.set('pg', '1');
    url.searchParams.set('so', 'rd');

    if (query.itemNo) {
      const parsed = parseDomeggookItemNo(query.itemNo) ?? query.itemNo;
      url.searchParams.set('itemNo', parsed);
    } else if (query.keyword) {
      url.searchParams.set('kw', query.keyword);
    } else if (query.categoryCode) {
      url.searchParams.set('ca', query.categoryCode);
    } else {
      url.searchParams.set('kw', '생활용품');
    }

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10000) });
    const data = (await res.json()) as Record<string, unknown>;
    const dg = (data.domeggook ?? {}) as Record<string, unknown>;
    const itemsNode = (dg.items ?? {}) as Record<string, unknown>;
    const rawList = Array.isArray(itemsNode.item)
      ? (itemsNode.item as Record<string, unknown>[])
      : itemsNode.item
        ? [itemsNode.item as Record<string, unknown>]
        : [];

    const results: SupplierItemRaw[] = [];
    for (const raw of rawList.slice(0, limit)) {
      const no = String(raw.no ?? '');
      if (!no) continue;
      const detail = await this.fetchItemViewLive(creds, no);
      if (detail) {
        results.push(detail);
      }
    }
    return results;
  }

  private async fetchItemViewLive(
    creds: DomeggookCredentials,
    supplierItemNo: string,
  ): Promise<SupplierItemRaw | null> {
    const url = new URL(creds.endpoint);
    url.searchParams.set('ver', '4.6');
    url.searchParams.set('mode', 'getItemView');
    url.searchParams.set('aid', creds.apiKey);
    url.searchParams.set('no', supplierItemNo);
    url.searchParams.set('om', 'json');

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
    const data = (await res.json()) as Record<string, unknown>;
    const root = (data.domeggook ?? {}) as Record<string, unknown>;
    const basis = (root.basis ?? {}) as Record<string, unknown>;
    if (!basis.title) {
      return null;
    }

    const price = (root.price ?? {}) as Record<string, unknown>;
    const deli = (root.deli ?? {}) as Record<string, unknown>;
    const qty = (root.qty ?? {}) as Record<string, unknown>;
    const detail = (root.detail ?? {}) as Record<string, unknown>;
    const ret = (root.return ?? {}) as Record<string, unknown>;
    const seller = (root.seller ?? {}) as Record<string, unknown>;

    const supplyPriceKrw = Number(price.supply ?? price.dome ?? 10000) || 10000;
    const marketReferencePriceKrw =
      Number(price.labeledPrice ?? Math.round(supplyPriceKrw * 2.4)) || Math.round(supplyPriceKrw * 2.4);

    return {
      supplierItemNo,
      market: creds.market,
      title: String(basis.title),
      categoryCode: String(basis.categoryCode ?? '01_04_00_00_00'),
      categoryName: String(basis.categoryName ?? '주방·생활용품'),
      supplyPriceKrw,
      marketReferencePriceKrw,
      minOrderQty: Number(qty.min ?? 1) || 1,
      stockQty: Number(qty.inventory ?? 50) || 0,
      canUseImage: String(detail.useImg ?? 'Y').toUpperCase() !== 'N',
      taxInvoiceAvailable: String(price.tax ?? 'Y').toUpperCase() !== 'N',
      kcCertRequired: Boolean(detail.kcCertRequired),
      kcCertNumber: typeof detail.kcCertNo === 'string' && detail.kcCertNo ? detail.kcCertNo : null,
      originCountry: String(detail.origin ?? '대한민국'),
      shippingType: Number(deli.fee ?? 2500) === 0 ? 'FREE' : 'PAID',
      supplierShippingFeeKrw: Number(deli.fee ?? 2500) || 0,
      canMergeShipping: String(deli.merge ?? 'Y').toUpperCase() !== 'N',
      remoteAreaShippingFeeKrw: Number(deli.jejuFee ?? 3500) || 3500,
      returnShippingFeeKrw: Number(ret.fee ?? 3000) || 3000,
      supplierId: String(seller.id ?? 'dome_seller'),
      supplierName: String(seller.nick ?? '도매꾹 공급사'),
      supplierGrade: 'GOLD',
      avgDispatchDays: 1.5,
      supplierReturnRate: 0.025,
      demandScore: 80,
      thumbnailUrl: String(root.thumb ?? `/api/assets/product/${supplierItemNo}.svg`),
      imageUrls: [String(root.thumb ?? `/api/assets/product/${supplierItemNo}.svg`)],
      imageWidthPx: 1000,
      imageHeightPx: 1000,
      hasWhiteBackground: true,
      hasImageWatermark: false,
      detailDescription: String(detail.summary ?? basis.title),
      options: [
        {
          optionCode: 'STD',
          optionName: '기본 옵션',
          priceDeltaKrw: 0,
          stockQty: Number(qty.inventory ?? 50) || 0,
          active: true,
        },
      ],
      keywords: String(basis.keywords ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      sourceUrl: `https://www.domeggook.com/${supplierItemNo}`,
      fetchedAt: new Date().toISOString(),
    };
  }

  private synthesizeItemFromNumber(itemNo: string): SupplierItemRaw {
    const seed = Number(itemNo.slice(-4)) || 1234;
    const supply = 8500 + (seed % 7) * 1200;
    return {
      supplierItemNo: itemNo,
      market: 'supply',
      title: `[도매꾹 직소싱] 프리미엄 생활 수납 멀티 정리 트레이 #${itemNo.slice(-4)}`,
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
      supplierName: '도매매 직소싱 공급사',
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
      detailDescription: `도매꾹 상품번호 ${itemNo} 직접 URL 소싱을 통해 수집된 위탁 전용 상품입니다.`,
      options: [
        { optionCode: 'STD-WHT', optionName: '화이트 기본형', priceDeltaKrw: 0, stockQty: 70, active: true },
        { optionCode: 'STD-GRY', optionName: '웜그레이 기본형', priceDeltaKrw: 500, stockQty: 50, active: true },
      ],
      keywords: ['수납트레이', '정리함', '도매꾹'],
      sourceUrl: `https://www.domeggook.com/${itemNo}`,
      fetchedAt: new Date().toISOString(),
    };
  }
}
