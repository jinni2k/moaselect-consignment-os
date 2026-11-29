import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  PackageSearch,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { formatKrw } from '../lib/formatters';
import { CartCheckoutDrawer } from '../components/store/CartCheckoutDrawer';
import { OrderTrackingAndCsModal } from '../components/store/OrderTrackingAndCsModal';
import { ProductDetailModal } from '../components/store/ProductDetailModal';
import type { CartItem, PublicProduct } from '../components/store/types';

export function StorefrontPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';

  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [shippingPolicy, setShippingPolicy] = useState({
    baseShippingFeeKrw: 3000,
    freeShippingThresholdKrw: 50000,
    remoteAreaSurchargeKrw: 3500,
  });
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>(initialQuery);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeProduct, setActiveProduct] = useState<PublicProduct | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [lastOrderNumber, setLastOrderNumber] = useState('');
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
      try {
        const res = await apiRequest<{
          products: PublicProduct[];
          categories: string[];
          shippingPolicy: {
            baseShippingFeeKrw: number;
            freeShippingThresholdKrw: number;
            remoteAreaSurchargeKrw: number;
          };
        }>('/api/store/products');
        if (!mounted) return;
        setProducts(res.products);
        setCategories(res.categories);
        setShippingPolicy(res.shippingPolicy);

        // Support pick-link style ?q=001 deep-link auto-open
        if (initialQuery) {
          const norm = initialQuery.trim().toLowerCase();
          const exact = res.products.find(
            (p) =>
              p.catalogCode.toLowerCase().includes(norm) ||
              p.supplierItemNo === norm,
          );
          if (exact && res.products.filter((p) => p.catalogCode.toLowerCase().includes(norm)).length === 1) {
            setActiveProduct(exact);
          }
        }
      } catch (err) {
        if (mounted) {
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
  }, [initialQuery]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchCat = selectedCategory === 'ALL' || p.categoryName === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.catalogCode.toLowerCase().includes(q) ||
        p.supplierItemNo.includes(q) ||
        p.categoryName.toLowerCase().includes(q) ||
        p.keywords.some((k) => k.toLowerCase().includes(q));
      return matchCat && matchSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const handleAddToCart = (
    product: PublicProduct,
    optionCode: string,
    quantity: number,
    buyNow = false,
  ) => {
    const option = product.options.find((o) => o.optionCode === optionCode) ?? product.options[0];
    if (!option) return;

    setCart((prev) => {
      const idx = prev.findIndex(
        (i) => i.product.id === product.id && i.option.optionCode === option.optionCode,
      );
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx ? { ...item, quantity: item.quantity + quantity } : item,
        );
      }
      return [...prev, { product, option, quantity }];
    });

    if (buyNow) {
      setCartOpen(true);
    } else {
      showToast(`${product.catalogCode} 상품을 장바구니에 담았습니다.`);
    }
  };

  const handleCopyDeepLink = async (product: PublicProduct) => {
    const digits = product.catalogCode.replace(/\D/g, '');
    const url = `${window.location.origin}/?q=${encodeURIComponent(digits || product.supplierItemNo)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`${product.catalogCode} 직링크 주소를 복사했습니다.`);
    } catch {
      showToast(url);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F5F1] text-[#14161A]">
      {/* Top compliance & zero-risk guarantee bar */}
      <div className="bg-[#14161A] px-4 py-2 text-center text-[11px] font-medium text-[#E8E6DE]">
        실시간 출고 재고 검증 · 재고오류 및 초기 불량 시 0원 무료반품 보장 · 50,000원 이상 무료배송 · 24시간 고객 문의 지원
      </div>

      {/* Main Header */}
      <header className="sticky top-0 z-30 border-b border-[#E3E1D8] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#14161A] text-sm font-black tracking-tight text-white">
              MS
            </div>
            <div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-base font-extrabold tracking-tight text-[#14161A]">
                  모아셀렉트
                </span>
                <span className="text-[11px] font-extrabold tracking-wider text-[#0F4C3A]">
                  MOASELECT
                </span>
              </div>
              <p className="text-[11px] text-[#6C6F75]">
                법규·안전·실시간 재고 자동 검증 리빙·테크 큐레이션 스토어
              </p>
            </div>
          </div>

          <div className="hidden flex-1 max-w-md md:block">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8E96]" />
              <input
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  if (val.trim()) setSearchParams({ q: val.trim() });
                  else setSearchParams({});
                }}
                placeholder="상품명, 카테고리 또는 번호(예: 001) 검색"
                className="h-10 w-full rounded-xl border border-[#DFDDD4] bg-[#FAF9F6] pl-10 pr-16 text-sm focus:border-[#0F4C3A] focus:bg-white focus:outline-none"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#6C6F75] tabular-nums">
                {filteredProducts.length}건
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTrackingOpen(true)}
              className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#DFDDD4] bg-white px-3.5 text-xs font-bold text-[#14161A] hover:bg-[#F5F4F0]"
            >
              <PackageSearch className="h-4 w-4 text-[#0F4C3A]" />
              <span className="hidden sm:inline">주문·무료반품·CS</span>
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="btn-press relative inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#14161A] px-3.5 text-xs font-bold text-white hover:bg-[#262930]"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>장바구니</span>
              {cartCount > 0 && (
                <span className="rounded-full bg-[#C84B2A] px-1.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                  {cartCount}
                </span>
              )}
            </button>

            <Link
              to="/admin"
              className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#0F4C3A] bg-[#0F4C3A]/8 px-3.5 text-xs font-extrabold text-[#0F4C3A] hover:bg-[#0F4C3A] hover:text-white"
            >
              <Settings2 className="h-4 w-4" />
              <span>마진 관제센터</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Editorial Trust Banner */}
        <section className="mb-6 rounded-2xl border border-[#DFDDD4] bg-white p-6 shadow-xs">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0F4C3A]/10 px-3 py-1 text-xs font-bold text-[#0F4C3A]">
                <ShieldCheck className="h-3.5 w-3.5" />
                6단계 품질·안전 검증 공식 큐레이션 스토어
              </span>
              <h1 className="mt-2.5 text-2xl font-extrabold text-[#14161A] sm:text-3xl">
                실시간 재고와 안전인증이 검증된 리빙·테크 큐레이션
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-[#5C6068]">
                출고 가능 재고와 안전인증·법정 고시를 사전 검증해 엄선한 상품만 소개합니다. 재고 오류나 초기 불량 발생 시 고객 부담 0원으로 즉시 무료 환불·반품을 보장합니다.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3 shrink-0">
              <div className="rounded-xl border border-[#ECEAE2] bg-[#FAF9F6] px-4 py-3 text-center">
                <div className="text-lg font-extrabold text-[#14161A] tabular-nums">{products.length}</div>
                <div className="text-[11px] font-semibold text-[#6C6F75]">검증 완료 상품</div>
              </div>
              <div className="rounded-xl border border-[#ECEAE2] bg-[#FAF9F6] px-4 py-3 text-center">
                <div className="text-lg font-extrabold text-[#0F4C3A] tabular-nums">0원</div>
                <div className="text-[11px] font-semibold text-[#6C6F75]">오류·불량 반품비</div>
              </div>
              <div className="rounded-xl border border-[#ECEAE2] bg-[#FAF9F6] px-4 py-3 text-center">
                <div className="text-lg font-extrabold text-[#14161A] tabular-nums">1~2일</div>
                <div className="text-[11px] font-semibold text-[#6C6F75]">평균 자동출고</div>
              </div>
            </div>
          </div>

          {/* Mobile Search + Category Filter Chips */}
          <div className="mt-5 flex flex-col gap-3 border-t border-[#ECEAE2] pt-4">
            <div className="relative md:hidden">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8E96]" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="상품명 또는 번호(예: 001) 검색"
                className="h-10 w-full rounded-xl border border-[#DFDDD4] bg-[#FAF9F6] pl-10 pr-4 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`btn-press h-9 rounded-full border px-4 text-xs font-bold ${
                  selectedCategory === 'ALL'
                    ? 'border-[#14161A] bg-[#14161A] text-white'
                    : 'border-[#DFDDD4] bg-white text-[#4B4F57] hover:bg-[#F5F4F0]'
                }`}
              >
                전체 ({products.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`btn-press h-9 rounded-full border px-4 text-xs font-bold ${
                    selectedCategory === cat
                      ? 'border-[#14161A] bg-[#14161A] text-white'
                      : 'border-[#DFDDD4] bg-white text-[#4B4F57] hover:bg-[#F5F4F0]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </section>

        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-96 animate-pulse rounded-2xl border border-[#E5E3DB] bg-white" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm font-semibold text-rose-800">
            {error}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-2xl border border-[#DFDDD4] bg-white p-12 text-center">
            <p className="text-sm font-bold text-[#14161A]">검색 조건에 일치하는 상품이 없습니다.</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('ALL');
                setSearchParams({});
              }}
              className="mt-3 rounded-lg bg-[#14161A] px-4 py-2 text-xs font-bold text-white"
            >
              전체 상품 보기
            </button>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredProducts.map((product) => {
              const discountPct =
                product.marketReferencePriceKrw > product.sellingPriceKrw
                  ? Math.round((1 - product.sellingPriceKrw / product.marketReferencePriceKrw) * 100)
                  : 0;
              return (
                <article
                  key={product.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-[#DFDDD4] bg-white shadow-xs transition-shadow duration-150 hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => setActiveProduct(product)}
                    className="relative block aspect-square w-full overflow-hidden bg-white text-left"
                  >
                    <img
                      src={product.thumbnailUrl}
                      alt={product.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                    <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                      <span className="rounded-md bg-[#14161A] px-2 py-1 text-[11px] font-extrabold text-white tabular-nums">
                        {product.catalogCode}
                      </span>
                      <span className="rounded-md border border-[#DFDDD4] bg-white/95 px-2 py-1 text-[10px] font-bold text-[#0F4C3A]">
                        {product.kcCertNumber ? 'KC인증' : '실시간재고'} · {product.stockQty}개
                      </span>
                    </div>
                  </button>

                  <div className="flex flex-1 flex-col p-4">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="rounded bg-[#F5F4F0] px-2 py-0.5 text-[11px] font-bold text-[#4B4F57]">
                        {product.categoryName}
                      </span>
                      <span className="text-[11px] text-[#7A7E86]">
                        {product.originCountry}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveProduct(product)}
                      className="line-clamp-2 text-left text-sm font-extrabold leading-snug text-[#14161A] hover:text-[#0F4C3A]"
                    >
                      {product.title}
                    </button>

                    <div className="mt-3 flex items-baseline gap-2">
                      {discountPct > 0 && (
                        <span className="text-sm font-extrabold text-[#C84B2A] tabular-nums">
                          {discountPct}%
                        </span>
                      )}
                      <span className="text-lg font-extrabold text-[#14161A] tabular-nums">
                        {formatKrw(product.sellingPriceKrw)}
                      </span>
                      {product.marketReferencePriceKrw > product.sellingPriceKrw && (
                        <span className="text-xs text-[#9498A0] line-through tabular-nums">
                          {formatKrw(product.marketReferencePriceKrw)}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex items-center gap-2 text-[11px] text-[#5C6068]">
                      <Truck className="h-3.5 w-3.5 text-[#0F4C3A]" />
                      <span>
                        {product.customerShippingFeeKrw === 0
                          ? '무료배송'
                          : `배송비 ${formatKrw(product.customerShippingFeeKrw)}`}
                      </span>
                      <span>·</span>
                      <span>
                        {product.channelBadges.length > 1
                          ? `공식 ${product.channelBadges.length}개 채널 판매`
                          : '공식 스토어 판매'}
                      </span>
                    </div>

                    <div className="mt-auto flex items-center gap-2 border-t border-[#EFECE4] pt-3.5 mt-4">
                      <button
                        type="button"
                        onClick={() => setActiveProduct(product)}
                        className="btn-press h-10 flex-1 rounded-xl bg-[#0F4C3A] text-xs font-extrabold text-white hover:bg-[#0B3B2D]"
                      >
                        옵션 선택 · 구매
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyDeepLink(product)}
                        aria-label="직링크 복사"
                        className="btn-press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DFDDD4] bg-white text-[#5C6068] hover:bg-[#F5F4F0]"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Legal Footer */}
      <footer className="mt-12 border-t border-[#DFDDD4] bg-white px-4 py-8 text-xs text-[#6C6F75]">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="font-bold text-[#14161A]">
              모아셀렉트 (MOASELECT) 공식 큐레이션 스토어
            </div>
            <div>
              전자상거래 등에서의 소비자보호에 관한 법률 준수 · 안전·품질 사전 검증 상품 선별 · 상품 불량 및 재고 오류 시 0원 무료반품 보장
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setTrackingOpen(true)}
              className="font-bold text-[#14161A] underline underline-offset-2"
            >
              주문조회·무료반품
            </button>
            <Link to="/admin" className="font-bold text-[#0F4C3A] underline underline-offset-2">
              운영자 마진 관제센터
            </Link>
          </div>
        </div>
      </footer>

      {activeProduct && (
        <ProductDetailModal
          product={activeProduct}
          onClose={() => setActiveProduct(null)}
          onAddToCart={handleAddToCart}
          onToast={showToast}
        />
      )}

      {cartOpen && (
        <CartCheckoutDrawer
          items={cart}
          shippingPolicy={shippingPolicy}
          onClose={() => setCartOpen(false)}
          onUpdateQty={(pid, optCode, qty) =>
            setCart((prev) =>
              prev.map((i) =>
                i.product.id === pid && i.option.optionCode === optCode
                  ? { ...i, quantity: qty }
                  : i,
              ),
            )
          }
          onRemove={(pid, optCode) =>
            setCart((prev) =>
              prev.filter((i) => !(i.product.id === pid && i.option.optionCode === optCode)),
            )
          }
          onClearCart={() => setCart([])}
          onOrderComplete={(ord) => {
            setLastOrderNumber(ord.orderNumber);
            showToast(`주문(${ord.orderNumber}) 처리 완료`);
          }}
        />
      )}

      {trackingOpen && (
        <OrderTrackingAndCsModal
          initialOrderNumber={lastOrderNumber}
          onClose={() => setTrackingOpen(false)}
        />
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#14161A] px-5 py-2.5 text-xs font-bold text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
