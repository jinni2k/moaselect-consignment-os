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
const ENURI_PRICE_SEARCH_URL = 'https://price.enuri.com/search';

export interface LiveRetailMarketReference {
  keyword: string;
  lowestPriceKrw: number;
  lower30PriceKrw: number;
  medianPriceKrw: number;
  sampleCount: number;
  source: 'NAVER_SHOPPING_API' | 'ENURI_LIVE_MARKET';
}

const WHOLESALE_QUERY_NOISE_RE =
  /\b(?=[A-Za-z0-9+_-]{6,}\b)(?=.*[A-Za-z])(?=.*\d)(?!(?:\d+(?:cm|mm|ml|kg|mg|gb|tb|mb|mah|hz|w|v|l|ea|p|pk|pcs|set|in|inch))\b)[A-Za-z0-9+_-]+\b/gi;

export function buildMarketSearchQuery(rawTitle: string, keywords?: string[]): string {
  const cleaned = String(rawTitle ?? '')
    .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】/g, ' ')
    .replace(/\b[A-Z]{1,5}-\d[A-Z0-9-]{2,}\b/gi, ' ')
    .replace(WHOLESALE_QUERY_NOISE_RE, ' ')
    .replace(/[\/,|·★☆♥♡※▶▷■□◆◇•!@#%^&*=+~`'"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const tokens = cleaned
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .filter((t) => !/^(무료배송|당일출고|오늘출발|특가|최저가|인기|추천|국내배송|국내발송|정품)$/i.test(t));

  if (tokens.length >= 2) {
    return tokens.slice(0, 5).join(' ');
  }
  const kwFallback = (keywords ?? [])
    .map((k) => String(k ?? '').trim())
    .filter((k) => k.length >= 2)
    .slice(0, 3)
    .join(' ');
  return kwFallback || cleaned.slice(0, 40) || rawTitle.trim().slice(0, 40);
}

export function parseEnuriSearchHtml(html: string): MarketCompetitorSample[] {
  if (!html || html.length < 200) return [];
  const unescaped = html.replace(/\\"/g, '"');
  const competitors: MarketCompetitorSample[] = [];
  const seen = new Set<string>();
  const rx =
    /"(?:modelName|strModelName|productName|title|name)"\s*:\s*"([^"]{2,160})"[^}]{0,450}?"priceInfo"\s*:\s*\{\s*"price"\s*:\s*(\d{3,8})/g;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(unescaped)) !== null) {
    const title = stripHtmlTagsForMarket(match[1] ?? '');
    const priceKrw = Number(match[2] ?? 0);
    if (!title || !Number.isFinite(priceKrw) || priceKrw < 1000 || priceKrw > 3000000) {
      continue;
    }
    const dedupeKey = `${title}|${priceKrw}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    competitors.push({
      title: title.slice(0, 120),
      mallName: '에누리 오픈마켓',
      priceKrw,
      brand: '',
      category: '',
      link: '',
      isMajorMall: isMajorRetailMall(title),
    });
    if (competitors.length >= 40) break;
  }
  return competitors;
}

export async function fetchLiveEnuriMarketPrices(
  keyword: string,
  timeoutMs = 6000,
): Promise<MarketCompetitorSample[]> {
  const trimmed = keyword.trim();
  if (!trimmed) return [];
  try {
    const url = new URL(ENURI_PRICE_SEARCH_URL);
    url.searchParams.set('keyword', trimmed);
    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'ko-KR,ko;q=0.9',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return [];
    const html = await res.text();
    // Never attempt to bypass anti-bot or CAPTCHA pages
    if (/captcha|access denied|비정상적인 접근/i.test(html.slice(0, 4000))) {
      return [];
    }
    return parseEnuriSearchHtml(html);
  } catch {
    return [];
  }
}

export async function fetchLiveRetailMarketReferenceKrw(params: {
  title: string;
  keywords?: string[];
  categoryName?: string;
  creds?: NaverOpenApiCredentials;
}): Promise<LiveRetailMarketReference | null> {
  const query = buildMarketSearchQuery(params.title, params.keywords);
  if (!query) return null;

  const { signal } = await fetchMarketDemandSignal({
    keyword: query,
    creds: params.creds,
  });

  if (
    (signal.source === 'NAVER_SHOPPING_API' || signal.source === 'ENURI_LIVE_MARKET') &&
    signal.topCompetitors.length >= 3
  ) {
    const prices = signal.topCompetitors
      .map((c) => c.priceKrw)
      .filter((p) => Number.isFinite(p) && p >= 1000)
      .sort((a, b) => a - b);
    return {
      keyword: query,
      lowestPriceKrw: prices[0] ?? signal.lower30PriceKrw,
      lower30PriceKrw: signal.lower30PriceKrw,
      medianPriceKrw: signal.medianPriceKrw,
      sampleCount: signal.topCompetitors.length,
      source: signal.source,
    };
  }

  return null;
}

export async function fetchMarketDemandSignal(params: {
  keyword: string;
  creds?: NaverOpenApiCredentials;
  customMarketPriceKrw?: number;
  monthlySearchVolume?: number;
  totalCompetitors?: number;
  skipLiveEnuriFallback?: boolean;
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
      // Fall back cleanly to live Enuri or benchmark signal below
    }
  }

  // Automatic zero-key live retail price fallback via Enuri open-market price comparison
  if (!params.customMarketPriceKrw && !params.skipLiveEnuriFallback) {
    const enuriCompetitors = await fetchLiveEnuriMarketPrices(params.keyword);
    if (enuriCompetitors.length >= 3) {
      const signal = computeCompetitorPriceStats({
        keyword: params.keyword.trim(),
        categoryName: '수납·정리',
        totalCompetitors: params.totalCompetitors ?? enuriCompetitors.length * 150,
        monthlySearchVolume: params.monthlySearchVolume ?? null,
        competitors: enuriCompetitors,
        source: 'ENURI_LIVE_MARKET',
      });
      return { signal, naverOpenApiConfigured: configured };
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
