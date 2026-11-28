import { useState } from 'react';
import type { ClaimReason, ClaimRecord, ClaimType, CsTicketRecord, OrderRecord } from '@shared/types';
import { MessageSquare, PackageSearch, RotateCcw, Search, X } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import {
  CLAIM_REASON_LABELS,
  formatDateTime,
  formatKrw,
  ORDER_STATUS_LABELS,
} from '../../lib/formatters';

interface Props {
  initialOrderNumber?: string;
  onClose: () => void;
}

export function OrderTrackingAndCsModal({ initialOrderNumber = '', onClose }: Props) {
  const [tab, setTab] = useState<'TRACK' | 'CLAIM' | 'CS'>('TRACK');
  const [orderNumber, setOrderNumber] = useState(initialOrderNumber);
  const [phone, setPhone] = useState('010-4821-7790');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Claim state
  const [claimType, setClaimType] = useState<ClaimType>('RETURN');
  const [claimReason, setClaimReason] = useState<ClaimReason>('SUPPLIER_STOCKOUT_ERROR');
  const [claimDetail, setClaimDetail] = useState('공급사 재고 오류로 상품이 오출고되어 무료 반품 신청합니다.');
  const [claimResult, setClaimResult] = useState<ClaimRecord | null>(null);

  // CS state
  const [csName, setCsName] = useState('김도현');
  const [csEmail, setCsEmail] = useState('buyer@moaselect.kr');
  const [csSubject, setCsSubject] = useState('배송 및 송장번호 확인 부탁드립니다');
  const [csMessage, setCsMessage] = useState('주문한 상품 송장번호와 출고 예정일을 알고 싶습니다.');
  const [csResult, setCsResult] = useState<CsTicketRecord | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLookupError(null);
    try {
      const qs = new URLSearchParams();
      if (orderNumber.trim()) qs.set('orderNumber', orderNumber.trim());
      if (phone.trim()) qs.set('phone', phone.trim());
      const res = await apiRequest<{ orders: OrderRecord[]; claims: ClaimRecord[] }>(
        `/api/store/orders/lookup?${qs.toString()}`,
      );
      setOrders(res.orders);
      setClaims(res.claims);
      if (res.orders.length === 0) {
        setLookupError('조회된 주문 내역이 없습니다.');
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : '조회 실패');
    } finally {
      setLoading(false);
    }
  };

  const handleClaimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLookupError(null);
    try {
      const res = await apiRequest<{ claim: ClaimRecord }>('/api/store/claims', {
        method: 'POST',
        body: {
          orderNumber: orderNumber.trim(),
          customerPhone: phone.trim(),
          type: claimType,
          reason: claimReason,
          customerDetail: claimDetail,
        },
      });
      setClaimResult(res.claim);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : '클레임 접수 실패');
    } finally {
      setLoading(false);
    }
  };

  const handleCsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLookupError(null);
    try {
      const res = await apiRequest<{ ticket: CsTicketRecord }>('/api/store/cs', {
        method: 'POST',
        body: {
          orderNumber: orderNumber.trim() || null,
          customerName: csName,
          customerEmail: csEmail,
          subject: csSubject,
          message: csMessage,
        },
      });
      setCsResult(res.ticket);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'CS 문의 접수 실패');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#DFDDD4] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#ECEAE2] px-6 py-4">
          <h2 className="text-base font-extrabold text-[#14161A]">
            셀프 주문·배송조회 / 무료반품·취소 / 24시간 자동 CS
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="btn-press inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DFDDD4] text-[#5C6068] hover:bg-[#F5F4F0]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 border-b border-[#ECEAE2] bg-[#FAF9F6] p-1.5">
          {[
            { id: 'TRACK' as const, label: '주문·배송 조회', icon: PackageSearch },
            { id: 'CLAIM' as const, label: '취소·반품·교환', icon: RotateCcw },
            { id: 'CS' as const, label: '1:1 자동 CS 문의', icon: MessageSquare },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setLookupError(null);
                }}
                className={`btn-press flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-bold ${
                  active
                    ? 'bg-[#14161A] text-white shadow-xs'
                    : 'text-[#5C6068] hover:bg-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {lookupError && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              {lookupError}
            </div>
          )}

          {tab === 'TRACK' && (
            <div className="space-y-4">
              <form onSubmit={handleLookup} className="grid gap-3 sm:grid-cols-3">
                <input
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  placeholder="주문번호 (선택)"
                  className="h-10 rounded-lg border border-[#DFDDD4] px-3 text-sm focus:border-[#0F4C3A] focus:outline-none"
                />
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="주문자 연락처"
                  className="h-10 rounded-lg border border-[#DFDDD4] px-3 text-sm tabular-nums focus:border-[#0F4C3A] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="btn-press inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0F4C3A] text-xs font-bold text-white hover:bg-[#0B3B2D]"
                >
                  <Search className="h-3.5 w-3.5" />
                  실시간 조회
                </button>
              </form>

              <div className="space-y-3">
                {orders.map((ord) => {
                  const statusMeta = ORDER_STATUS_LABELS[ord.status] ?? {
                    label: ord.status,
                    tone: 'bg-slate-100 text-slate-800',
                  };
                  return (
                    <div
                      key={ord.id}
                      className="rounded-xl border border-[#E5E3DB] bg-[#FAF9F6] p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-[#14161A] tabular-nums">
                          {ord.orderNumber}
                        </span>
                        <span className={`rounded-md border px-2 py-0.5 font-bold ${statusMeta.tone}`}>
                          {statusMeta.label}
                        </span>
                      </div>
                      <div className="mt-2 grid gap-1 text-[#5C6068] tabular-nums">
                        <div>
                          결제금액: <strong className="text-[#14161A]">{formatKrw(ord.totalPaidKrw)}</strong> ({formatDateTime(ord.createdAt)})
                        </div>
                        <div>
                          송장정보:{' '}
                          {ord.trackingNumber
                            ? `${ord.courierName} ${ord.trackingNumber}`
                            : '공급사 출고 준비중 (송장 등록 즉시 자동 통보)'}
                        </div>
                        {ord.notes && <div className="text-[#0F4C3A]">처리내역: {ord.notes}</div>}
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setOrderNumber(ord.orderNumber);
                            setPhone(ord.customerPhone);
                            setTab('CLAIM');
                          }}
                          className="rounded-lg border border-[#DFDDD4] bg-white px-3 py-1.5 text-[11px] font-bold text-[#14161A] hover:bg-[#F5F4F0]"
                        >
                          이 주문 취소·반품 접수
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOrderNumber(ord.orderNumber);
                            setTab('CS');
                          }}
                          className="rounded-lg border border-[#DFDDD4] bg-white px-3 py-1.5 text-[11px] font-bold text-[#0F4C3A] hover:bg-[#F5F4F0]"
                        >
                          이 주문 1:1 문의
                        </button>
                      </div>
                    </div>
                  );
                })}
                {claims.length > 0 && (
                  <div className="rounded-xl border border-[#E5E3DB] p-4 text-xs">
                    <div className="mb-2 font-bold text-[#14161A]">접수된 클레임 내역</div>
                    {claims.map((c) => (
                      <div key={c.id} className="border-t border-[#ECEAE2] py-2 text-[#5C6068]">
                        <div className="font-bold text-[#14161A]">
                          [{c.type}] {CLAIM_REASON_LABELS[c.reason] ?? c.reason} · 환불 {formatKrw(c.refundAmountKrw)} (차감 {formatKrw(c.deductedShippingFeeKrw)})
                        </div>
                        <div className="mt-0.5">{c.resolutionNote}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'CLAIM' && (
            <form onSubmit={handleClaimSubmit} className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
                업체측 재고 오류·상품 불량·오배송·배송 파손 사유는 자동 귀책 판정으로 <strong>고객 부담금 0원 완전 무료 반품 및 전액 환불</strong>이 즉시 집행됩니다.
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#14161A]">주문번호</label>
                  <input
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    required
                    placeholder="MS-20261128-0000"
                    className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#14161A]">주문자 연락처</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                    className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#14161A]">접수 유형</label>
                  <select
                    value={claimType}
                    onChange={(e) => setClaimType(e.target.value as ClaimType)}
                    className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm"
                  >
                    <option value="CANCEL">주문 취소</option>
                    <option value="RETURN">반품 및 환불</option>
                    <option value="EXCHANGE">교환</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#14161A]">상세 사유</label>
                  <select
                    value={claimReason}
                    onChange={(e) => setClaimReason(e.target.value as ClaimReason)}
                    className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm"
                  >
                    {Object.entries(CLAIM_REASON_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#14161A]">상세 내용</label>
                <textarea
                  rows={3}
                  value={claimDetail}
                  onChange={(e) => setClaimDetail(e.target.value)}
                  required
                  className="w-full rounded-lg border border-[#DFDDD4] p-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="btn-press h-11 w-full rounded-xl bg-[#14161A] text-sm font-bold text-white"
              >
                자동 귀책 판정 및 즉시 접수
              </button>

              {claimResult && (
                <div className="rounded-xl border border-[#0F4C3A]/30 bg-[#0F4C3A]/5 p-4 text-xs">
                  <div className="font-extrabold text-[#0F4C3A]">
                    자동 정산 결과 ({claimResult.fault === 'SUPPLIER' ? '공급사 귀책 · 고객 부담 0원' : '고객 귀책'})
                  </div>
                  <div className="mt-1.5 space-y-1 text-[#14161A] tabular-nums">
                    <div>차감 배송비: {formatKrw(claimResult.deductedShippingFeeKrw)}</div>
                    <div>확정 환불액: {formatKrw(claimResult.refundAmountKrw)}</div>
                    <div className="text-[#5C6068]">{claimResult.resolutionNote}</div>
                  </div>
                </div>
              )}
            </form>
          )}

          {tab === 'CS' && (
            <form onSubmit={handleCsSubmit} className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <input
                  value={csName}
                  onChange={(e) => setCsName(e.target.value)}
                  placeholder="성함"
                  required
                  className="h-10 rounded-lg border border-[#DFDDD4] px-3 text-sm"
                />
                <input
                  type="email"
                  value={csEmail}
                  onChange={(e) => setCsEmail(e.target.value)}
                  placeholder="이메일"
                  required
                  className="h-10 rounded-lg border border-[#DFDDD4] px-3 text-sm"
                />
                <input
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  placeholder="주문번호 (선택)"
                  className="h-10 rounded-lg border border-[#DFDDD4] px-3 text-sm"
                />
              </div>
              <input
                value={csSubject}
                onChange={(e) => setCsSubject(e.target.value)}
                placeholder="문의 제목"
                required
                className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm"
              />
              <textarea
                rows={3}
                value={csMessage}
                onChange={(e) => setCsMessage(e.target.value)}
                placeholder="문의 내용을 입력하세요"
                required
                className="w-full rounded-lg border border-[#DFDDD4] p-3 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                className="btn-press h-11 w-full rounded-xl bg-[#0F4C3A] text-sm font-bold text-white"
              >
                1:1 문의 등록 (즉시 자동응답)
              </button>

              {csResult && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
                  <div className="font-extrabold text-emerald-900">
                    자동 분류: {csResult.category} · 상태: {csResult.status}
                  </div>
                  <p className="mt-2 leading-relaxed text-[#14161A]">{csResult.autoReply}</p>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
