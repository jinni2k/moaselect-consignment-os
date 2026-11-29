import { useState } from 'react';
import {
  CURATED_MARKET_BENCHMARKS,
  type MarketRadarReport,
  type ReverseSourcingMatch,
} from '@shared/index';
import { BarChart3, Layers, PlusCircle, Radar, Search } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/apiClient';
import { formatKrw, formatPercent } from '../../lib/formatters';

interface Props {
  isAuthenticated: boolean;
  onRequireAuth: (reason: string) => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

const VERDICT_BADGE: Record<
  ReverseSourcingMatch['overallVerdict'],
  { label: string; cls: string }
> = {
  STRONG_BUY: {
    label: '단품 즉시추천',
    cls: 'border-emerald-700 bg-[#0F4C3A] text-white',
  },
  BUNDLE_RECOMMENDED: {
    label: '2개입 세트권장',
    cls: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  WATCH: {
    label: '마진 경계선',
    cls: 'border-amber-200 bg-amber-50 text-amber-900',
  },
  REJECT_RED_OCEAN: {
    label: '레드오션 제외',
    cls: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  REJECT_IMAGE_OR_RISK: {
    label: '이미지·리스크 차단',
    cls: 'border-slate-300 bg-slate-100 text-slate-700',
  },
};

export function MarketRadarPanel({
  isAuthenticated,
  onRequireAuth,
  onRefresh,
  onNotify,
}: Props) {
  const [keyword, setKeyword] = useState('무타공욕실선반');
  const [customPrice, setCustomPrice] = useState('');
  const [showCsvMode, setShowCsvMode] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [importingKey, setImportingKey] = useState<string | null>(null);
  const [reports, setReports] = useState<MarketRadarReport[]>([]);
  const [naverConfigured, setNaverConfigured] = useState<boolean | null>(null);

  const runAnalysis = async (override?: { kw?: string; price?: number }) => {
    if (!isAuthenticated) {
      onRequireAuth('시장 인기상품 레이더 역소싱 분석은 어드민 로그인 후 실행할 수 있습니다.');
      return;
    }
    setAnalyzing(true);
    try {
      const targetKw = (override?.kw ?? keyword).trim();
      const parsedPrice =
        override?.price ?? (customPrice.trim() ? Number(customPrice.replace(/[^\d]/g, '')) : undefined);

      const res = await apiRequest<{
        reports: MarketRadarReport[];
        totalMatchedCount: number;
        strongBuyCount: number;
        bundleRecommendedCount: number;
        naverOpenApiConfigured: boolean;
      }>('/api/admin/market-radar/analyze', {
        method: 'POST',
        admin: true,
        body: showCsvMode && csvText.trim()
          ? { csvText: csvText.trim(), limit: 6 }
          : {
              keyword: targetKw || '무타공욕실선반',
              customMarketPriceKrw:
                parsedPrice && Number.isFinite(parsedPrice) && parsedPrice >= 1000
                  ? Math.round(parsedPrice)
                  : undefined,
              limit: 8,
            },
      });
      setReports(res.reports);
      setNaverConfigured(res.naverOpenApiConfigured);
      onNotify(
        `시장 인기상품 역소싱 완료 (${res.reports.length}개 키워드, 총 ${res.totalMatchedCount}건 중 단품추천 ${res.strongBuyCount}건 · 세트권장 ${res.bundleRecommendedCount}건)`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : '시장 레이더 분석 실패');
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleImport = async (match: ReverseSourcingMatch, bundleQty: 1 | 2) => {
    if (!isAuthenticated) {
      onRequireAuth('검증 후보 비공개 적재는 어드민 로그인 후 실행할 수 있습니다.');
      return;
    }
    const key = `${match.supplierItemNo}-${bundleQty}`;
    setImportingKey(key);
    try {
      const title =
        bundleQty === 2 && !match.seoSuggestedTitle.includes('2개입')
          ? `${match.seoSuggestedTitle.slice(0, 42)} 2개입 세트`
          : match.seoSuggestedTitle;
      const res = await apiRequest<{
        product: { catalogCode: string; title: string; sellingPriceKrw: number; netProfitKrw: number };
      }>('/api/admin/market-radar/import', {
        method: 'POST',
        admin: true,
        body: {
          supplierItemNo: match.supplierItemNo,
          realMarketPriceKrw: match.realMarketPriceKrw,
          seoTitle: title,
          bundleQty,
          initialStatus: 'REVIEW_QUEUE',
        },
      });
      onNotify(
        `비공개 검토대기 적재 완료 (${res.product.catalogCode}, ${bundleQty === 2 ? '2개입 세트' : '단품'}, 권장가 ${formatKrw(res.product.sellingPriceKrw)}, 순이익 ${formatKrw(res.product.netProfitKrw)})`,
      );
      onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : '역소싱 적재 실패');
      }
    } finally {
      setImportingKey(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Radar className="h-4 w-4 text-[#0F4C3A]" />
            <h3 className="text-sm font-extrabold text-slate-900">
              시장 인기상품 레이더 · 타 셀러 실거래가 기반 도매 역소싱
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            타 판매자의 실제 판매가·경쟁강도 기준으로 도매매 인기순(ha)과 랭킹순(rd) 동시 상위 상품을 역매칭하고,
            단품 및 2개입 세트(아이템위너 분리) 실순이익과 JPEG/PNG 이미지 규격을 자동 검증합니다.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
              naverConfigured
                ? 'bg-emerald-50 text-emerald-800'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {naverConfigured === true
              ? '네이버 쇼핑 Open API 실시간 시세 연동됨'
              : '벤치마크 + 사용자 실거래가 역산 모드'}
          </span>
          <button
            type="button"
            onClick={() => setShowCsvMode((v) => !v)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
          >
            {showCsvMode ? '단일 키워드 검색' : 'CSV 일괄 분석 (아이템스카우트·판다랭크)'}
          </button>
        </div>
      </div>

      {/* 12 Curated Low-Return Market Benchmarks */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {CURATED_MARKET_BENCHMARKS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={analyzing}
            onClick={() => {
              setShowCsvMode(false);
              setKeyword(preset.keyword);
              setCustomPrice('');
              void runAnalysis({ kw: preset.keyword });
            }}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-50 ${
              keyword === preset.keyword
                ? 'border-[#0F4C3A] bg-[#0F4C3A] text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-[#0F4C3A] hover:text-[#0F4C3A]'
            }`}
          >
            {preset.keyword} · 시세 {formatKrw(preset.medianPriceKrw)}
          </button>
        ))}
      </div>

      {/* Search / CSV Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runAnalysis();
        }}
        className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-12"
      >
        {showCsvMode ? (
          <div className="md:col-span-9">
            <label className="text-[11px] font-bold text-slate-600">
              외부 시장조사 CSV 붙여넣기 (형식: 키워드, 월검색량, 경쟁상품수, 타셀러실판매가)
            </label>
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={3}
              placeholder={'변기위수납선반, 14200, 18500, 21900\n차량틈새수납포켓, 12800, 19400, 17900'}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#0F4C3A] focus:outline-none"
            />
          </div>
        ) : (
          <>
            <div className="md:col-span-5">
              <label className="text-[11px] font-bold text-slate-600">
                타 셀러 인기 키워드 (네이버 쇼핑·쿠팡 검증 품목)
              </label>
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="예: 변기위수납선반, 트렁크정리함, 노트북거치대"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#0F4C3A] focus:outline-none"
              />
            </div>
            <div className="md:col-span-4">
              <label className="text-[11px] font-bold text-slate-600">
                실제 시장 판매가 직접 입력 (선택, 원)
              </label>
              <input
                value={customPrice}
                onChange={(e) => setCustomPrice(e.target.value)}
                placeholder="비워두면 시세 중앙가 자동 적용"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#0F4C3A] focus:outline-none"
              />
            </div>
          </>
        )}
        <div className="flex items-end md:col-span-3">
          <button
            type="submit"
            disabled={analyzing}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F4C3A] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
          >
            <Search className="h-3.5 w-3.5" />
            {analyzing ? '실거래가 역소싱 분석중...' : '인기상품 역소싱 분석'}
          </button>
        </div>
      </form>

      {/* Radar Reports */}
      {reports.length > 0 && (
        <div className="mt-5 space-y-5">
          {reports.map((rep) => (
            <div
              key={`${rep.keyword}-${rep.scannedAt}`}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#0F4C3A]" />
                  <span className="text-sm font-extrabold text-slate-900">
                    #{rep.keyword}
                  </span>
                  <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 border border-slate-200">
                    실거래 중앙가 {formatKrw(rep.signal.medianPriceKrw)} (하위30% {formatKrw(rep.signal.lower30PriceKrw)})
                  </span>
                  <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 border border-slate-200">
                    중소셀러 비중 {Math.round(rep.signal.smeSellerRatio * 100)}%
                  </span>
                  {rep.signal.competitionRatio !== null && (
                    <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 border border-slate-200">
                      경쟁강도 {rep.signal.competitionRatio}
                    </span>
                  )}
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    rep.signal.entryVerdict === 'BLUE_OCEAN'
                      ? 'bg-emerald-100 text-emerald-900'
                      : rep.signal.entryVerdict === 'COMPETITIVE_OK'
                        ? 'bg-sky-100 text-sky-900'
                        : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {rep.signal.entryVerdict}
                </span>
              </div>
              <p className="mt-2 text-[11px] text-slate-600">{rep.signal.verdictReason}</p>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                      <th className="py-2 pr-3 font-bold">도매매 역매칭 후보 / SEO 추천명</th>
                      <th className="py-2 px-2 font-bold">인기교차·물류</th>
                      <th className="py-2 px-2 font-bold">도매가 / 실거래가</th>
                      <th className="py-2 px-2 font-bold">단품 순이익 (쿠팡/네이버)</th>
                      <th className="py-2 px-2 font-bold">2개입 세트 순이익</th>
                      <th className="py-2 pl-2 font-bold">판정 · 비공개 적재</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {rep.matches.map((m) => {
                      const badge = VERDICT_BADGE[m.overallVerdict];
                      const canImport =
                        m.overallVerdict === 'STRONG_BUY' ||
                        m.overallVerdict === 'BUNDLE_RECOMMENDED' ||
                        m.overallVerdict === 'WATCH';
                      return (
                        <tr key={m.supplierItemNo} className="align-top">
                          <td className="py-2.5 pr-3">
                            <div className="flex items-start gap-2.5">
                              <img
                                src={m.thumbnailUrl}
                                alt={m.title}
                                className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 object-cover"
                              />
                              <div className="min-w-0">
                                <div className="font-extrabold text-slate-900 line-clamp-1">
                                  {m.seoSuggestedTitle}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500">
                                  코드 {m.supplierItemNo} · {m.supplierName} · 옵션 {m.optionCount}종 · 이미지{' '}
                                  <strong
                                    className={
                                      m.imageFormat === 'JPEG' || m.imageFormat === 'PNG'
                                        ? 'text-emerald-700'
                                        : 'text-rose-700'
                                    }
                                  >
                                    {m.imageFormat}
                                  </strong>
                                </div>
                                <div className="mt-1 text-[10px] text-slate-500">
                                  {m.reasons.slice(0, 2).join(' · ')}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap text-[11px] tabular-nums">
                            <div className="flex flex-wrap gap-1">
                              {m.crossRankHit && (
                                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-900">
                                  인기·랭킹 동시상위
                                </span>
                              )}
                              {m.popularityRankHa !== null && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                  인기 #{m.popularityRankHa}
                                </span>
                              )}
                              {m.rankingPosRd !== null && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                  랭킹 #{m.rankingPosRd}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 text-slate-600">
                              출고 {m.avgDispatchDays}일 · 재고 {m.stockQty.toLocaleString()}개
                            </div>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap tabular-nums">
                            <div className="font-bold text-slate-900">
                              도매 {formatKrw(m.supplyPriceKrw)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              배송비 {formatKrw(m.supplierShippingFeeKrw)} {m.canMergeShipping ? '(묶음)' : ''}
                            </div>
                            <div className="mt-0.5 text-[11px] font-bold text-[#0F4C3A]">
                              시세 {formatKrw(m.realMarketPriceKrw)}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap tabular-nums">
                            <div
                              className={`font-bold ${
                                m.singleUnit.coupangNetProfitKrw >= 3000
                                  ? 'text-slate-900'
                                  : 'text-rose-700'
                              }`}
                            >
                              쿠팡 {formatKrw(m.singleUnit.coupangNetProfitKrw)} ({formatPercent(m.singleUnit.coupangNetMarginRate)})
                            </div>
                            <div
                              className={`text-[11px] ${
                                m.singleUnit.naverNetProfitKrw >= 4500
                                  ? 'text-emerald-800'
                                  : 'text-slate-500'
                              }`}
                            >
                              네이버 {formatKrw(m.singleUnit.naverNetProfitKrw)} ({formatPercent(m.singleUnit.naverNetMarginRate)})
                            </div>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap tabular-nums">
                            {m.bundle2Pack ? (
                              <>
                                <div className="font-bold text-slate-900">
                                  세트 {formatKrw(m.bundle2Pack.recommendedPriceKrw)}
                                </div>
                                <div className="text-[11px] text-emerald-800">
                                  쿠팡 {formatKrw(m.bundle2Pack.coupangNetProfitKrw)} / 네이버 {formatKrw(m.bundle2Pack.naverNetProfitKrw)}
                                </div>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">단품 적합</span>
                            )}
                          </td>
                          <td className="py-2.5 pl-2 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded border px-2 py-0.5 text-[10px] font-extrabold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <span className="text-[11px] font-extrabold text-slate-700 tabular-nums">
                                {m.overallScore}점
                              </span>
                            </div>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {m.alreadyInCatalog ? (
                                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                  카탈로그 보유중
                                </span>
                              ) : canImport ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={importingKey !== null}
                                    onClick={() => void handleImport(m, 1)}
                                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-800 hover:border-[#0F4C3A] hover:text-[#0F4C3A] disabled:opacity-50"
                                  >
                                    <PlusCircle className="h-3 w-3" />
                                    {importingKey === `${m.supplierItemNo}-1` ? '적재중' : '단품 비공개적재'}
                                  </button>
                                  {m.bundle2Pack?.passesMargin && (
                                    <button
                                      type="button"
                                      disabled={importingKey !== null}
                                      onClick={() => void handleImport(m, 2)}
                                      className="inline-flex items-center gap-1 rounded bg-[#0F4C3A] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
                                    >
                                      <Layers className="h-3 w-3" />
                                      {importingKey === `${m.supplierItemNo}-2` ? '적재중' : '2개입 세트적재'}
                                    </button>
                                  )}
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
