import { useState } from 'react';
import type { ClaimRecord, OrderRecord } from '@shared/types';
import { isRemotePostalCode } from '@shared/constants';
import { CheckCircle2, ShieldAlert, Trash2, X } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { formatKrw, ORDER_STATUS_LABELS } from '../../lib/formatters';
import type { CartItem } from './types';

interface Props {
  items: CartItem[];
  shippingPolicy: {
    baseShippingFeeKrw: number;
    freeShippingThresholdKrw: number;
    remoteAreaSurchargeKrw: number;
  };
  onClose: () => void;
  onUpdateQty: (productId: string, optionCode: string, qty: number) => void;
  onRemove: (productId: string, optionCode: string) => void;
  onClearCart: () => void;
  onOrderComplete: (order: OrderRecord) => void;
}

export function CartCheckoutDrawer({
  items,
  shippingPolicy,
  onClose,
  onUpdateQty,
  onRemove,
  onClearCart,
  onOrderComplete,
}: Props) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [addressDetail, setAddressDetail] = useState('');
  const [deliveryMemo, setDeliveryMemo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<{
    order: OrderRecord;
    phantomStockoutClaim: ClaimRecord | null;
  } | null>(null);

  const subtotal = items.reduce(
    (sum, item) =>
      sum + (item.product.sellingPriceKrw + item.option.sellingDeltaKrw) * item.quantity,
    0,
  );
  const isRemote = isRemotePostalCode(postalCode);
  const shippingFee =
    items.length === 0 || subtotal >= shippingPolicy.freeShippingThresholdKrw
      ? 0
      : shippingPolicy.baseShippingFeeKrw;
  const remoteFee = items.length > 0 && isRemote ? shippingPolicy.remoteAreaSurchargeKrw : 0;
  const grandTotal = subtotal + shippingFee + remoteFee;
  const remainForFree = Math.max(0, shippingPolicy.freeShippingThresholdKrw - subtotal);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        order: OrderRecord;
        phantomStockoutClaim: ClaimRecord | null;
      }>('/api/store/orders', {
        method: 'POST',
        body: {
          salesChannel: 'OWN_MALL',
          customerName,
          customerPhone,
          customerEmail,
          postalCode,
          address,
          addressDetail,
          deliveryMemo,
          items: items.map((i) => ({
            productId: i.product.id,
            optionCode: i.option.optionCode,
            quantity: i.quantity,
          })),
        },
      });
      setCompletedResult(res);
      onClearCart();
      onOrderComplete(res.order);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '주문 처리 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-[#DFDDD4] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#ECEAE2] px-6 py-4">
          <h2 className="text-base font-extrabold text-[#14161A]">장바구니 및 즉시 자동발주 결제</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="btn-press inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DFDDD4] text-[#5C6068] hover:bg-[#F5F4F0]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {completedResult ? (
            <div className="space-y-4">
              {completedResult.phantomStockoutClaim ? (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
                  <div className="flex items-center gap-2 text-amber-900">
                    <ShieldAlert className="h-5 w-5" />
                    <h3 className="text-base font-extrabold">
                      업체측 재고 오류 자동 감지 · 0원 즉시 무료환불 완료
                    </h3>
                  </div>
                  <p className="mt-2 text-sm text-amber-900/90">
                    {completedResult.phantomStockoutClaim.resolutionNote}
                  </p>
                  <div className="mt-3 rounded-xl bg-white p-3.5 text-xs text-[#3F4248] tabular-nums">
                    <div>주문번호: {completedResult.order.orderNumber}</div>
                    <div>환불 완료액: {formatKrw(completedResult.phantomStockoutClaim.refundAmountKrw)} (차감 0원)</div>
                    <div>공급사 클레임 번호: {completedResult.phantomStockoutClaim.supplierClaimRef}</div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <CheckCircle2 className="h-5 w-5" />
                    <h3 className="text-base font-extrabold">
                      주문이 완료되어 공급사 자동 발주가 실행되었습니다.
                    </h3>
                  </div>
                  <div className="mt-3 space-y-1.5 rounded-xl bg-white p-4 text-xs text-[#3F4248] tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-[#6C6F75]">주문번호</span>
                      <span className="font-bold text-[#14161A]">{completedResult.order.orderNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6C6F75]">현재 자동화 상태</span>
                      <span className="font-bold text-[#0F4C3A]">
                        {ORDER_STATUS_LABELS[completedResult.order.status]?.label ?? completedResult.order.status}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6C6F75]">공급사 자동발주 번호</span>
                      <span className="font-semibold">{completedResult.order.supplierOrderNo ?? '대기중'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6C6F75]">총 결제금액</span>
                      <span className="font-extrabold text-[#14161A]">
                        {formatKrw(completedResult.order.totalPaidKrw)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                className="btn-press h-11 w-full rounded-xl bg-[#14161A] text-sm font-bold text-white"
              >
                쇼핑 계속하기
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D8D5CB] bg-[#FAF9F6] px-6 py-14 text-center">
              <p className="text-sm font-semibold text-[#5C6068]">장바구니에 담긴 상품이 없습니다.</p>
              <p className="mt-1 text-xs text-[#8A8E96]">
                실시간 재고가 검증된 상품을 선택해 담아주세요.
              </p>
            </div>
          ) : (
            <form onSubmit={handleCheckout} className="space-y-6">
              {remainForFree > 0 ? (
                <div className="rounded-xl border border-[#E5E3DB] bg-[#F9F8F5] px-4 py-2.5 text-xs text-[#3F4248] tabular-nums">
                  {formatKrw(remainForFree)} 더 담으시면 무료배송이 자동 적용됩니다.
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
                  무료배송 조건({formatKrw(shippingPolicy.freeShippingThresholdKrw)} 이상)을 충족했습니다.
                </div>
              )}

              <div className="space-y-3">
                {items.map((item) => {
                  const unit = item.product.sellingPriceKrw + item.option.sellingDeltaKrw;
                  return (
                    <div
                      key={`${item.product.id}-${item.option.optionCode}`}
                      className="flex gap-3.5 rounded-xl border border-[#ECEAE2] p-3"
                    >
                      <img
                        src={item.product.thumbnailUrl}
                        alt={item.product.title}
                        referrerPolicy="no-referrer"
                        className="h-16 w-16 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-[#14161A]">
                          {item.product.title}
                        </div>
                        <div className="text-xs text-[#6C6F75]">{item.option.optionName}</div>
                        <div className="mt-2 flex items-center justify-between">
                          <div className="inline-flex items-center rounded-md border border-[#DFDDD4]">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateQty(
                                  item.product.id,
                                  item.option.optionCode,
                                  Math.max(1, item.quantity - 1),
                                )
                              }
                              className="h-7 w-7 text-xs font-bold hover:bg-[#F5F4F0]"
                            >
                              -
                            </button>
                            <span className="w-7 text-center text-xs font-bold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateQty(
                                  item.product.id,
                                  item.option.optionCode,
                                  item.quantity + 1,
                                )
                              }
                              className="h-7 w-7 text-xs font-bold hover:bg-[#F5F4F0]"
                            >
                              +
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold tabular-nums">
                              {formatKrw(unit * item.quantity)}
                            </span>
                            <button
                              type="button"
                              onClick={() => onRemove(item.product.id, item.option.optionCode)}
                              aria-label="삭제"
                              className="text-[#8A8E96] hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-3 border-t border-[#ECEAE2] pt-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-[#14161A]">배송지 정보</h3>
                  <button
                    type="button"
                    onClick={() => {
                      setPostalCode(isRemote ? '06236' : '63122');
                      setAddress(
                        isRemote
                          ? '서울특별시 강남구 테헤란로 152'
                          : '제주특별자치도 제주시 중앙로 14',
                      );
                    }}
                    className="text-xs font-semibold text-[#0F4C3A] underline underline-offset-2"
                  >
                    {isRemote ? '일반지역(서울) 전환' : '제주 도서산간 자동계산 테스트'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C6068]">수령인</label>
                    <input
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="수령인 성함"
                      required
                      className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm focus:border-[#0F4C3A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C6068]">연락처</label>
                    <input
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="010-0000-0000"
                      required
                      className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm tabular-nums focus:border-[#0F4C3A] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C6068]">우편번호</label>
                    <input
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                      placeholder="5자리 (예: 06236)"
                      maxLength={5}
                      required
                      className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm tabular-nums focus:border-[#0F4C3A] focus:outline-none"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-[#5C6068]">이메일</label>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="example@email.com"
                      required
                      className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm focus:border-[#0F4C3A] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#5C6068]">기본 주소</label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="도로명 또는 지번 주소를 입력하세요"
                    required
                    className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm focus:border-[#0F4C3A] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C6068]">상세 주소</label>
                    <input
                      value={addressDetail}
                      onChange={(e) => setAddressDetail(e.target.value)}
                      placeholder="동·호수 입력"
                      className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm focus:border-[#0F4C3A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C6068]">배송 메모</label>
                    <input
                      value={deliveryMemo}
                      onChange={(e) => setDeliveryMemo(e.target.value)}
                      className="h-10 w-full rounded-lg border border-[#DFDDD4] px-3 text-sm focus:border-[#0F4C3A] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#ECEAE2] bg-[#FAF9F6] p-4 text-xs tabular-nums">
                <div className="flex justify-between text-[#5C6068]">
                  <span>상품 합계</span>
                  <span>{formatKrw(subtotal)}</span>
                </div>
                <div className="flex justify-between text-[#5C6068]">
                  <span>기본 배송비</span>
                  <span>{shippingFee === 0 ? '무료' : formatKrw(shippingFee)}</span>
                </div>
                {isRemote && (
                  <div className="flex justify-between font-semibold text-amber-800">
                    <span>제주·도서산간 추가배송비 (자동 감지)</span>
                    <span>+{formatKrw(remoteFee)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-[#E5E3DB] pt-2 text-base font-extrabold text-[#14161A]">
                  <span>최종 결제금액</span>
                  <span>{formatKrw(grandTotal)}</span>
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="btn-press h-12 w-full rounded-xl bg-[#0F4C3A] text-sm font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
              >
                {submitting
                  ? '실시간 재고·마진 검증 및 공급사 발주 처리 중...'
                  : `${formatKrw(grandTotal)} 결제 및 즉시 자동발주`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
