export function formatKrw(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}${Math.abs(Math.round(value)).toLocaleString('ko-KR')}원`;
}

export function formatPercent(rate: number, digits = 1): string {
  return `${(rate * 100).toFixed(digits)}%`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ko-KR', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ORDER_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  PAID: { label: '결제완료', tone: 'bg-slate-100 text-slate-800 border-slate-200' },
  MARGIN_HOLD: { label: '역마진 보류', tone: 'bg-rose-50 text-rose-800 border-rose-200' },
  AWAITING_EMONEY: { label: '예치금 대기', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  SUPPLIER_ORDERED: { label: '공급사 발주완료', tone: 'bg-sky-50 text-sky-800 border-sky-200' },
  SHIPPED: { label: '배송중', tone: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  DELIVERED: { label: '배송완료', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  PURCHASE_CONFIRMED: { label: '구매확정·정산완료', tone: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  CANCELLED: { label: '주문취소', tone: 'bg-stone-100 text-stone-700 border-stone-200' },
  RETURN_REQUESTED: { label: '반품접수', tone: 'bg-orange-50 text-orange-800 border-orange-200' },
  RETURN_COLLECTING: { label: '반품수거·환불진행', tone: 'bg-orange-100 text-orange-900 border-orange-300' },
  REFUNDED: { label: '환불완료', tone: 'bg-stone-200 text-stone-800 border-stone-300' },
  EXCHANGE_IN_PROGRESS: { label: '교환진행', tone: 'bg-violet-50 text-violet-800 border-violet-200' },
};

export const PRODUCT_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  PUBLISHED: { label: '판매준비', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  REVIEW_QUEUE: { label: '검토대기', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  PAUSED_MARGIN_BREACH: { label: '마진방어 중지', tone: 'bg-rose-50 text-rose-800 border-rose-200' },
  OUT_OF_STOCK: { label: '실시간 품절차단', tone: 'bg-orange-50 text-orange-800 border-orange-200' },
  RETIRED: { label: '도태·종료', tone: 'bg-stone-100 text-stone-700 border-stone-200' },
  REJECTED: { label: '심사탈락', tone: 'bg-rose-100 text-rose-900 border-rose-300' },
};

export const SUPPLIER_SOURCE_LABELS: Record<string, string> = {
  DOMEGGOOK: '도매꾹·도매매',
  OWNERCLAN: '오너클랜',
  ONCHANNEL: '온채널',
  DOMETOPIA: '도매토피아',
  ZENTRADE: '젠트레이드',
};

export const CLAIM_REASON_LABELS: Record<string, string> = {
  CHANGE_OF_MIND: '단순 변심 (고객 왕복배송비 부담)',
  DEFECTIVE: '상품 초기 불량 (무료 반품·교환)',
  WRONG_ITEM: '오배송·옵션 오출고 (무료 반품·교환)',
  SHIPPING_DAMAGE: '배송 중 파손 (무료 반품·교환)',
  DELAYED_SHIPPING: '출고 지연 (0원 무료 취소)',
  SUPPLIER_STOCKOUT_ERROR: '업체측 재고 오류·결품 (0원 무료 반품·전액 환불)',
};
