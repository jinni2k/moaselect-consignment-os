import { useState } from 'react';
import type {
  ClaimRecord,
  CsTicketRecord,
  LedgerEntryRecord,
  OrderRecord,
  StoreProduct,
} from '@shared/types';
import { ChevronDown, ChevronUp, Download, FlaskConical, RefreshCw, Send } from 'lucide-react';
import { apiRequest, buildApiUrl, getAdminAuthHeaders } from '../../lib/apiClient';
import {
  CLAIM_REASON_LABELS,
  formatDateTime,
  formatKrw,
  formatPercent,
  ORDER_STATUS_LABELS,
} from '../../lib/formatters';
import { LiveOrderSimulatorPanel } from './LiveOrderSimulatorPanel';

interface Props {
  products: StoreProduct[];
  orders: OrderRecord[];
  claims: ClaimRecord[];
  tickets: CsTicketRecord[];
  ledger: LedgerEntryRecord[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function OperationsAndLedgerTab({
  products,
  orders,
  claims,
  tickets,
  ledger,
  onRefresh,
  onNotify,
}: Props) {
  const [pollingOrders, setPollingOrders] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);

  const handlePollMarketplaceOrders = async () => {
    setPollingOrders(true);
    try {
      const res = await apiRequest<{
        coupang: { fetchedCount: number; ingestedCount: number; dispatchedCount: number; message: string };
        naver: { fetchedCount: number; ingestedCount: number; dispatchedCount: number; message: string };
      }>('/api/admin/orders/poll-channels', {
        method: 'POST',
        admin: true,
        body: { hoursBack: 24, autoDispatch: true },
      });
      onNotify(
        `마켓 주문 수집 완료 — 쿠팡 신규 ${res.coupang.ingestedCount}건(발주 ${res.coupang.dispatchedCount}건) / 네이버 신규 ${res.naver.ingestedCount}건(발주 ${res.naver.dispatchedCount}건)`,
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '마켓 주문 수집 실패');
    } finally {
      setPollingOrders(false);
    }
  };

  const handleManualDispatch = async (orderId: string) => {
    try {
      await apiRequest(`/api/admin/orders/${orderId}/dispatch`, {
        method: 'POST',
        admin: true,
      });
      onNotify('공급사 발주 재시도 완료');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '발주 실패');
    }
  };

  const handleCloseCs = async (ticket: CsTicketRecord) => {
    try {
      await apiRequest(`/api/admin/cs/${ticket.id}`, {
        method: 'PATCH',
        admin: true,
        body: {
          reply: ticket.autoReply || '담당 운영자 확인 및 처리 완료되었습니다.',
        },
      });
      onNotify('CS 티켓 최종 마감 처리 완료');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CS 마감 실패');
    }
  };

