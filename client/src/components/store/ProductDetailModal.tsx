import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Film,
  Package,
  ShieldCheck,
  ShoppingBag,
  Truck,
  X,
} from 'lucide-react';
import {
  buildProductPageBlueprint,
  normalizeBuyerOriginCountry,
  sanitizeBuyerFacingText,
} from '@shared/index';
import { formatKrw } from '../../lib/formatters';
import type { PublicProduct } from './types';

interface Props {
  product: PublicProduct;
  onClose: () => void;
  onAddToCart: (product: PublicProduct, optionCode: string, quantity: number, buyNow?: boolean) => void;
  onToast: (msg: string) => void;
}

export function ProductDetailModal({ product, onClose, onAddToCart, onToast }: Props) {
  const firstActive = product.options.find((o) => o.active && o.stockQty > 0) ?? product.options[0];
  const [selectedCode, setSelectedCode] = useState(firstActive?.optionCode ?? '');
  const [quantity, setQuantity] = useState(1);

  const selectedOption =
    product.options.find((o) => o.optionCode === selectedCode) ?? firstActive;
  const unitPrice = product.sellingPriceKrw + (selectedOption?.sellingDeltaKrw ?? 0);
  const totalPrice = unitPrice * quantity;
  const discountRate =
    product.marketReferencePriceKrw > unitPrice
      ? Math.round((1 - unitPrice / product.marketReferencePriceKrw) * 100)
      : 0;

  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  const blueprint = useMemo(
    () =>
      product.pageBlueprint ??
      buildProductPageBlueprint({
        title: product.title,
        catalogCode: product.catalogCode,
        categoryName: product.categoryName,
        originCountry: product.originCountry,
        avgDispatchDays: product.avgDispatchDays,
        sellingPriceKrw: product.sellingPriceKrw,
        marketReferencePriceKrw: product.marketReferencePriceKrw,
        customerShippingFeeKrw: product.customerShippingFeeKrw,
        returnShippingFeeKrw: product.returnShippingFeeKrw,
        kcCertNumber: product.kcCertNumber,
        thumbnailUrl: product.thumbnailUrl,
        detailImageUrls: product.detailImageUrls ?? product.imageUrls.slice(1),
        videoUrls: product.videoUrls ?? [],
        options: product.options,
        keywords: product.keywords,
      }),
    [product],
  );
  const videos = blueprint.media.filter((m) => m.type === 'VIDEO_MP4' || m.type === 'VIDEO_EMBED');
  const detailImages = blueprint.media.filter((m) => m.type === 'IMAGE');

  const copyDirectLink = async () => {
    const codeDigits = product.catalogCode.replace(/\D/g, '');
    const shareUrl = `${window.location.origin}/?q=${encodeURIComponent(codeDigits || product.catalogCode)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      onToast(`직링크(${product.catalogCode}) 주소를 복사했습니다.`);
    } catch {
      onToast(shareUrl);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#DFDDD4] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#ECEAE2] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="rounded-md bg-[#14161A] px-2.5 py-1 text-xs font-bold tracking-wide text-white tabular-nums">
              {product.catalogCode}
            </span>
            <span className="rounded-md bg-[#F5F4F0] px-2.5 py-1 text-xs font-semibold text-[#3F4248]">
              {product.categoryName}
            </span>
            <span className="text-xs text-[#6C6F75]">제조국 {cleanOrigin}</span>
            {videos.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#0F4C3A]/10 px-2 py-0.5 text-[11px] font-bold text-[#0F4C3A]">
                <Film className="h-3 w-3" />
                실사용 영상 포함
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyDirectLink}
              className="btn-press inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#DFDDD4] bg-white px-3 text-xs font-semibold text-[#14161A] hover:bg-[#F5F4F0]"
            >
              <Copy className="h-3.5 w-3.5" />
              직링크 복사
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="btn-press inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DFDDD4] text-[#5C6068] hover:bg-[#F5F4F0]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6">
          <div className="grid gap-6 md:grid-cols-12">
            <div className="md:col-span-5">
              <div className="overflow-hidden rounded-xl border border-[#E5E3DB] bg-white">
                <img
                  src={product.thumbnailUrl}
                  alt={product.title}
                  referrerPolicy="no-referrer"
                  className="aspect-square w-full object-cover"
                />
              </div>

              {product.channelBadges.length > 0 && (
                <div className="mt-4 rounded-xl border border-[#E5E3DB] bg-[#F9F8F5] p-3.5">
                  <div className="mb-2 text-xs font-bold text-[#14161A]">
                    공식 판매 채널 안내 ({product.channelBadges.length}개 채널)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {product.channelBadges.map((cb) => (
                      <span
                        key={cb.channel}
                        className="inline-flex items-center gap-1 rounded-md border border-[#DFDDD4] bg-white px-2 py-1 text-[11px] font-medium text-[#3F4248] tabular-nums"
                      >
                        {cb.label}
                        <span className="font-bold text-[#0F4C3A]">{formatKrw(cb.priceKrw)}</span>
                        {cb.channel !== 'OWN_MALL' && <ExternalLink className="h-2.5 w-2.5 opacity-60" />}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-4 md:col-span-7">
              <div>
                <div className="text-[11px] font-bold tracking-wide text-[#0F4C3A]">
                  {blueprint.eyebrow}
                </div>
                <h2 className="mt-1 text-xl font-extrabold text-[#14161A]">{blueprint.headline}</h2>
                <p className="mt-2 text-sm leading-relaxed text-[#5C6068]">{blueprint.subheadline}</p>
              </div>

              <div className="rounded-xl border border-[#ECEAE2] bg-[#FAF9F6] p-4">
                <div className="flex items-baseline gap-2.5">
                  {discountRate > 0 && (
                    <span className="text-lg font-extrabold text-[#C84B2A] tabular-nums">
                      {discountRate}%
                    </span>
                  )}
                  <span className="text-2xl font-extrabold text-[#14161A] tabular-nums">
                    {formatKrw(unitPrice)}
                  </span>
                  {product.marketReferencePriceKrw > unitPrice && (
                    <span className="text-sm text-[#8A8E96] line-through tabular-nums">
                      {formatKrw(product.marketReferencePriceKrw)}
                    </span>
                  )}
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs text-[#4B4F57]">
                  <div className="flex items-center gap-1.5">
                    <Truck className="h-3.5 w-3.5 text-[#0F4C3A]" />
                    <span>
                      배송비 {product.customerShippingFeeKrw === 0 ? '무료' : formatKrw(product.customerShippingFeeKrw)} · 평일 1~2일 출고
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Package className="h-3.5 w-3.5 text-[#0F4C3A]" />
                    <span className="tabular-nums">출고 가능 재고 {product.stockQty}개</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C3A]" />
                    <span>
                      {product.kcCertNumber ? `KC 안전인증 (${product.kcCertNumber})` : '안전·법정 고시 검증 완료'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#0F4C3A]" />
                    <span>상품 불량·오배송 시 0원 무료 교환·환불</span>
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#14161A]">옵션 선택</label>
                <div className="grid gap-2">
                  {product.options.map((opt) => {
                    const selected = opt.optionCode === selectedOption?.optionCode;
                    const disabled = !opt.active || opt.stockQty <= 0;
                    return (
                      <button
                        key={opt.optionCode}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedCode(opt.optionCode)}
                        className={`btn-press flex min-h-[44px] items-center justify-between rounded-xl border px-3.5 py-2 text-left text-sm ${
                          selected
                            ? 'border-[#0F4C3A] bg-[#0F4C3A]/5 font-bold text-[#0F4C3A]'
                            : 'border-[#DFDDD4] bg-white text-[#14161A] hover:bg-[#F9F8F5]'
                        } ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}
                      >
                        <span>{sanitizeBuyerFacingText(opt.optionName)}</span>
                        <span className="text-xs tabular-nums">
                          {opt.sellingDeltaKrw > 0 ? `+${formatKrw(opt.sellingDeltaKrw)} · ` : ''}
                          재고 {opt.stockQty}개
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#ECEAE2] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#5C6068]">수량</span>
                  <div className="inline-flex items-center rounded-lg border border-[#DFDDD4] bg-white">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="h-9 w-9 text-sm font-bold text-[#14161A] hover:bg-[#F5F4F0]"
                    >
                      -
                    </button>
                    <span className="w-10 text-center text-sm font-bold tabular-nums">{quantity}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setQuantity((q) => Math.min(selectedOption?.stockQty ?? 10, q + 1))
                      }
                      className="h-9 w-9 text-sm font-bold text-[#14161A] hover:bg-[#F5F4F0]"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-[#6C6F75]">총 상품금액</div>
                  <div className="text-lg font-extrabold text-[#14161A] tabular-nums">
                    {formatKrw(totalPrice)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={!selectedOption}
                  onClick={() => {
                    if (selectedOption) {
                      onAddToCart(product, selectedOption.optionCode, quantity, false);
                      onClose();
                    }
                  }}
                  className="btn-press inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-[#14161A] bg-white text-sm font-bold text-[#14161A] hover:bg-[#F5F4F0]"
                >
                  <ShoppingBag className="h-4 w-4" />
                  장바구니 담기
                </button>
                <button
                  type="button"
                  disabled={!selectedOption}
                  onClick={() => {
                    if (selectedOption) {
                      onAddToCart(product, selectedOption.optionCode, quantity, true);
                      onClose();
                    }
                  }}
                  className="btn-press inline-flex h-12 items-center justify-center rounded-xl bg-[#0F4C3A] text-sm font-bold text-white hover:bg-[#0B3B2D]"
                >
                  바로 주문하기
                </button>
              </div>
            </div>
          </div>

          {/* Premium Editorial Detail Showcase */}
          <div className="mt-8 space-y-6 border-t border-[#ECEAE2] pt-6">
            {videos.length > 0 && (
              <section className="rounded-xl border border-[#E5E3DB] bg-[#F7F6F2] p-5">
                <div className="text-[11px] font-bold tracking-widest text-[#0F4C3A]">PRODUCT VIDEO</div>
                <h3 className="mt-1 text-base font-extrabold text-[#14161A]">제품 실사용 영상</h3>
                <div className="mt-3 space-y-3">
                  {videos.map((v, idx) =>
                    v.type === 'VIDEO_MP4' ? (
                      <video
                        key={`${v.url}-${idx}`}
                        controls
                        playsInline
                        preload="metadata"
                        poster={v.posterUrl ?? product.thumbnailUrl}
                        className="max-h-[460px] w-full rounded-xl bg-[#14161A]"
                      >
                        <source src={v.url} type="video/mp4" />
                      </video>
                    ) : (
                      <div
                        key={`${v.url}-${idx}`}
                        className="relative aspect-video w-full overflow-hidden rounded-xl bg-[#14161A]"
                      >
                        <iframe
                          src={v.url}
                          title={v.caption ?? product.title}
                          className="h-full w-full border-0"
                          allowFullScreen
                          loading="lazy"
                        />
                      </div>
                    ),
                  )}
                </div>
              </section>
            )}

            <section>
              <div className="text-[11px] font-bold tracking-widest text-[#0F4C3A]">KEY HIGHLIGHTS</div>
              <h3 className="mt-1 text-base font-extrabold text-[#14161A]">핵심 특장점</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {blueprint.highlights.map((h, idx) => (
                  <div
                    key={h.title}
                    className="rounded-xl border border-[#ECEAE2] bg-[#FAF9F6] p-4"
                  >
                    <div className="text-[11px] font-bold tracking-wider text-[#0F4C3A]">
                      POINT 0{idx + 1}
                    </div>
                    <div className="mt-1 text-sm font-extrabold text-[#14161A]">{h.title}</div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#4B4F57]">{h.body}</p>
                  </div>
                ))}
              </div>
            </section>

            {detailImages.length > 0 && (
              <section>
                <div className="text-[11px] font-bold tracking-widest text-[#0F4C3A]">DETAIL GALLERY</div>
                <h3 className="mt-1 text-base font-extrabold text-[#14161A]">
                  상세 이미지 ({detailImages.length}컷)
                </h3>
                <div className="mt-3 overflow-hidden rounded-xl border border-[#ECEAE2] bg-white">
                  {detailImages.map((img, idx) => (
                    <img
                      key={`${img.url}-${idx}`}
                      src={img.url}
                      alt={img.caption ?? `${product.title} 상세 ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="block w-full"
                    />
                  ))}
                </div>
              </section>
            )}

            <section>
              <div className="text-[11px] font-bold tracking-widest text-[#0F4C3A]">SPECIFICATION</div>
              <h3 className="mt-1 text-base font-extrabold text-[#14161A]">제품 상세 사양</h3>
              <div className="mt-3 overflow-hidden rounded-xl border border-[#ECEAE2]">
                <table className="w-full border-collapse text-xs">
                  <tbody className="divide-y divide-[#ECEAE2]">
                    {blueprint.specRows.map((row) => (
                      <tr key={row.label}>
                        <th className="w-36 bg-[#F7F6F2] px-4 py-2.5 text-left font-bold text-[#3F4248]">
                          {row.label}
                        </th>
                        <td className="bg-white px-4 py-2.5 text-[#14161A]">{row.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {blueprint.careAndInstallTips.length > 0 && (
              <section className="rounded-xl border border-[#ECEAE2] bg-[#FAF9F6] p-4">
                <div className="text-[11px] font-bold tracking-widest text-[#0F4C3A]">USAGE GUIDE</div>
                <h3 className="mt-1 text-sm font-extrabold text-[#14161A]">설치 및 사용 전 확인 사항</h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-[#4B4F57]">
                  {blueprint.careAndInstallTips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </section>
            )}

            <details className="rounded-xl border border-[#ECEAE2] bg-[#FAF9F6] p-3.5 text-xs text-[#4B4F57]">
              <summary className="cursor-pointer font-bold text-[#14161A]">
                전자상거래법 상품정보제공고시 및 교환·반품 정책 보기
              </summary>
              <pre className="mt-2.5 whitespace-pre-wrap font-sans leading-relaxed text-[#5C6068]">
                {sanitizeBuyerFacingText(
                  product.legalNotice
                    .replace(/<br\s*\/?>/gi, '\n')
                    .replace(/<\/p>\s*<p>/gi, '\n')
                    .replace(/<\/?[^>]+(>|$)/g, '')
                    .trim(),
                )}
              </pre>
            </details>
          </div>
        </div>
      </div>
    </div>
  );
}
