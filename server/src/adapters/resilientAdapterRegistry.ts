import {
  isSupplierSourceConfigured,
  type PlatformIntegrationConfig,
  type SalesChannel,
  type SupplierSource,
} from '../../../shared/src/index.js';
import type { ConsignmentDatabase } from '../db/database.js';

export type DriftStatus = 'HEALTHY' | 'FALLBACK_USED' | 'DRIFT_ALERT' | 'NOT_CONNECTED';

export interface SupplierFieldMappingProfile {
  source: SupplierSource;
  version: string;
  updatedAt: string;
  titlePaths: string[];
  supplyPricePaths: string[];
  stockPaths: string[];
  shippingFeePaths: string[];
  cssFallbackSelectors: {
    title: string;
    price: string;
    stock: string;
    soldOutBadge: string;
  };
  lastDriftStatus: DriftStatus;
  lastDriftMessage: string;
}

export interface ChannelRuleOverride {
  channel: SalesChannel;
  commissionRateOverride: number | null;
  shippingCommissionRateOverride: number | null;
  dispatchSlaDaysOverride: number | null;
  notes: string;
  updatedAt: string;
}

export interface ResilientAdaptationState {
  supplierMappings: SupplierFieldMappingProfile[];
  channelOverrides: ChannelRuleOverride[];
}

export function createDefaultAdaptationState(): ResilientAdaptationState {
  const now = new Date().toISOString();
  return {
    supplierMappings: [
      {
        source: 'DOMEGGOOK',
        version: '2026.11-v4.6',
        updatedAt: now,
        titlePaths: ['domeggook.basis.title', 'basis.title', 'title'],
        supplyPricePaths: ['domeggook.price.supply', 'domeggook.price.dome', 'price.supply'],
        stockPaths: ['domeggook.qty.inventory', 'qty.inventory', 'stockQty'],
        shippingFeePaths: ['domeggook.deli.fee', 'deli.fee', 'shippingFee'],
        cssFallbackSelectors: {
          title: 'h1#lInfoItemTitle, .item_title',
          price: '.lItemPrice, #lItemPrice',
          stock: '#lInfoQty, .stock_count',
          soldOutBadge: '.lSoldOut, .soldout_badge',
        },
        lastDriftStatus: 'NOT_CONNECTED',
        lastDriftMessage: '도매꾹 API 키 상태 확인 전',
      },
      {
        source: 'OWNERCLAN',
        version: '2026.11-gql-v1',
        updatedAt: now,
        titlePaths: ['data.item.name', 'item.name', 'title'],
        supplyPricePaths: ['data.item.price', 'item.supplyPrice', 'price'],
        stockPaths: ['data.item.quantity', 'item.stock', 'stockQty'],
        shippingFeePaths: ['data.item.shippingFee', 'item.deliveryFee'],
        cssFallbackSelectors: {
          title: '.product_name, h1.goods_name',
          price: '.supply_price, .goods_price',
          stock: '.option_stock, .qty_remain',
          soldOutBadge: '.btn_soldout, .soldout',
        },
        lastDriftStatus: 'NOT_CONNECTED',
        lastDriftMessage: 'API 계정·토큰 미등록 (API 통합 설정에서 등록 시 스키마 감시 활성화)',
      },
      {
        source: 'ONCHANNEL',
        version: '2026.11-rest-v2',
        updatedAt: now,
        titlePaths: ['product.prdName', 'prdName', 'title'],
        supplyPricePaths: ['product.supplyPrice', 'supplyPrice'],
        stockPaths: ['product.stockCnt', 'stockCnt', 'stockQty'],
        shippingFeePaths: ['product.delivFee', 'delivFee'],
        cssFallbackSelectors: {
          title: '.prd_title, h2.item_name',
          price: '.prd_supply_price',
          stock: '.prd_stock_cnt',
          soldOutBadge: '.status_soldout',
        },
        lastDriftStatus: 'NOT_CONNECTED',
        lastDriftMessage: 'API 계정·키 미등록 (API 통합 설정에서 등록 시 스키마 감시 활성화)',
      },
      {
        source: 'DOMETOPIA',
        version: '2026.11-b2b-v1',
        updatedAt: now,
        titlePaths: ['goods.goods_name', 'goods_name', 'title'],
        supplyPricePaths: ['goods.supply_price', 'supply_price'],
        stockPaths: ['goods.stock_ea', 'stock_ea'],
        shippingFeePaths: ['goods.shipping_cost', 'shipping_cost'],
        cssFallbackSelectors: {
          title: '.goods_title, h1.title',
          price: '.wholesale_price',
          stock: '.ea_stock',
          soldOutBadge: '.soldout_flag',
        },
        lastDriftStatus: 'NOT_CONNECTED',
        lastDriftMessage: 'API 계정·키 미등록 (API 통합 설정에서 등록 시 스키마 감시 활성화)',
      },
      {
        source: 'ZENTRADE',
        version: '2026.11-xml-v1',
        updatedAt: now,
        titlePaths: ['item.itemName', 'itemName'],
        supplyPricePaths: ['item.wholesalePrice', 'wholesalePrice'],
        stockPaths: ['item.stockQty', 'stockQty'],
        shippingFeePaths: ['item.deliveryCost', 'deliveryCost'],
        cssFallbackSelectors: {
          title: '.item_subject, h1',
          price: '.price_wholesale',
          stock: '.stock_val',
          soldOutBadge: '.badge_soldout',
        },
        lastDriftStatus: 'NOT_CONNECTED',
        lastDriftMessage: 'API 계정·키 미등록 (API 통합 설정에서 등록 시 스키마 감시 활성화)',
      },
    ],
    channelOverrides: [],
  };
}