  const downloadCsv = async () => {
    try {
      const res = await fetch(buildApiUrl('/api/admin/ledger/export.csv'), {
        headers: getAdminAuthHeaders(),
      });
      if (!res.ok) {
        throw new Error(`CSV 다운로드 실패 (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `moaselect-vat-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CSV 다운로드 실패');
    }
  };

  return (
    <div className="space-y-6">
      {/* Real Orders Pipeline (Top Priority) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900">
            실시간 주문 · 자동 발주 · 송장 추적 파이프라인 ({orders.length}건)
          </h3>
          <button
            type="button"
            disabled={pollingOrders}
            onClick={handlePollMarketplaceOrders}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F4C3A] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${pollingOrders ? 'animate-spin' : ''}`} />
            {pollingOrders ? '쿠팡·네이버 주문 수집 중...' : '쿠팡·네이버 신규주문 수집·자동발주'}
          </button>
        </div>
        {orders.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            아직 수집된 쿠팡·네이버 실주문이 없습니다. 상단 버튼으로 최근 24시간 신규 주문을 조회할 수 있습니다.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                  <th className="py-2 pr-3 font-bold">주문번호 / 일시</th>
                  <th className="px-3 py-2 font-bold">상태</th>
                  <th className="px-3 py-2 font-bold">주문자 / 지역</th>
                  <th className="px-3 py-2 text-right font-bold">결제액</th>
                  <th className="px-3 py-2 text-right font-bold">예상순이익(마진)</th>
                  <th className="px-4 py-2 font-bold">공급발주 / 송장</th>
                  <th className="py-2 pl-3 text-right font-bold">제어</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {orders.map((ord) => {
                  const st = ORDER_STATUS_LABELS[ord.status] ?? {
                    label: ord.status,
                    tone: 'bg-slate-100 text-slate-700',
                  };
                  return (
                    <tr key={ord.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-slate-900">{ord.orderNumber}</div>
                        <div className="text-[11px] text-slate-500">
                          {formatDateTime(ord.createdAt)} · {ord.salesChannel}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${st.tone}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-800">{ord.customerName}</div>
                        <div className="text-[11px] text-slate-500">
                          {ord.isRemoteArea ? '제주·도서산간(+추가비)' : '일반지역'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                        {formatKrw(ord.totalPaidKrw)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="font-extrabold text-[#0F4C3A]">
                          {formatKrw(ord.estimatedNetProfitKrw)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatPercent(ord.estimatedNetMarginRate)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-600">
                        <div>발주: {ord.supplierOrderNo ?? '-'}</div>
                        <div>
                          송장: {ord.trackingNumber ? `${ord.courierName} ${ord.trackingNumber}` : '대기중'}
                        </div>
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        {(ord.status === 'PAID' ||
                          ord.status === 'AWAITING_EMONEY' ||
                          ord.status === 'MARGIN_HOLD') && (
                          <button
                            type="button"
                            onClick={() => handleManualDispatch(ord.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0F4C3A] px-2.5 py-1 text-[11px] font-bold text-white"
                          >
                            <Send className="h-3 w-3" />
                            재발주
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Claims & CS Split Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-extrabold text-slate-900">
            클레임(취소·무료반품·교환) 자동 귀책 정산 ({claims.length}건)
          </h3>
          {claims.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">접수된 클레임이 없습니다.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {claims.map((c) => (
                <div key={c.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-900 tabular-nums">
                      {c.orderNumber} · {c.type}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                        c.fault === 'SUPPLIER'
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {c.fault === 'SUPPLIER' ? '공급사귀책 · 고객0원무료' : '고객단순변심'}
                    </span>
                  </div>
                  <div className="mt-1 font-semibold text-slate-700">
                    {CLAIM_REASON_LABELS[c.reason] ?? c.reason}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600">{c.resolutionNote}</div>
                  <div className="mt-2 flex gap-4 text-[11px] font-bold tabular-nums">
                    <span className="text-[#0F4C3A]">환불액: {formatKrw(c.refundAmountKrw)}</span>
                    <span className="text-slate-600">차감배송비: {formatKrw(c.deductedShippingFeeKrw)}</span>
                    {c.supplierClaimRef && (
                      <span className="text-amber-800">공급클레임: {c.supplierClaimRef}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-extrabold text-slate-900">
            고객 CS 24시간 SLA 자동응답 & 에스컬레이션 ({tickets.length}건)
          </h3>
          {tickets.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">접수된 CS 문의가 없습니다.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {tickets.map((t) => (
                <div key={t.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      [{t.category}] {t.subject}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                        t.status === 'ESCALATED'
                          ? 'border-rose-300 bg-rose-50 text-rose-800'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">{t.message}</p>
                  {t.autoReply && (
                    <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] text-slate-700">
                      <strong className="text-[#0F4C3A]">자동 답변:</strong> {t.autoReply}
                    </div>
                  )}
                  {t.status !== 'CLOSED' && (
                    <button
                      type="button"
                      onClick={() => handleCloseCs(t)}
                      className="mt-2 rounded border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-800 hover:bg-slate-100"
                    >
                      확인·마감 완료
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Accounting Ledger & VAT Export */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              복식 손익 원장 및 부가세 세무 증빙 ({ledger.length}건)
            </h3>
            <p className="text-xs text-slate-500">
              모든 주문 매출·도매매입·배송비·PG/채널수수료·부가세·클레임손실을 분개 단위로 자동 집계합니다.
            </p>
          </div>
          <button
            type="button"
            onClick={downloadCsv}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-extrabold text-white hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            부가세 신고용 CSV 다운로드
          </button>
        </div>

        <div className="mt-3 max-h-80 overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[920px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                <th className="py-2 pr-3 font-bold">일시 / 주문번호</th>
                <th className="px-3 py-2 font-bold">유형</th>
                <th className="px-3 py-2 text-right font-bold">매출</th>
                <th className="px-3 py-2 text-right font-bold">매입원가</th>
                <th className="px-3 py-2 text-right font-bold">수수료</th>
                <th className="px-3 py-2 text-right font-bold">예상부가세</th>
                <th className="px-3 py-2 text-right font-bold">실질순이익</th>
                <th className="py-2 pl-4 font-bold">세금계산서 / 정산</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                    기록된 손익 원장 분개가 없습니다. 실주문 또는 예치금 변동이 발생하면 자동으로 기록됩니다.
                  </td>
                </tr>
              ) : (
                ledger.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-3">
                      <div className="font-bold text-slate-900">{e.orderNumber}</div>
                      <div className="text-[10px] text-slate-400">{formatDateTime(e.createdAt)}</div>
                    </td>
                    <td className="px-3 py-2 text-[11px] font-semibold text-slate-700">{e.entryType}</td>
                    <td className="px-3 py-2 text-right">{formatKrw(e.grossRevenueKrw)}</td>
                    <td className="px-3 py-2 text-right">{formatKrw(e.supplyCostKrw)}</td>
                    <td className="px-3 py-2 text-right">{formatKrw(e.pgFeeKrw + e.channelFeeKrw)}</td>
                    <td className="px-3 py-2 text-right">{formatKrw(e.vatPayableKrw)}</td>
                    <td
                      className={`px-3 py-2 text-right font-extrabold ${
                        e.netProfitKrw >= 0 ? 'text-[#0F4C3A]' : 'text-rose-700'
                      }`}
                    >
                      {formatKrw(e.netProfitKrw)}
                    </td>
                    <td className="py-2 pl-4 text-[11px] text-slate-600">
                      {e.taxInvoiceStatus} · {e.settled ? '정산확정' : '정산대기'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Collapsible 10-Stage Virtual Order Verification Simulator */}
      <section className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-slate-600" />
            <div>
              <div className="text-xs font-extrabold text-slate-800">
                10단계 가상 시뮬레이션 검증 도구 (운영 원장 미반영)
              </div>
              <div className="text-[11px] text-slate-500">
                실주문 데이터를 오염시키지 않고 결제·자동발주·송장·부가세·품절 0원 환불 가드를 시험할 때만 펼쳐 사용합니다.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowSimulator((prev) => !prev)}
            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            {showSimulator ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                시뮬레이터 접기
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                시뮬레이터 열기
              </>
            )}
          </button>
        </div>
        {showSimulator && (
          <div className="mt-4">
            <LiveOrderSimulatorPanel products={products} onNotify={onNotify} />
          </div>
        )}
      </section>
    </div>
  );
}
