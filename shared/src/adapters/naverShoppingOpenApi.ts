import {
  buildBenchmarkMarketSignal,
  computeCompetitorPriceStats,
  isMajorRetailMall,
  stripHtmlTagsForMarket,
} from '../engines/marketRadarEngine.js';
import type { MarketCompetitorSample, MarketDemandSignal } from '../types.js';

export interface NaverOpenApiCredentials {
  clientId?: string;
  clientSecret?: string;
}

const NAVER_SHOP_SEARCH_URL = 'https://openapi.naver.com/v1/search/shop.json';

export async function fetchMarketDemandSignal(params: {
  keyword: string;
  creds?: NaverOpenApiCredentials;
  customMarketPriceKrw?: number;
  monthlySearchVolume?: number;
  totalCompetitors?: number;
}): Promise<{ signal: MarketDemandSignal; naverOpenApiConfigured: boolean }> {
  const clientId = params.creds?.clientId?.trim() || '';
  const clientSecret = params.creds?.clientSecret?.trim() || '';
  const configured = Boolean(clientId && clientSecret);

  // If user explicitly provided a real market price from external tool (ItemScout/PandaRank/manual check),
  // honor it while optionally enriching with Naver Shopping competitors if configured.
  if (configured && !params.customMarketPriceKrw) {
    try {
      const url = new URL(NAVER_SHOP_SEARCH_URL);
      url.searchParams.set('query', params.keyword.trim());
      url.searchParams.set('display', '40');
      url.searchParams.set('start', '1');
      url.searchParams.set('sort', 'sim');

      const res = await fetch(url.toString(), {
        headers: {
          'X-Naver-Client-Id': clientId,
          'X-Naver-Client-Secret': clientSecret,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (res.ok) {
        const json = (await res.json()) as {
          total?: number;
          items?: Array<Record<string, unknown>>;
        };
        const rawItems = Array.isArray(json.items) ? json.items : [];
        const competitors: MarketCompetitorSample[] = rawItems.map((it) => {
          const mallName = String(it.mallName ?? '').trim() || '네이버쇼핑';
          const brand = String(it.brand ?? '').trim();
          const cat = [it.category1, it.category2, it.category3]
            .map((c) => String(c ?? '').trim())
            .filter(Boolean)
            .join(' > ');
          return {
            title: stripHtmlTagsForMarket(String(it.title ?? '')),
            mallName,
            priceKrw: Number(it.lprice ?? 0) || 0,
            brand,
            category: cat,
            link: String(it.link ?? ''),
            isMajorMall: isMajorRetailMall(mallName),
          };
        });

        const signal = computeCompetitorPriceStats({
          keyword: params.keyword.trim(),
          categoryName: competitors[0]?.category.split(' > ')[0] || '수납·정리',
          totalCompetitors: params.totalCompetitors ?? Number(json.total ?? competitors.length) ?? 0,
          monthlySearchVolume: params.monthlySearchVolume ?? null,
          competitors,
          source: 'NAVER_SHOPPING_API',
        });

        return { signal, naverOpenApiConfigured: true };
      }
    } catch {
      // Fall back cleanly to benchmark signal below if Naver OpenAPI is transiently unreachable
    }
  }

  return {
    signal: buildBenchmarkMarketSignal({
      keyword: params.keyword,
      customMarketPriceKrw: params.customMarketPriceKrw,
      monthlySearchVolume: params.monthlySearchVolume,
      totalCompetitors: params.totalCompetitors,
    }),
    naverOpenApiConfigured: configured,
  };
}
