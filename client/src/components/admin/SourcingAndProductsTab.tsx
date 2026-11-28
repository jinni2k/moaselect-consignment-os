import { useState } from 'react';
import type { StoreProduct, SupplierDirectoryEntry } from '@shared/types';
import {
  AlertOctagon,
  Code2,
  PackageX,
  RefreshCcw,
  Search,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import {
  formatKrw,
  formatPercent,
  PRODUCT_STATUS_LABELS,
  SUPPLIER_SOURCE_LABELS,
} from '../../lib/formatters';

interface SourcingAudit {
  id: string;
  supplierItemNo: string;
  title: string;
  categoryName: string;
  supplyPriceKrw: number;
  recommendedSellingPriceKrw: number;
  netProfitKrw: number;
  netMarginRate: number;
  totalScore: number;
  verdict: 'PUBLISHED' | 'REVIEW_QUEUE' | 'REJECTED';
  summaryReason: string;
  evaluatedAt: string;
}

interface Props {
  products: StoreProduct[];
  audits: SourcingAudit[];
  suppliers: SupplierDirectoryEntry[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function SourcingAndProductsTab({
  products,
  audits,
  suppliers,
  onRefresh,
  onNotify,
}: Props) {
  const [keyword, setKeyword] = useState('');
  const [itemUrlOrNo, setItemUrlOrNo] = useState('');
  const [running, setRunning] = useState(false);
  const [payloadModal, setPayloadModal] = useState<{
    title: string;
    coupang: unknown;
    naver: unknown;
  } | null>(null);

  const handleRunSourcing = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    try {
      const res = await apiRequest<{
        scannedCount: number;
        publishedCount: number;
        rejectedCount: number;
      }>('/api/admin/sourcing/run', {
        method: 'POST',
        admin: true,
        body: {
          keyword: keyword.trim() || undefined,
          supplierItemUrlOrNo: itemUrlOrNo.trim() || undefined,
          limit: 30,
        },
      });
      onNotify(
        `소싱 스캔 ${res.scannedCount}건 완료: 자동진열 ${res.publishedCount}건 / 탈락 ${res.rejectedCount}건`,
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '소싱 실행 실패');
    } finally {
      setRunning(false);
    }
  };

  const triggerShock = async (
    supplierItemNo: string,
    action: 'PRICE_HIKE' | 'OUT_OF_STOCK' | 'RESTOCK' | 'PHANTOM_STOCKOUT',
  ) => {
    try {
      await apiRequest('/api/admin/simulator/shock', {
        method: 'POST',
        admin: true,
        body: {
          supplierItemNo,
          action,
          value: action === 'PRICE_HIKE' ? 2.1 : action === 'RESTOCK' ? 140 : undefined,
        },
      });
      onNotify(`[${supplierItemNo}] ${action} 실시간 방어 테스트 실행 완료`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '시뮬레이션 오류');
    }
  };

  const inspectChannelPayloads = async (product: StoreProduct) => {
    try {
      const res = await apiRequest<{
        results: Array<{
          coupang: { payload: unknown };
          naver: { payload: unknown };
        }>;
      }>('/api/admin/channels/sync', {
        method: 'POST',
        admin: true,
        body: { productId: product.id },
      });
      const first = res.results[0];
      if (first) {
        setPayloadModal({
          title: `${product.catalogCode} ${product.title}`,
          coupang: first.coupang.payload,
          naver: first.naver.payload,
        });
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '페이로드 조회 실패');
    }
  };

  return (
    <div className="space-y-6">
      {/* 5 Wholesale Suppliers Directory */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-extrabold text-slate-900">
          국내 5대 위탁 소싱처 통합 허브 및 실시간 재고 안정성 현황
        </h3>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          {suppliers.map((sup) => (
            <div
              key={sup.source}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-slate-900">{sup.name.split(' ')[0]}</span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  연동중
                </span>
              </div>
              <div className="mt-1 text-[11px] font-semibold text-[#0F4C3A]">
                {sup.stockSyncSupport}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-slate-600">{sup.strengths}</p>
              <div className="mt-2 border-t border-slate-200 pt-2 text-[11px] text-slate-500 tabular-nums">
                유령재고 사고: <strong className={sup.phantomStockoutIncidents > 0 ? 'text-rose-700' : 'text-slate-800'}>{sup.phantomStockoutIncidents}건</strong>
              </div>
            </div>
          ))}
        </div>

        {/* Auto-Sourcing Runner */}
        <form
          onSubmit={handleRunSourcing}
          className="mt-4 grid gap-3 border-t border-slate-200 pt-4 md:grid-cols-12"
        >
          <div className="md:col-span-4">
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="키워드 스캔 (비우면 전체 베스트 소싱)"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-[#0F4C3A] focus:outline-none"
            />
          </div>
          <div className="md:col-span-5">
            <input
              value={itemUrlOrNo}
              onChange={(e) => setItemUrlOrNo(e.target.value)}
              placeholder="도매꾹 URL(https://www.domeggook.com/39012841) 또는 상품번호 직접 소싱"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-[#0F4C3A] focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={running}
              className="btn-press inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F4C3A] text-xs font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {running ? '6단계 자동 심사 중...' : '자동 소싱·마진 선별 실행'}
            </button>
          </div>
        </form>
      </section>

      {/* Live Products + Real-Time Inventory & Margin Shock Test Controls */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              등록 상품 · 실시간 재고 · 7대 채널 동기화 및 마진 방어선 관리 ({products.length}건)
            </h3>
            <p className="text-xs text-slate-500">
              각 상품의 실시간 충격 테스트 버튼으로 원가 급등(서킷브레이커), 품절(7채널 0초 차단), 유령재고(0원 무료환불)를 즉시 검증할 수 있습니다.
            </p>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                <th className="py-2.5 pr-4 font-bold">코드 / 상품명</th>
                <th className="px-3 py-2.5 font-bold">상태</th>
                <th className="px-3 py-2.5 text-right font-bold">공급가</th>
                <th className="px-3 py-2.5 text-right font-bold">판매가</th>
                <th className="px-3 py-2.5 text-right font-bold">실질순이익(마진율)</th>
                <th className="px-3 py-2.5 text-right font-bold">실시간재고</th>
                <th className="px-4 py-2.5 font-bold">7채널 연동</th>
                <th className="py-2.5 pl-3 text-right font-bold">실시간 방어 테스트 · API</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {products.map((p) => {
                const st = PRODUCT_STATUS_LABELS[p.status] ?? {
                  label: p.status,
                  tone: 'bg-slate-100 text-slate-700',
                };
                const syncedChCount = p.channelPlans.filter((cp) => cp.status === 'SYNCED').length;
                return (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {p.catalogCode}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-500">
                          {SUPPLIER_SOURCE_LABELS[p.supplierSource] ?? p.supplierSource} #{p.supplierItemNo}
                        </span>
                      </div>
                      <div className="mt-1 max-w-xs truncate font-bold text-slate-900">
                        {p.title}
                      </div>
                      <div className="mt-0.5 max-w-xs truncate text-[11px] text-slate-500">
                        {p.statusReason}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className={`inline-block whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-bold ${st.tone}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-slate-700">{formatKrw(p.supplyPriceKrw)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-900">
                      {formatKrw(p.sellingPriceKrw)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <div className="font-extrabold text-[#0F4C3A]">{formatKrw(p.netProfitKrw)}</div>
                      <div className="text-[11px] text-slate-500">{formatPercent(p.netMarginRate)}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-800">{p.stockQty.toLocaleString()}개</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="inline-block whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                        {syncedChCount}/7 채널
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => triggerShock(p.supplierItemNo, 'PRICE_HIKE')}
                          title="원가 2.1배 급등 주입"
                          className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-800 hover:bg-rose-100"
                        >
                          <TrendingUp className="h-3 w-3" />
                          원가급등
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerShock(p.supplierItemNo, 'OUT_OF_STOCK')}
                          title="실시간 품절 주입"
                          className="inline-flex items-center gap-1 rounded border border-orange-200 bg-orange-50 px-2 py-1 text-[10px] font-bold text-orange-800 hover:bg-orange-100"
                        >
                          <PackageX className="h-3 w-3" />
                          품절
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerShock(p.supplierItemNo, 'PHANTOM_STOCKOUT')}
                          title="업체 창고 유령재고 무장"
                          className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                        >
                          <AlertOctagon className="h-3 w-3" />
                          유령재고
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerShock(p.supplierItemNo, 'RESTOCK')}
                          title="재입고 자동 복구"
                          className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          <RefreshCcw className="h-3 w-3" />
                          재입고
                        </button>
                        <button
                          type="button"
                          onClick={() => inspectChannelPayloads(p)}
                          title="쿠팡 윙 / 스마트스토어 API JSON 확인"
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <Code2 className="h-3 w-3" />
                          API JSON
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 6-Gate Screening Audit Log (Shows REJECTED traps transparently!) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-[#0F4C3A]" />
          <h3 className="text-sm font-extrabold text-slate-900">
            6단계 자동 심사 감사 이력 (합격·탈락 사유 투명 공개, 최근 {audits.length}건)
          </h3>
        </div>
        <div className="mt-3 max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                <th className="whitespace-nowrap py-2 pr-3 font-bold">판정</th>
                <th className="px-3 py-2 font-bold">상품번호 / 상품명</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">점수</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">예상순마진</th>
                <th className="py-2 pl-4 font-bold">게이트 판정 사유</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {audits.slice(0, 35).map((aud) => (
                <tr key={aud.id}>
                  <td className="whitespace-nowrap py-2.5 pr-3">
                    <span
                      className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 text-[10px] font-extrabold ${
                        aud.verdict === 'PUBLISHED'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : aud.verdict === 'REVIEW_QUEUE'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-rose-200 bg-rose-50 text-rose-800'
                      }`}
                    >
                      {aud.verdict === 'PUBLISHED'
                        ? '자동진열'
                        : aud.verdict === 'REVIEW_QUEUE'
                          ? '검토대기'
                          : '자동탈락'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-bold text-slate-900">{aud.title}</div>
                    <div className="text-[11px] text-slate-500">
                      #{aud.supplierItemNo} · {aud.categoryName} · 공급가 {formatKrw(aud.supplyPriceKrw)}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-extrabold text-slate-800">
                    {aud.totalScore}점
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold text-[#0F4C3A]">
                    {formatPercent(aud.netMarginRate)}
                  </td>
                  <td className="py-2.5 pl-4 text-[11px] text-slate-600">{aud.summaryReason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {payloadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="text-sm font-extrabold text-slate-900">
                쿠팡 윙 & 네이버 스마트스토어 실규격 API 등록 JSON — {payloadModal.title}
              </div>
              <button
                type="button"
                onClick={() => setPayloadModal(null)}
                className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold"
              >
                닫기
              </button>
            </div>
            <div className="grid gap-4 overflow-y-auto p-5 md:grid-cols-2">
              <div>
                <div className="mb-1.5 text-xs font-extrabold text-[#0F4C3A]">
                  쿠팡 윙 Open API 페이로드 (POST /marketplace/products)
                </div>
                <pre className="max-h-[60vh] overflow-auto rounded-xl bg-slate-900 p-3.5 text-[11px] text-slate-100">
                  {JSON.stringify(payloadModal.coupang, null, 2)}
                </pre>
              </div>
              <div>
                <div className="mb-1.5 text-xs font-extrabold text-slate-900">
                  네이버 스마트스토어 커머스 API 페이로드 (originProduct)
                </div>
                <pre className="max-h-[60vh] overflow-auto rounded-xl bg-slate-900 p-3.5 text-[11px] text-slate-100">
                  {JSON.stringify(payloadModal.naver, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
