import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  Lock,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  isRealExternalProductId,
  summarizeProductMerchandising,
  type AdminAuthStatus,
  type ProductStatus,
  type StoreProduct,
} from '@shared/index';
import { ApiError, apiRequest, ensureAdminKey } from '../lib/apiClient';
import { formatKrw, formatPercent, PRODUCT_STATUS_LABELS } from '../lib/formatters';
import { ProductDetailModal } from '../components/store/ProductDetailModal';

export function StorefrontPage() {
  const { id: routeProductId } = useParams<{ id?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';

  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>(initialQuery);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeProduct, setActiveProduct] = useState<StoreProduct | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      setAuthRequired(false);
      try {
        await ensureAdminKey();
        const statusRes = await apiRequest<{ auth: AdminAuthStatus }>('/api/admin/auth/status', {
          admin: true,
        });
        if (!mounted) return;
        if (!statusRes.auth?.authenticated) {
          setAuthRequired(true);
          return;
        }
        const res = await apiRequest<{ products: StoreProduct[] }>('/api/admin/products', {
          admin: true,
        });
        if (!mounted) return;
        setProducts(res.products);

        if (routeProductId) {
          const exactById = res.products.find(
            (p) => p.id === routeProductId || p.supplierItemNo === routeProductId,
          );
          if (exactById) setActiveProduct(exactById);
        } else if (initialQuery) {
          const norm = initialQuery.trim().toLowerCase();
          const matches = res.products.filter(
            (p) =>
              p.catalogCode.toLowerCase().includes(norm) ||
              p.supplierItemNo === norm ||
              p.id === norm,
          );
          if (matches.length === 1) {
            setActiveProduct(matches[0]!);
          }
        }
      } catch (err) {
        if (!mounted) return;
        if (err instanceof ApiError && err.status === 401) {
          setAuthRequired(true);
        } else {
          setError(err instanceof Error ? err.message : '상품 목록을 불러오지 못했습니다.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [initialQuery, routeProductId]);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.categoryName))),
    [products],
  );

  const statusCounts = useMemo(() => {
    const counts = {
      ALL: products.length,
      PUBLISHED: 0,
      REVIEW_QUEUE: 0,
      OTHER: 0,
    };
    for (const p of products) {
      if (p.status === 'PUBLISHED') counts.PUBLISHED += 1;
      else if (p.status === 'REVIEW_QUEUE') counts.REVIEW_QUEUE += 1;
      else counts.OTHER += 1;
    }
    return counts;
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchCat = selectedCategory === 'ALL' || p.categoryName === selectedCategory;
      const matchStatus =
        selectedStatus === 'ALL'
          ? true
          : selectedStatus === 'OTHER'
            ? p.status !== 'PUBLISHED' && p.status !== 'REVIEW_QUEUE'
            : p.status === (selectedStatus as ProductStatus);
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.catalogCode.toLowerCase().includes(q) ||
        p.supplierItemNo.includes(q) ||
        p.categoryName.toLowerCase().includes(q);
      return matchCat && matchStatus && matchSearch;
    });
  }, [products, selectedCategory, selectedStatus, searchQuery]);

  if (authRequired) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-lg">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-[#0F4C3A]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-base font-extrabold text-slate-900">
            내부 상세페이지 검수 뷰 접근 제한
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            본 페이지는 외부 쇼핑몰이 아닌 내부 전용 카탈로그 검수 도구입니다. 관제 OS에서 어드민 계정으로 로그인한 뒤 이용할 수 있습니다.
          </p>
          <Link
            to="/"
            className="btn-press mt-5 inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0F4C3A] px-5 text-xs font-extrabold text-white hover:bg-[#0B3B2D]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            관제 OS 로그인 화면으로 이동
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              관제센터로 돌아가기
            </Link>
            <div>
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <span>내부 카탈로그 · 상세페이지 검수 미리보기</span>
                <span className="rounded bg-[#0F4C3A]/10 px-2 py-0.5 text-[10px] font-extrabold text-[#0F4C3A]">
                  INTERNAL QA
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                쿠팡·네이버·4대 마켓 등록 전 상세 HTML, 이미지, 마진, 법규 점검 전용 화면 (결제·장바구니 미사용)
              </div>
            </div>
          </div>

          <div className="relative w-full max-w-xs sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                if (val.trim()) setSearchParams({ q: val.trim() });
                else setSearchParams({});
              }}
              placeholder="상품명, 코드(예: 035), 상품번호 검색"
              className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 pl-9 pr-12 text-xs focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
            />
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-500 tabular-nums">
              {filteredProducts.length}건
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'ALL', label: `전체 (${statusCounts.ALL})` },
                { key: 'PUBLISHED', label: `판매준비 (${statusCounts.PUBLISHED})` },
                { key: 'REVIEW_QUEUE', label: `검토대기 (${statusCounts.REVIEW_QUEUE})` },
                { key: 'OTHER', label: `품절·차단 (${statusCounts.OTHER})` },
              ].map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSelectedStatus(s.key)}
                  className={`btn-press h-8 rounded-lg border px-3 text-xs font-bold ${
                    selectedStatus === s.key
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`h-8 rounded-lg border px-2.5 text-[11px] font-bold ${
                  selectedCategory === 'ALL'
                    ? 'border-[#0F4C3A] bg-[#0F4C3A] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                전 카테고리
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`h-8 rounded-lg border px-2.5 text-[11px] font-bold ${
                    selectedCategory === cat
                      ? 'border-[#0F4C3A] bg-[#0F4C3A] text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </section>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-88 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm font-semibold text-rose-800">
            {error}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
            <p className="text-sm font-bold text-slate-900">필터 조건에 일치하는 상품이 없습니다.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredProducts.map((product) => {
              const md =
                product.merchandising ??
                summarizeProductMerchandising({ ...product, merchandising: undefined });
              const statusMeta = PRODUCT_STATUS_LABELS[product.status] ?? {
                label: product.status,
                tone: 'bg-slate-100 text-slate-700 border-slate-200',
              };
              const liveExternals = product.channelPlans.filter(
                (cp) => cp.channel !== 'OWN_MALL' && isRealExternalProductId(cp.channel, cp.externalProductId),
              );
              const detailCount = product.detailImageUrls?.length ?? 0;

              return (
                <article
                  key={product.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition-shadow hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => setActiveProduct(product)}
                    className="relative block aspect-[4/3] w-full overflow-hidden bg-slate-50 text-left"
                  >
                    <img
                      src={product.thumbnailUrl}
                      alt={product.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-1.5">
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                        {product.catalogCode}
                      </span>
                      <span className={`rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${statusMeta.tone}`}>
                        {statusMeta.label}
                      </span>
                    </div>
                    <div className="absolute bottom-2 right-2 flex items-center gap-1">
                      <span className="rounded bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-[#0F4C3A] shadow-xs">
                        MD {md.grade}
                      </span>
                      <span className="rounded bg-slate-900/85 px-2 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        상세 {detailCount}컷
                      </span>
                    </div>
                  </button>

                  <div className="flex flex-1 flex-col p-3.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-bold text-slate-700">{product.categoryName}</span>
                      <span className="tabular-nums">재고 {product.stockQty.toLocaleString()}개</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveProduct(product)}
                      className="mt-1 line-clamp-2 text-left text-xs font-extrabold leading-snug text-slate-900 hover:text-[#0F4C3A]"
                    >
                      {product.title}
                    </button>

                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-50 p-2 text-[11px] tabular-nums">
                      <div>
                        <div className="text-[10px] text-slate-500">도매가</div>
                        <div className="font-bold text-slate-700">{formatKrw(product.supplyPriceKrw)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">판매가</div>
                        <div className="font-extrabold text-slate-900">{formatKrw(product.sellingPriceKrw)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-emerald-700">순이익</div>
                        <div className="font-extrabold text-emerald-800">
                          {formatKrw(product.netProfitKrw)} ({formatPercent(product.netMarginRate, 0)})
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1 text-[10px]">
                      {liveExternals.length > 0 ? (
                        liveExternals.map((cp) => (
                          <span
                            key={cp.channel}
                            className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-800"
                          >
                            <ShieldCheck className="h-3 w-3" />
                            {cp.channelLabel.split(' ')[0]} #{cp.externalProductId}
                          </span>
                        ))
                      ) : (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-500">
                          외부 마켓 미등록
                        </span>
                      )}
                      {md.risks.length > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 font-bold text-amber-800">
                          <AlertTriangle className="h-3 w-3" />
                          주의 {md.risks.length}건
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveProduct(product)}
                      className="btn-press mt-auto mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-xs font-extrabold text-white hover:bg-slate-800"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      상세페이지 실물 검수
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {activeProduct && (
        <ProductDetailModal
          product={activeProduct}
          onClose={() => setActiveProduct(null)}
          onToast={showToast}
        />
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
