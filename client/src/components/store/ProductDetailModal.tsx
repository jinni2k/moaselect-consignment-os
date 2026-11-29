import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  Film,
  Package,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import {
  buildProductPageBlueprint,
  isRealExternalProductId,
  normalizeBuyerOriginCountry,
  sanitizeBuyerFacingText,
  summarizeProductMerchandising,
  type StoreProduct,
} from '@shared/index';
import { formatKrw, formatPercent, PRODUCT_STATUS_LABELS, SUPPLIER_SOURCE_LABELS } from '../../lib/formatters';

interface Props {
  product: StoreProduct;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function ProductDetailModal({ product, onClose, onToast }: Props) {
  const [previewTab, setPreviewTab] = useState<'STRUCTURED' | 'RAW_HTML'>('STRUCTURED');

  const cleanOrigin = normalizeBuyerOriginCountry(product.originCountry);
  const md = useMemo(
    () =>
      product.merchandising ??
      summarizeProductMerchandising({ ...product, merchandising: undefined }),
    [product],
  );
  const statusMeta = PRODUCT_STATUS_LABELS[product.status] ?? {
    label: product.status,
    tone: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  const externalChannels = useMemo(
    () => product.channelPlans.filter((cp) => cp.channel !== 'OWN_MALL'),
    [product.channelPlans],
  );
  const liveExternalListings = useMemo(
    () => externalChannels.filter((cp) => isRealExternalProductId(cp.channel, cp.externalProductId)),
    [externalChannels],
  );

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

  const copyPreviewLink = async () => {
    const codeDigits = product.catalogCode.replace(/\D/g, '');
    const shareUrl = `${window.location.origin}/preview?q=${encodeURIComponent(codeDigits || product.supplierItemNo)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      onToast(`검수 링크(${product.catalogCode})를 복사했습니다.`);
    } catch {
      onToast(shareUrl);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${product.catalogCode} 상세페이지 실물 검수`}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-extrabold tracking-wide text-white tabular-nums">
              {product.catalogCode}
            </span>
            <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusMeta.tone}`}>
              {statusMeta.label}
            </span>
            <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#0F4C3A]">
              MD {md.grade}등급 ({product.selectionScore}점)
            </span>
            <span className="text-xs text-slate-500">
              {SUPPLIER_SOURCE_LABELS[product.supplierSource] ?? product.supplierSource} #{product.supplierItemNo}
            </span>
            <span className="text-xs text-slate-500">원산지 {cleanOrigin}</span>
            {videos.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                <Film className="h-3 w-3" />
                영상 {videos.length}건
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setPreviewTab('STRUCTURED')}
                className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-[11px] font-bold ${
                  previewTab === 'STRUCTURED'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                검수 미리보기
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('RAW_HTML')}
                className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-[11px] font-bold ${
                  previewTab === 'RAW_HTML'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                전송 HTML 원문
              </button>
            </div>
            <button
              type="button"
              onClick={() => void copyPreviewLink()}
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Copy className="h-3.5 w-3.5" />
              검수 링크
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="btn-press inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6">
          {/* Internal Operational Inspection Panel */}
          <div className="mb-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-500">도매 매입가</div>
                <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">
                  {formatKrw(product.supplyPriceKrw)}
                </div>
                <div className="text-[10px] text-slate-500">
                  공급 배송비 {formatKrw(product.supplierShippingFeeKrw)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-500">권장 판매가</div>
                <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">
                  {formatKrw(product.sellingPriceKrw)}
                </div>
                <div className="text-[10px] text-slate-500">
                  시중 참고가 {formatKrw(product.marketReferencePriceKrw)}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="text-[11px] font-semibold text-emerald-800">예상 순이익 · 순마진</div>
                <div className="mt-0.5 text-base font-extrabold text-emerald-900 tabular-nums">
                  {formatKrw(product.netProfitKrw)} ({formatPercent(product.netMarginRate)})
                </div>
                <div className="text-[10px] text-emerald-700">
                  반품·마케팅·부가세 반영 기준
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-500">재고 · 출고 · 미디어</div>
                <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">
                  {product.stockQty.toLocaleString()}개
                </div>
                <div className="text-[10px] text-slate-500">
                  상세이미지 {detailImages.length}컷 · 영상 {videos.length}건 · 옵션 {product.options.length}종
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-500">외부 마켓 실등록</div>
                <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">
                  {liveExternalListings.length} / 6곳
                </div>
                <div className="text-[10px] text-slate-500">
                  {liveExternalListings.length > 0
                    ? liveExternalListings.map((cp) => `${cp.channelLabel.split(' ')[0]} #${cp.externalProductId}`).join(', ')
                    : '아직 외부 마켓 미업로드'}
                </div>
              </div>
            </div>

