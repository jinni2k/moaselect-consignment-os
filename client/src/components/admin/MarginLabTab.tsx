import { useEffect, useState } from 'react';
import type { MarginBreakdown, MarginPolicy, SalesChannel } from '@shared/types';
import { Calculator, Save, Shield } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/apiClient';
import { formatKrw, formatPercent } from '../../lib/formatters';

interface Props {
  policy: MarginPolicy;
  isAuthenticated: boolean;
  onRequireAuth: (reason: string) => void;
  onPolicySaved: () => void;
  onNotify: (msg: string) => void;
}

const CHANNEL_LABELS: Record<SalesChannel, string> = {
  OWN_MALL: '내부 마진 기준가 (참고)',
  COUPANG_WING: '쿠팡 윙',
  NAVER_SMARTSTORE: '스마트스토어',
  ELEVEN_ST: '11번가',
  GMARKET_AUCTION: 'G마켓·옥션',
  KAKAO_TALKSTORE: '톡스토어',
  LOTTE_ON: '롯데온',
};

export function MarginLabTab({ policy, isAuthenticated, onRequireAuth, onPolicySaved, onNotify }: Props) {
  const [form, setForm] = useState<MarginPolicy>(policy);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(policy);
  }, [policy]);

  // Simulator inputs
  const [supplyPrice, setSupplyPrice] = useState(11000);
  const [supplierShip, setSupplierShip] = useState(2500);
  const [marketRef, setMarketRef] = useState(29900);
  const [categoryName, setCategoryName] = useState('주방·생활용품');
  const [taxInvoice, setTaxInvoice] = useState(true);
  const [simResult, setSimResult] = useState<Record<
    SalesChannel,
    { sellingPriceKrw: number; customerShippingFeeKrw: number; margin: MarginBreakdown }
  > | null>(null);

  const runSimulation = async (e?: React.FormEvent) => {
    e?.preventDefault();
    try {
      const res = await apiRequest<{
        multiChannel: Record<
          SalesChannel,
          { sellingPriceKrw: number; customerShippingFeeKrw: number; margin: MarginBreakdown }
        >;
      }>('/api/admin/margin/simulate', {
        method: 'POST',
        admin: true,
        body: {
          supplyPriceKrw: supplyPrice,
          supplierShippingFeeKrw: supplierShip,
          marketReferencePriceKrw: marketRef,
          taxInvoiceAvailable: taxInvoice,
          categoryName,
          salesChannel: 'OWN_MALL',
        },
      });
      setSimResult(res.multiChannel);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '시뮬레이션 오류');
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth('마진 방어 정책 수정 및 전 상품 재계산은 어드민 로그인 후 저장할 수 있습니다.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/admin/policy', {
        method: 'PUT',
        admin: true,
        body: form,
      });
      onNotify('마진 방어 정책 저장 및 전 상품 실시간 재평가 완료');
      onPolicySaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : '정책 저장 실패');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 7-Channel Reverse Margin Calculator */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-[#0F4C3A]" />
          <h3 className="text-sm font-extrabold text-slate-900">
            7대 판매 채널 실시간 마진 역산 시뮬레이터 (부가세 · 수수료 · 배송비 3.3% · 충당금 완전자동 반영)
          </h3>
        </div>

        <form onSubmit={runSimulation} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">도매 공급가(원)</label>
            <input
              type="number"
              value={supplyPrice}
              onChange={(e) => setSupplyPrice(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">공급사 배송비(원)</label>
            <input
              type="number"
              value={supplierShip}
              onChange={(e) => setSupplierShip(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">시중 기준가(원)</label>
            <input
              type="number"
              value={marketRef}
              onChange={(e) => setMarketRef(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">카테고리</label>
            <select
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-0 text-xs leading-normal"
            >
              {[
                '주방·생활용품',
                '디지털·PC주변',
                '수납·정리',
                '홈데코·조명',
                '캠핑·아웃도어',
                '차량용품',
                '반려동물',
                '건강·피트니스',
              ].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <label className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={taxInvoice}
                onChange={(e) => setTaxInvoice(e.target.checked)}
              />
              세금계산서 발행
            </label>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="btn-press h-10 w-full rounded-xl bg-[#0F4C3A] text-xs font-extrabold text-white hover:bg-[#0B3B2D]"
            >
              7채널 동시 역산
            </button>
          </div>
        </form>

        {simResult && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                  <th className="py-2 font-bold">판매 채널</th>
                  <th className="py-2 text-right font-bold">역산 판매가</th>
                  <th className="py-2 text-right font-bold">PG/채널수수료</th>
                  <th className="py-2 text-right font-bold">배송수수료</th>
                  <th className="py-2 text-right font-bold">실납부 부가세</th>
                  <th className="py-2 text-right font-bold">반품·마케팅충당</th>
                  <th className="py-2 text-right font-bold">실질 순이익</th>
                  <th className="py-2 text-right font-bold">순마진율</th>
                  <th className="py-2 text-right font-bold">시중가비율</th>
                  <th className="py-2 text-right font-bold">판정</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {(Object.keys(simResult) as SalesChannel[]).map((ch) => {
                  const row = simResult[ch];
                  const m = row.margin;
                  return (
                    <tr key={ch}>
                      <td className="py-2.5 font-bold text-slate-900">{CHANNEL_LABELS[ch]}</td>
                      <td className="py-2.5 text-right font-extrabold text-slate-900">
                        {formatKrw(row.sellingPriceKrw)}
                      </td>
                      <td className="py-2.5 text-right text-slate-600">
                        {formatKrw(m.pgFeeKrw + m.channelFeeKrw)}
                      </td>
                      <td className="py-2.5 text-right text-slate-600">
                        {formatKrw(m.shippingCommissionFeeKrw)}
                      </td>
                      <td className="py-2.5 text-right text-slate-600">{formatKrw(m.vatPayableKrw)}</td>
                      <td className="py-2.5 text-right text-slate-600">
                        {formatKrw(m.returnReserveKrw + m.marketingAllowanceKrw)}
                      </td>
                      <td className="py-2.5 text-right font-extrabold text-[#0F4C3A]">
                        {formatKrw(m.netProfitKrw)}
                      </td>
                      <td className="py-2.5 text-right font-bold text-[#0F4C3A]">
                        {formatPercent(m.netMarginRate)}
                      </td>
                      <td className="py-2.5 text-right text-slate-700">
                        {(m.marketPriceRatio * 100).toFixed(1)}%
                      </td>
                      <td className="py-2.5 text-right">
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                            m.isMarginSafe
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-rose-200 bg-rose-50 text-rose-800'
                          }`}
                        >
                          {m.isMarginSafe ? '등록적합' : '차단'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Global Margin Policy & Autonomous Guardrails */}
      <form
        onSubmit={handleSavePolicy}
        className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#0F4C3A]" />
            <h3 className="text-sm font-extrabold text-slate-900">
              전역 마진 방어선 및 자율화 정책 설정
            </h3>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-extrabold text-white hover:bg-slate-800"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? '적용 중...' : '정책 저장 및 전 상품 재계산'}
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">과세 유형</label>
            <select
              value={form.taxRegime}
              onChange={(e) =>
                setForm({ ...form, taxRegime: e.target.value as MarginPolicy['taxRegime'] })
              }
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 py-0 text-xs leading-normal"
            >
              <option value="GENERAL">일반과세자 (매출세액 - 매입세액)</option>
              <option value="SIMPLIFIED">간이과세자 (소매업 부가가치율 15%)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              목표 순마진율 (%)
            </label>
            <input
              type="number"
              step="1"
              value={Math.round(form.targetNetMarginRate * 100)}
              onChange={(e) =>
                setForm({ ...form, targetNetMarginRate: Number(e.target.value) / 100 })
              }
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              절대 방어선 순마진율 (%)
            </label>
            <input
              type="number"
              step="1"
              value={Math.round(form.hardFloorMarginRate * 100)}
              onChange={(e) =>
                setForm({ ...form, hardFloorMarginRate: Number(e.target.value) / 100 })
              }
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              건당 최소 절대 순이익 (원)
            </label>
            <input
              type="number"
              step="500"
              value={form.minNetProfitKrw}
              onChange={(e) => setForm({ ...form, minNetProfitKrw: Number(e.target.value) })}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              시중가 대비 상한 비율 (%)
            </label>
            <input
              type="number"
              step="1"
              value={Math.round(form.maxMarketPriceRatio * 100)}
              onChange={(e) =>
                setForm({ ...form, maxMarketPriceRatio: Number(e.target.value) / 100 })
              }
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">끝단가 규칙</label>
            <select
              value={form.psychologicalEnding}
              onChange={(e) =>
                setForm({
                  ...form,
                  psychologicalEnding: e.target.value as MarginPolicy['psychologicalEnding'],
                })
              }
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 py-0 text-xs leading-normal"
            >
              <option value="END_900">900원 엔딩 (예: 22,900원)</option>
              <option value="ROUND_100">100원 단위 올림</option>
              <option value="NONE">정밀 원단위</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              안전재고 최소 임계치 (개)
            </label>
            <input
              type="number"
              value={form.minStockThreshold}
              onChange={(e) => setForm({ ...form, minStockThreshold: Number(e.target.value) })}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              도매꾹 예치금 최소 안전잔고 (원)
            </label>
            <input
              type="number"
              step="50000"
              value={form.minEmoneyBalanceKrw}
              onChange={(e) => setForm({ ...form, minEmoneyBalanceKrw: Number(e.target.value) })}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-2.5 border-t border-slate-200 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ['autoPublishPassingItems', '합격 상품 자동 진열'],
              ['autoRepriceEnabled', '원가 변동 자동 재가격'],
              ['autoPauseOnMarginBreach', '역마진 0초 판매중지'],
              ['autoDispatchOrders', '결제 즉시 공급사 자동발주'],
              ['autoHandleClaims', '클레임·무료반품 자동정산'],
              ['autoRespondCs', 'CS 24h SLA 즉시 자동응답'],
              ['autoPruneLowPerformers', '저성과·고반품 자동 도태'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800"
            >
              <input
                type="checkbox"
                checked={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
      </form>
    </div>
  );
}
