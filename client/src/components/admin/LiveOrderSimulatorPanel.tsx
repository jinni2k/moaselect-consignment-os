import { useMemo, useState } from 'react';
import type {
  OrderSimulationReport,
  OrderSimulationStageEvent,
  SalesChannel,
  StoreProduct,
} from '@shared/types';
import {
  CheckCircle2,
  Circle,
  Loader2,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { buildApiUrl, getAdminAuthHeaders } from '../../lib/apiClient';
import { formatKrw, formatPercent, PRODUCT_STATUS_LABELS } from '../../lib/formatters';

interface Props {
  products: StoreProduct[];
  onNotify: (msg: string) => void;
}

const CHANNEL_OPTIONS: Array<{ value: SalesChannel; label: string }> = [
  { value: 'COUPANG_WING', label: '쿠팡 윙 (Coupang Wing)' },
  { value: 'NAVER_SMARTSTORE', label: '네이버 스마트스토어' },
  { value: 'OWN_MALL', label: '내부 마진 기준가 (참고)' },
];

export function LiveOrderSimulatorPanel({ products, onNotify }: Props) {
  const defaultProduct = useMemo(
    () => products.find((p) => p.catalogCode === 'NO. 035') ?? products[0],
    [products],
  );
  const [selectedProductId, setSelectedProductId] = useState<string>(defaultProduct?.id ?? '');
  const [channel, setChannel] = useState<SalesChannel>('COUPANG_WING');
  const [quantity, setQuantity] = useState<number>(1);
  const [includeStockout, setIncludeStockout] = useState<boolean>(true);
  const [running, setRunning] = useState<boolean>(false);
  const [stages, setStages] = useState<OrderSimulationStageEvent[]>([]);
  const [report, setReport] = useState<OrderSimulationReport | null>(null);

  const activeProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? defaultProduct,
    [products, selectedProductId, defaultProduct],
  );
  const [selectedOptionCode, setSelectedOptionCode] = useState<string>('');
  const effectiveOptionCode =
    selectedOptionCode && activeProduct?.options.some((o) => o.optionCode === selectedOptionCode)
      ? selectedOptionCode
      : activeProduct?.options[0]?.optionCode ?? '';

  const completedCount = stages.filter((s) => s.status === 'PASSED' || s.status === 'FAILED').length;
  const totalExpected = includeStockout ? 10 : 9;
  const progressPct = Math.min(100, Math.round((completedCount / totalExpected) * 100));

  const runLiveStreamSimulation = async () => {
    if (!activeProduct) {
      onNotify('시뮬레이션할 상품이 없습니다.');
      return;
    }
    setRunning(true);
    setStages([]);
    setReport(null);

    try {
      const res = await fetch(buildApiUrl('/api/admin/simulation/order-lifecycle/stream'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          ...getAdminAuthHeaders(),
        },
        body: JSON.stringify({
          productId: activeProduct.id,
          channel,
          optionCode: effectiveOptionCode || undefined,
          quantity,
          includeStockoutGuardTest: includeStockout,
          stepDelayMs: 220,
        }),
      });

      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => '');
        throw new Error(`시뮬레이션 스트림 시작 실패 (${res.status}): ${text.slice(0, 140)}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let currentEvent = 'message';

      const processBlock = (block: string) => {
        const lines = block.split(/\r?\n/);
        let eventName = currentEvent;
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) return;
        const rawJson = dataLines.join('\n');
        try {
          const parsed = JSON.parse(rawJson) as Record<string, unknown>;
          if (eventName === 'stage') {
            const stageEvt = parsed as unknown as OrderSimulationStageEvent;
            setStages((prev) => {
              const idx = prev.findIndex((s) => s.stageId === stageEvt.stageId);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = stageEvt;
                return next;
              }
              return [...prev, stageEvt];
            });
          } else if (eventName === 'complete' && parsed.report) {
            const rep = parsed.report as OrderSimulationReport;
            setReport(rep);
            onNotify(
              `전과정 자동화 시뮬레이션 완료 (${rep.catalogCode} · ${rep.stages.length}단계 ${
                rep.allPassed ? '전체 통과' : '점검 필요'
              } · 실현 순이익 ${formatKrw(rep.realizedNetProfitKrw)})`,
            );
          } else if (eventName === 'error') {
            onNotify(String(parsed.message ?? '시뮬레이션 오류'));
          }
        } catch {
          // Ignore malformed keepalive frame
        }
        currentEvent = 'message';
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          if (part.trim()) processBlock(part);
        }
      }
      if (buffer.trim()) processBlock(buffer);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '실시간 시뮬레이션 실행 실패');
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold tracking-wider text-[#0F4C3A]">
            LIVE AUTOPILOT VERIFICATION
          </div>
          <h3 className="mt-0.5 text-sm font-extrabold text-slate-900">
            실시간 매수 · 자동발주 · 발주확인 · 송장역전송 · 부가세 정산 전과정 시뮬레이터
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            실제 운영 원장을 오염시키지 않고 고객 결제부터 공급사 자동발주·송장 역전송·부가세 정산·품절 0원 환불 가드까지 10단계를 실시간 스트리밍으로 검증합니다.
          </p>
        </div>
        <button
          type="button"
          disabled={running || !activeProduct}
          onClick={() => void runLiveStreamSimulation()}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0F4C3A] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
        >
          {running ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          {running ? `실시간 실행 중 (${completedCount}/${totalExpected})` : '10단계 실시간 시뮬레이션 실행'}
        </button>
      </div>

      {/* Controls */}
      <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-600">대상 상품</label>
          <select
            value={activeProduct?.id ?? ''}
            onChange={(e) => {
              setSelectedProductId(e.target.value);
              setSelectedOptionCode('');
            }}
            disabled={running}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-0 text-xs font-semibold leading-normal text-slate-900"
          >
            {products.map((p) => {
              const label = PRODUCT_STATUS_LABELS[p.status]?.label ?? p.status;
              const shortTitle = p.title.length > 24 ? `${p.title.slice(0, 24)}…` : p.title;
              return (
                <option key={p.id} value={p.id}>
                  {p.catalogCode} · {shortTitle} ({label})
                </option>
              );
            })}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-600">가상 매수 채널</label>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as SalesChannel)}
            disabled={running}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
          >
            {CHANNEL_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-600">선택 옵션 / 수량</label>
          <div className="flex gap-1.5">
            <select
              value={effectiveOptionCode}
              onChange={(e) => setSelectedOptionCode(e.target.value)}
              disabled={running}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900"
            >
              {(activeProduct?.options ?? []).map((o) => (
                <option key={o.optionCode} value={o.optionCode}>
                  {o.optionName}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={10}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
              disabled={running}
              className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-xs font-bold tabular-nums text-slate-900"
            />
          </div>
        </div>

        <div className="flex items-end">
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={includeStockout}
              onChange={(e) => setIncludeStockout(e.target.checked)}
              disabled={running}
              className="h-3.5 w-3.5 accent-[#0F4C3A]"
            />
            <span>10단계 품절 0원 환불 가드 포함</span>
          </label>
        </div>
      </div>

      {/* Live Progress Bar */}
      {(running || stages.length > 0) && (
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700">
              실시간 자동화 검증 진행률 ({completedCount}/{totalExpected}단계)
            </span>
            <span className="tabular-nums text-[#0F4C3A]">{progressPct}%</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-[#0F4C3A] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Real-time Stage Feed */}
      {stages.length > 0 && (
        <div className="mt-4 space-y-2">
          {stages.map((st) => (
            <div
              key={st.stageId}
              className={`rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                st.status === 'PASSED'
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : st.status === 'FAILED'
                    ? 'border-rose-200 bg-rose-50/60'
                    : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  {st.status === 'RUNNING' && (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0F4C3A]" />
                  )}
                  {st.status === 'PASSED' && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  )}
                  {st.status === 'FAILED' && (
                    <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                  )}
                  {st.status === 'SKIPPED' && (
                    <Circle className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span>{st.title}</span>
                </div>
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-500">
                  {st.status === 'RUNNING' ? '진행 중' : `${st.durationMs}ms`}
                </span>
              </div>
              <p className="mt-1 pl-6 text-[11.5px] text-slate-700">{st.summary}</p>
            </div>
          ))}
        </div>
      )}

      {/* Final Verified Financial & Operational Summary */}
      {report && (
        <div className="mt-4 rounded-xl border border-[#0F4C3A]/30 bg-[#F7F6F2] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0F4C3A]">
              <ShieldCheck className="h-4 w-4" />
              <span>
                시뮬레이션 최종 판정 — {report.allPassed ? '전 단계 자동화 정상 통과' : '일부 단계 점검 필요'} ({report.simulationId})
              </span>
            </div>
            <span className="text-[11px] font-semibold tabular-nums text-slate-600">
              발주번호 {report.supplierOrderNo ?? '-'} · 송장 {report.courierName} {report.trackingNumber}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5 tabular-nums">
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="text-[10.5px] text-slate-500">고객 총결제액</div>
              <div className="mt-0.5 text-sm font-extrabold text-slate-900">
                {formatKrw(report.totalPaidKrw)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="text-[10.5px] text-slate-500">공급 매입원가</div>
              <div className="mt-0.5 text-sm font-extrabold text-slate-900">
                {formatKrw(report.directCostKrw)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="text-[10.5px] text-slate-500">채널·PG 수수료</div>
              <div className="mt-0.5 text-sm font-extrabold text-slate-900">
                {formatKrw(report.channelFeeKrw)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="text-[10.5px] text-slate-500">예상 납부부가세</div>
              <div className="mt-0.5 text-sm font-extrabold text-slate-900">
                {formatKrw(report.vatPayableKrw)}
              </div>
            </div>
            <div className="rounded-lg border border-[#0F4C3A]/30 bg-white p-2.5">
              <div className="text-[10.5px] font-bold text-[#0F4C3A]">최종 실현 순이익</div>
              <div className="mt-0.5 text-sm font-extrabold text-[#0F4C3A]">
                {formatKrw(report.realizedNetProfitKrw)} ({formatPercent(report.realizedNetMarginRate)})
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