export function extractWithFallbackPaths(
  payload: Record<string, unknown>,
  paths: string[],
): { value: unknown; matchedPath: string | null; usedFallback: boolean } {
  for (let idx = 0; idx < paths.length; idx += 1) {
    const pathExpr = paths[idx]!;
    const parts = pathExpr.split('.');
    let cursor: unknown = payload;
    let found = true;
    for (const part of parts) {
      if (cursor !== null && typeof cursor === 'object' && part in cursor) {
        cursor = (cursor as Record<string, unknown>)[part];
      } else {
        found = false;
        break;
      }
    }
    if (found && cursor !== undefined && cursor !== null) {
      return { value: cursor, matchedPath: pathExpr, usedFallback: idx > 0 };
    }
  }
  return { value: undefined, matchedPath: null, usedFallback: false };
}

export class ResilientAdapterRegistry {
  constructor(private readonly db: ConsignmentDatabase) {}

  public getState(configOverride?: PlatformIntegrationConfig): ResilientAdaptationState {
    const stored = this.db.getKv<ResilientAdaptationState>('resilient_adaptation');
    const base = stored ?? createDefaultAdaptationState();
    if (!stored) {
      this.db.setKv('resilient_adaptation', base);
    }

    const cfg = configOverride ?? this.db.getIntegrationConfig();
    return {
      ...base,
      supplierMappings: base.supplierMappings.map((m) => {
        const configured = isSupplierSourceConfigured(m.source, cfg);
        if (!configured) {
          // Never fabricate HEALTHY status for a supplier with no registered API credentials.
          if (m.lastDriftStatus === 'HEALTHY' || m.lastDriftStatus === 'NOT_CONNECTED') {
            return {
              ...m,
              lastDriftStatus: 'NOT_CONNECTED' as const,
              lastDriftMessage: 'API 계정·키 미등록 (API 통합 설정에서 등록 시 스키마 감시 활성화)',
            };
          }
          return m;
        }
        if (m.lastDriftStatus === 'NOT_CONNECTED') {
          return {
            ...m,
            lastDriftStatus: 'HEALTHY' as const,
            lastDriftMessage:
              m.source === 'DOMEGGOOK'
                ? '도매꾹 API v4.6 기본 스키마 정상 일치'
                : `${m.source} API 키 등록됨 · 기본 스키마 매핑 활성화`,
          };
        }
        return m;
      }),
    };
  }

  public updateSupplierMapping(
    source: SupplierSource,
    patch: Partial<Omit<SupplierFieldMappingProfile, 'source'>>,
  ): ResilientAdaptationState {
    const state = this.getState();
    const now = new Date().toISOString();
    state.supplierMappings = state.supplierMappings.map((m) =>
      m.source === source
        ? {
            ...m,
            ...patch,
            cssFallbackSelectors: {
              ...m.cssFallbackSelectors,
              ...(patch.cssFallbackSelectors ?? {}),
            },
            updatedAt: now,
          }
        : m,
    );
    this.db.setKv('resilient_adaptation', state, now);
    return state;
  }

  public upsertChannelOverride(override: Omit<ChannelRuleOverride, 'updatedAt'>): ResilientAdaptationState {
    const state = this.getState();
    const now = new Date().toISOString();
    const entry: ChannelRuleOverride = { ...override, updatedAt: now };
    const idx = state.channelOverrides.findIndex((o) => o.channel === override.channel);
    if (idx >= 0) {
      state.channelOverrides[idx] = entry;
    } else {
      state.channelOverrides.push(entry);
    }
    this.db.setKv('resilient_adaptation', state, now);
    return state;
  }

  public testDriftRecovery(source: SupplierSource, samplePayload: Record<string, unknown>): {
    source: SupplierSource;
    recovered: boolean;
    usedFallback: boolean;
    extracted: Record<string, unknown>;
    matchedPaths: Record<string, string | null>;
  } {
    const state = this.getState();
    const profile = state.supplierMappings.find((m) => m.source === source);
    if (!profile) {
      throw new Error(`소싱처 매핑 프로파일을 찾을 수 없습니다: ${source}`);
    }

    const titleRes = extractWithFallbackPaths(samplePayload, profile.titlePaths);
    const priceRes = extractWithFallbackPaths(samplePayload, profile.supplyPricePaths);
    const stockRes = extractWithFallbackPaths(samplePayload, profile.stockPaths);
    const shipRes = extractWithFallbackPaths(samplePayload, profile.shippingFeePaths);

    const usedFallback =
      titleRes.usedFallback || priceRes.usedFallback || stockRes.usedFallback || shipRes.usedFallback;
    const recovered =
      titleRes.matchedPath !== null &&
      priceRes.matchedPath !== null &&
      stockRes.matchedPath !== null;

    this.updateSupplierMapping(source, {
      lastDriftStatus: !recovered
        ? 'DRIFT_ALERT'
        : usedFallback
          ? 'FALLBACK_USED'
          : 'HEALTHY',
      lastDriftMessage: !recovered
        ? '필수 필드 추출 실패 — 핫패치 경로 또는 CSS 폴백 셀렉터 업데이트 필요'
        : usedFallback
          ? '외부 사이트 구조 변경 감지 → 폴백 매핑 경로로 무중단 자동 복구 성공'
          : '기본 스키마 경로 정상 일치',
    });

    return {
      source,
      recovered,
      usedFallback,
      extracted: {
        title: titleRes.value,
        supplyPrice: priceRes.value,
        stock: stockRes.value,
        shippingFee: shipRes.value,
      },
      matchedPaths: {
        title: titleRes.matchedPath,
        supplyPrice: priceRes.matchedPath,
        stock: stockRes.matchedPath,
        shippingFee: shipRes.matchedPath,
      },
    };
  }
}