            {/* External Marketplace Status Strip */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {externalChannels.map((cp) => {
                const isLive = isRealExternalProductId(cp.channel, cp.externalProductId);
                return (
                  <span
                    key={cp.channel}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold tabular-nums ${
                      isLive
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : cp.status === 'SYNCED'
                          ? 'border-slate-200 bg-white text-slate-700'
                          : 'border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    {cp.channelLabel}
                    <span className="font-semibold text-slate-500">{formatKrw(cp.recommendedSellingPriceKrw)}</span>
                    {isLive && cp.externalProductUrl ? (
                      <a
                        href={cp.externalProductUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-emerald-800 underline"
                      >
                        #{cp.externalProductId}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : isLive ? (
                      <span>#{cp.externalProductId}</span>
                    ) : (
                      <span className="text-[10px] text-slate-400">
                        {cp.status === 'SYNCED' ? '적합(미등록)' : '차단'}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>

            {/* Compliance / Risk Notice */}
            {(md.risks.length > 0 || product.statusReason) && (
              <div className="mt-3 space-y-1.5">
                {md.risks.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                    <div className="flex items-center gap-1.5 font-extrabold">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      사전 법규·반품 점검 주의사항 ({md.risks.length}건)
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                      {md.risks.map((risk) => (
                        <li key={risk}>{risk}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {product.statusReason && (
                  <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[11px] text-slate-600">
                    <span className="font-bold text-slate-800">상태 사유</span> · {product.statusReason}
                  </div>
                )}
              </div>
            )}
          </div>

          {previewTab === 'RAW_HTML' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-700">
                  쿠팡 윙·네이버 스마트스토어 전송용 정제 HTML (도매 키워드 제거본,{' '}
                  {(product.detailHtml?.length ?? 0).toLocaleString()}자)
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(product.detailHtml ?? '');
                      onToast('전송용 상세 HTML 원문을 복사했습니다.');
                    } catch {
                      onToast('클립보드 복사에 실패했습니다.');
                    }
                  }}
                  className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  HTML 복사
                </button>
              </div>
              <pre className="max-h-[55vh] overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
                {product.detailHtml || '(저장된 detailHtml 없음 — 상품 목록에서 상세 재구성을 실행하세요)'}
              </pre>
            </div>
          ) : (
            <>
              {/* Hero Summary Block (Inspection Only — Zero Cart/Checkout) */}
              <div className="grid gap-6 md:grid-cols-12">
                <div className="md:col-span-5">
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <img
                      src={product.thumbnailUrl}
                      alt={product.title}
                      referrerPolicy="no-referrer"
                      className="aspect-square w-full object-cover"
                    />
                  </div>
                  {product.sourceUrl && (
                    <a
                      href={product.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      도매 원문 페이지 열기
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                <div className="flex flex-col gap-4 md:col-span-7">
                  <div>
                    <div className="text-[11px] font-bold tracking-wide text-[#0F4C3A]">
                      {blueprint.eyebrow}
                    </div>
                    <h2 className="mt-1 text-xl font-extrabold text-slate-900">{blueprint.headline}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{blueprint.subheadline}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                    <div className="flex items-center gap-1.5">
                      <Truck className="h-3.5 w-3.5 text-[#0F4C3A]" />
                      <span>
                        배송비 {product.customerShippingFeeKrw === 0 ? '무료' : formatKrw(product.customerShippingFeeKrw)} · 평균 {product.avgDispatchDays}일 출고
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-[#0F4C3A]" />
                      <span className="tabular-nums">실재고 {product.stockQty.toLocaleString()}개</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C3A]" />
                      <span>
                        KC 인증번호 {product.kcCertNumber ?? '해당없음(확인 필요 시 검토대기)'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#0F4C3A]" />
                      <span>세금계산서 {product.taxInvoiceAvailable ? '발행 가능' : '불가'}</span>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-bold text-slate-800">
                      등록 옵션 목록 ({product.options.length}종)
                    </div>
                    <div className="grid max-h-48 gap-1.5 overflow-y-auto pr-1">
                      {product.options.map((opt) => (
                        <div
                          key={opt.optionCode}
                          className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-slate-800">
                            {sanitizeBuyerFacingText(opt.optionName)}
                          </span>
                          <span className="text-[11px] text-slate-600 tabular-nums">
                            {opt.sellingDeltaKrw > 0 ? `+${formatKrw(opt.sellingDeltaKrw)} · ` : '기본가 · '}
                            재고 {opt.stockQty}개
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Structured Marketplace Detail Preview */}
              <div className="mt-8 space-y-6 border-t border-slate-200 pt-6">
                {videos.length > 0 && (
                  <section className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                    <div className="text-[11px] font-bold tracking-widest text-[#0F4C3A]">PRODUCT VIDEO</div>
                    <h3 className="mt-1 text-base font-extrabold text-slate-900">제품 실사용 영상</h3>
                    <div className="mt-3 space-y-3">
                      {videos.map((v, idx) =>
                        v.type === 'VIDEO_MP4' ? (
                          <video
                            key={`${v.url}-${idx}`}
                            controls
                            playsInline
                            preload="metadata"
                            poster={v.posterUrl ?? product.thumbnailUrl}
                            className="max-h-[460px] w-full rounded-xl bg-slate-950"
                          >
                            <source src={v.url} type="video/mp4" />
                          </video>
                        ) : (
                          <div
                            key={`${v.url}-${idx}`}
                            className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-950"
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
                  <h3 className="mt-1 text-base font-extrabold text-slate-900">상세페이지 핵심 특장점 블록</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {blueprint.highlights.map((h, idx) => (
                      <div
                        key={h.title}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                      >
                        <div className="text-[11px] font-bold tracking-wider text-[#0F4C3A]">
                          POINT 0{idx + 1}
                        </div>
                        <div className="mt-1 text-sm font-extrabold text-slate-900">{h.title}</div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{h.body}</p>
                      </div>
                    ))}
                  </div>
                </section>

                {detailImages.length > 0 && (
                  <section>
                    <div className="text-[11px] font-bold tracking-widest text-[#0F4C3A]">DETAIL GALLERY</div>
                    <h3 className="mt-1 text-base font-extrabold text-slate-900">
                      마켓 전송용 상세 이미지 ({detailImages.length}컷)
                    </h3>
                    <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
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
                  <h3 className="mt-1 text-base font-extrabold text-slate-900">제품 상세 사양</h3>
                  <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full border-collapse text-xs">
                      <tbody className="divide-y divide-slate-200">
                        {blueprint.specRows.map((row) => (
                          <tr key={row.label}>
                            <th className="w-36 bg-slate-50 px-4 py-2.5 text-left font-bold text-slate-700">
                              {row.label}
                            </th>
                            <td className="bg-white px-4 py-2.5 text-slate-900">{row.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <details className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                  <summary className="cursor-pointer font-bold text-slate-900">
                    전자상거래법 상품정보제공고시 원문 확인
                  </summary>
                  <pre className="mt-2.5 whitespace-pre-wrap font-sans leading-relaxed text-slate-600">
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
