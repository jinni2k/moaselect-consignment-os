import { useState } from 'react';
import {
  WINNING_NICHE_PRESETS,
  buildSupplierCsvTemplate,
  summarizeProductMerchandising,
  type ExportableMarketplaceChannel,
  type MerchandisingGrade,
  type MerchandisingProfile,
  type StoreProduct,
  type SupplierDirectoryEntry,
  type SupplierSource,
  type WinningNichePreset,
} from '@shared/index';
import {
  AlertOctagon,
  Code2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Film,
  PackageX,
  RefreshCcw,
  Search,
  Target,
  TrendingUp,
  Upload,
  Zap,
} from 'lucide-react';
import { ApiError, apiRequest, downloadAdminCsv } from '../../lib/apiClient';
import { MarketRadarPanel } from './MarketRadarPanel';
import {
  formatKrw,
  formatPercent,
  PRODUCT_STATUS_LABELS,
  SUPPLIER_SOURCE_LABELS,
} from '../../lib/formatters';

interface SourcingAudit {
  id: string;
  supplierItemNo: string;
  title: string;
  categoryName: string;
  supplyPriceKrw: number;
  recommendedSellingPriceKrw: number;
  netProfitKrw: number;
  netMarginRate: number;
  totalScore: number;
  verdict: 'PUBLISHED' | 'REVIEW_QUEUE' | 'REJECTED';
  summaryReason: string;
  evaluation?: { merchandising?: MerchandisingProfile };
  evaluatedAt: string;
}

interface Props {
  products: StoreProduct[];
  audits: SourcingAudit[];
  suppliers: SupplierDirectoryEntry[];
  winningPresets?: WinningNichePreset[];
  isAuthenticated: boolean;
  onRequireAuth: (reason: string) => void;
  onOpenIntegrations?: () => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

const GRADE_BADGE_TONES: Record<MerchandisingGrade, string> = {
  S: 'border-emerald-700 bg-[#0F4C3A] text-white',
  A: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  B: 'border-sky-200 bg-sky-50 text-sky-900',
  C: 'border-amber-200 bg-amber-50 text-amber-900',
  D: 'border-rose-200 bg-rose-50 text-rose-800',
};

export function SourcingAndProductsTab({
  products,
  audits,
  suppliers,
  winningPresets,
  isAuthenticated,
  onRequireAuth,
  onOpenIntegrations,
  onRefresh,
  onNotify,
}: Props) {
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierSource>('DOMEGGOOK');
  const [keyword, setKeyword] = useState('');
  const [itemUrlOrNo, setItemUrlOrNo] = useState('');
  const [privateSourcingOnly, setPrivateSourcingOnly] = useState(true);
  const [csvSupplier, setCsvSupplier] = useState<SupplierSource>('OWNERCLAN');
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const [showCsvImporter, setShowCsvImporter] = useState(false);
  const [exportingChannel, setExportingChannel] = useState<ExportableMarketplaceChannel | null>(null);
  const [gradeFilter, setGradeFilter] = useState<'ALL' | 'S' | 'A' | 'B' | 'CD'>('ALL');
  const [running, setRunning] = useState(false);
  const [uploadingProductId, setUploadingProductId] = useState<string | null>(null);
  const [detailModalProduct, setDetailModalProduct] = useState<StoreProduct | null>(null);
  const [detailVideoInput, setDetailVideoInput] = useState('');
  const [rebuildingDetail, setRebuildingDetail] = useState(false);
  const [payloadModal, setPayloadModal] = useState<{
    title: string;
    modeLabel: string;
    coupangSummary?: string;
    naverSummary?: string;
    coupang: unknown;
    naver: unknown;
  } | null>(null);

  const activePresets =
    winningPresets && winningPresets.length > 0 ? winningPresets : WINNING_NICHE_PRESETS;

  const executeSourcing = async (params: {
    supplierSource?: SupplierSource;
    keyword?: string;
    supplierItemUrlOrNo?: string;
  }) => {
    if (!isAuthenticated) {
      onRequireAuth('신규 상품 자동 소싱·등록은 어드민 계정 로그인 후 실행할 수 있습니다.');
      return;
    }
    const targetSupplier = params.supplierSource ?? selectedSupplier;
    setRunning(true);
    try {
      const res = await apiRequest<{
        scannedCount: number;
        publishedCount: number;
        reviewQueueCount?: number;
        rejectedCount: number;
      }>('/api/admin/sourcing/run', {
        method: 'POST',
        admin: true,
        body: {
          supplierSource: targetSupplier,
          keyword: params.keyword?.trim() || undefined,
          supplierItemUrlOrNo: params.supplierItemUrlOrNo?.trim() || undefined,
          limit: 30,
          initialStatus: privateSourcingOnly ? 'REVIEW_QUEUE' : undefined,
        },
      });
      onNotify(
        privateSourcingOnly
          ? `[${SUPPLIER_SOURCE_LABELS[targetSupplier]}] 소싱 스캔 ${res.scannedCount}건 완료 (비공개 검토대기 ${res.reviewQueueCount ?? 0}건 / 탈락 ${res.rejectedCount}건)`
          : `[${SUPPLIER_SOURCE_LABELS[targetSupplier]}] 소싱 스캔 ${res.scannedCount}건 완료 (자동진열 ${res.publishedCount}건 / 탈락 ${res.rejectedCount}건)`,
      );
      onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : '소싱 실행 실패');
      }
    } finally {
      setRunning(false);
    }
  };

  const handleImportSupplierCsv = async () => {
    if (!isAuthenticated) {
      onRequireAuth('추가 소싱처 상품 DB 일괄 소싱은 어드민 로그인 후 실행할 수 있습니다.');
      return;
    }
    if (csvText.trim().length < 10) {
      onNotify('상품 CSV/엑셀 붙여넣기 또는 XML 데이터를 먼저 입력하세요.');
      return;
    }
    setImportingCsv(true);
    try {
      const res = await apiRequest<{
        supplierSource: SupplierSource;
        scannedCount: number;
        publishedCount: number;
        reviewQueueCount: number;
        rejectedCount: number;
        skippedCount: number;
      }>('/api/admin/sourcing/import-csv', {
        method: 'POST',
        admin: true,
        body: {
          supplierSource: csvSupplier,
          csvText,
          initialStatus: privateSourcingOnly ? 'REVIEW_QUEUE' : 'PUBLISHED',
        },
      });
      onNotify(
        `[${SUPPLIER_SOURCE_LABELS[res.supplierSource]}] ${res.scannedCount}건 심사 완료 (검토대기 ${res.reviewQueueCount}건 / 자동진열 ${res.publishedCount}건 / 탈락 ${res.rejectedCount}건 / 형식제외 ${res.skippedCount}건)`,
      );
      setCsvText('');
      onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : 'CSV/XML 일괄 소싱 실패');
      }
    } finally {
      setImportingCsv(false);
    }
  };

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleExportChannelCsv = async (channel: ExportableMarketplaceChannel, label: string) => {
    if (!isAuthenticated) {
      onRequireAuth(`${label} 일괄등록 CSV 내보내기는 어드민 계정 로그인 후 이용할 수 있습니다.`);
      return;
    }
    setExportingChannel(channel);
    try {
      const slug = channel.toLowerCase().replace(/_/g, '-');
      const res = await downloadAdminCsv(
        `/api/admin/channels/export/${channel}`,
        `moaselect-${slug}-bulk.csv`,
      );
      onNotify(
        `[${label}] 일괄등록 CSV 다운로드 완료 (${res.rowCount !== null ? `${res.rowCount}개 상품` : res.filename})`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : `${label} CSV 내보내기 실패`);
      }
    } finally {
      setExportingChannel(null);
    }
  };

  const handleRunSourcing = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSourcing({ keyword, supplierItemUrlOrNo: itemUrlOrNo });
  };

  const productsWithMd = products.map((p) => ({
    product: p,
    md: summarizeProductMerchandising(p),
  }));

  const gradeCounts = {
    S: productsWithMd.filter((x) => x.md.grade === 'S').length,
    A: productsWithMd.filter((x) => x.md.grade === 'A').length,
    B: productsWithMd.filter((x) => x.md.grade === 'B').length,
    CD: productsWithMd.filter((x) => x.md.grade === 'C' || x.md.grade === 'D').length,
  };

  const filteredProducts = productsWithMd.filter(({ md }) => {
    if (gradeFilter === 'ALL') return true;
    if (gradeFilter === 'CD') return md.grade === 'C' || md.grade === 'D';
    return md.grade === gradeFilter;
  });

  const triggerShock = async (
    supplierItemNo: string,
    action: 'PRICE_HIKE' | 'OUT_OF_STOCK' | 'RESTOCK' | 'PHANTOM_STOCKOUT',
  ) => {
    if (!isAuthenticated) {
      onRequireAuth('상품 상태 변경 및 실시간 방어 테스트는 어드민 로그인 후 실행할 수 있습니다.');
      return;
    }
    try {
      await apiRequest('/api/admin/simulator/shock', {
        method: 'POST',
        admin: true,
        body: {
          supplierItemNo,
          action,
          value: action === 'PRICE_HIKE' ? 2.1 : action === 'RESTOCK' ? 140 : undefined,
        },
      });
      onNotify(`[${supplierItemNo}] ${action} 실시간 방어 테스트 실행 완료`);
      onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : '시뮬레이션 오류');
      }
    }
  };

  const inspectChannelPayloads = async (
    product: StoreProduct,
    uploadMode: 'DRY_RUN' | 'PRIVATE_DRAFT' = 'DRY_RUN',
  ) => {
    if (!isAuthenticated) {
      onRequireAuth('판매채널 API 등록 페이로드 조회·업로드는 어드민 로그인 후 이용할 수 있습니다.');
      return;
    }
    if (uploadMode === 'PRIVATE_DRAFT') {
      setUploadingProductId(product.id);
    }
    try {
      const res = await apiRequest<{
        results: Array<{
          coupang: {
            synced: boolean;
            externalProductId: string | null;
            externalStatus?: string | null;
            message?: string;
            payload: unknown;
          };
          naver: {
            synced: boolean;
            externalProductId: string | null;
            originProductNo?: string | null;
            externalStatus?: string | null;
            displayStatus?: string | null;
            message?: string;
            payload: unknown;
          };
        }>;
      }>('/api/admin/channels/sync', {
        method: 'POST',
        admin: true,
        body: { productId: product.id, uploadMode },
      });
      const first = res.results[0];
      if (first) {
        setPayloadModal({
          title: `${product.catalogCode} ${product.title}`,
          modeLabel:
            uploadMode === 'PRIVATE_DRAFT'
              ? '비공개 실업로드 결과 (쿠팡 임시저장 · 네이버 판매대기/전시중지)'
              : '쿠팡 윙 & 네이버 스마트스토어 실규격 API 등록 JSON (드라이런)',
          coupangSummary: first.coupang.message,
          naverSummary: first.naver.message,
          coupang: first.coupang.payload,
          naver: first.naver.payload,
        });
        if (uploadMode === 'PRIVATE_DRAFT') {
          onNotify(
            `비공개 실업로드 완료 — 쿠팡: ${first.coupang.externalProductId ?? '실패'} (${first.coupang.externalStatus ?? '-'}) / 네이버: ${first.naver.originProductNo ?? first.naver.externalProductId ?? '실패'} (${first.naver.externalStatus ?? '-'})`,
          );
          onRefresh();
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : '채널 업로드/조회 실패');
      }
    } finally {
      setUploadingProductId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Market-First Popular Product Radar & Reverse Sourcing */}
      <MarketRadarPanel
        isAuthenticated={isAuthenticated}
        onRequireAuth={onRequireAuth}
        onRefresh={onRefresh}
        onNotify={onNotify}
      />

      {/* 5 Wholesale Suppliers Directory */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              국내 5대 위탁 소싱처 실제 연동 현황 (실연동 {suppliers.filter((s) => s.connected).length}/{suppliers.length}곳)
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              API 키가 등록되고 검증된 공급처만 실연동으로 표시됩니다. 미연동 공급처는 API 통합 설정에서 키를 등록해 즉시 확장할 수 있습니다.
            </p>
          </div>
          {onOpenIntegrations && (
            <button
              type="button"
              onClick={onOpenIntegrations}
              className="btn-press h-8 rounded-lg border border-[#0F4C3A] bg-[#0F4C3A]/8 px-3 text-[11px] font-extrabold text-[#0F4C3A] hover:bg-[#0F4C3A] hover:text-white"
            >
              공급처 API 키 등록 · 관리
            </button>
          )}
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          {suppliers.map((sup) => {
            const state = sup.connectionState ?? (sup.connected ? 'LIVE_CONNECTED' : 'NOT_CONNECTED');
            const badge =
              state === 'LIVE_CONNECTED'
                ? { label: '실연동', cls: 'bg-emerald-100 text-emerald-800' }
                : state === 'PARTIAL_APPROVAL_PENDING'
                  ? { label: '조회연동 · 승인대기', cls: 'bg-amber-100 text-amber-900' }
                  : state === 'CONFIGURED_UNVERIFIED'
                    ? { label: '키등록 · 점검필요', cls: 'bg-sky-100 text-sky-900' }
                    : { label: '미연동', cls: 'bg-slate-200 text-slate-600' };
            return (
              <div
                key={sup.source}
                className={`flex flex-col rounded-xl border p-3.5 text-xs ${
                  sup.connected
                    ? 'border-slate-200 bg-slate-50/70'
                    : 'border-dashed border-slate-300 bg-slate-50/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900">{sup.name.split(' ')[0]}</span>
                  <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
                <div className="mt-1 text-[11px] font-semibold text-[#0F4C3A]">
                  {sup.stockSyncSupport}
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-slate-600">{sup.strengths}</p>
                {sup.connectionMessage && (
                  <p className="mt-1.5 rounded-lg bg-white px-2 py-1.5 text-[10px] leading-snug text-slate-600 border border-slate-200/80">
                    {sup.connectionMessage}
                  </p>
                )}
                <div className="mt-auto pt-2 flex items-center justify-between gap-2 border-t border-slate-200 mt-2 text-[11px] text-slate-500 tabular-nums">
                  <span>
                    유령재고{' '}
                    <strong className={sup.phantomStockoutIncidents > 0 ? 'text-rose-700' : 'text-slate-800'}>
                      {sup.phantomStockoutIncidents}건
                    </strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <a
                      href={sup.apiPortalUrl || sup.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[10px] font-bold text-slate-600 hover:text-[#0F4C3A]"
                    >
                      포털
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                    {!sup.connected && onOpenIntegrations && (
                      <button
                        type="button"
                        onClick={onOpenIntegrations}
                        className="text-[10px] font-extrabold text-[#0F4C3A] underline underline-offset-2"
                      >
                        키 등록
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Pro MD 8 Winning Niche Presets */}
        <div className="mt-4 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Target className="h-4 w-4 text-[#0F4C3A]" />
              <span className="text-xs font-extrabold text-slate-900">
                프로 MD 8대 고마진·저반품 황금 니치 프리셋 (객단가 1.6만~7만원 · 비파손·비사이즈 중심)
              </span>
            </div>
            <span className="text-[11px] text-slate-500">
              키워드를 클릭하면 입력란에 자동 채워지며 바로 소싱을 실행할 수 있습니다.
            </span>
          </div>
          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {activePresets.map((preset) => (
              <div
                key={preset.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-extrabold text-slate-900">{preset.label}</span>
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    목표마진 {preset.targetMarginLabel}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-slate-600">{preset.rationale}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {preset.keywords.map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      disabled={running}
                      onClick={() => {
                        setKeyword(kw);
                        setItemUrlOrNo('');
                      }}
                      className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:border-[#0F4C3A] hover:text-[#0F4C3A] disabled:opacity-50"
                    >
                      #{kw}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => {
                      const primaryKw = preset.keywords[0] ?? preset.label;
                      setKeyword(primaryKw);
                      setItemUrlOrNo('');
                      void executeSourcing({ keyword: primaryKw });
                    }}
                    className="ml-auto rounded-md bg-[#0F4C3A] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
                  >
                    즉시소싱
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Auto-Sourcing Runner (Multi-Supplier) */}
        <form
          onSubmit={handleRunSourcing}
          className="mt-4 grid gap-3 border-t border-slate-200 pt-4 md:grid-cols-12"
        >
          <div className="md:col-span-3">
            <select
              value={selectedSupplier}
              onChange={(e) => setSelectedSupplier(e.target.value as SupplierSource)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 focus:border-[#0F4C3A] focus:outline-none"
            >
              <option value="DOMEGGOOK">도매꾹·도매매 (Open API)</option>
              <option value="OWNERCLAN">오너클랜 (GraphQL API)</option>
              <option value="ONCHANNEL">온채널 (CSV/DB 소싱)</option>
              <option value="DOMETOPIA">도매토피아 (CSV/DB 소싱)</option>
              <option value="ZENTRADE">젠트레이드 (XML/CSV 소싱)</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="키워드 스캔 (비우면 베스트 소싱)"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-[#0F4C3A] focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <input
              value={itemUrlOrNo}
              onChange={(e) => setItemUrlOrNo(e.target.value)}
              placeholder={
                selectedSupplier === 'OWNERCLAN'
                  ? '오너클랜 상품코드(key) 직접 소싱'
                  : '도매꾹 URL 또는 상품번호 직접 소싱'
              }
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs focus:border-[#0F4C3A] focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={running}
              className="btn-press inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F4C3A] text-xs font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {running ? '6단계 자동 심사 중...' : '자동 소싱·마진 선별 실행'}
            </button>
          </div>
          <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={privateSourcingOnly}
                onChange={(e) => setPrivateSourcingOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-[#0F4C3A]"
              />
              <span>
                <strong>비공개(검토대기)로 소싱</strong> — 합격 상품을 자사몰에 즉시 공개하지 않고 운영자 검수 대기 상태로 저장합니다.
              </span>
            </label>
            <button
              type="button"
              onClick={() => setShowCsvImporter((prev) => !prev)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-[11px] font-extrabold text-slate-800 hover:border-[#0F4C3A] hover:text-[#0F4C3A]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#0F4C3A]" />
              {showCsvImporter ? '추가 소싱처 CSV/XML 일괄 소싱 닫기' : '오너클랜·온채널·도매토피아·젠트레이드 CSV/XML 일괄 소싱'}
            </button>
          </div>
        </form>

        {/* Multi-Supplier CSV / TSV / XML Batch Importer */}
        {showCsvImporter && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900">
                  추가 4대 소싱처 상품 DB 일괄 소싱 (CSV · 엑셀 탭 붙여넣기 · 젠트레이드 XML)
                </h4>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  오너클랜·온채널·도매토피아·젠트레이드에서 내려받은 상품 DB 파일을 업로드하거나 엑셀 행을 붙여넣으면 6단계 마진·법규 심사와 구매자 정제 상세페이지를 자동 생성합니다.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={csvSupplier}
                  onChange={(e) => setCsvSupplier(e.target.value as SupplierSource)}
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-bold text-slate-800"
                >
                  <option value="OWNERCLAN">오너클랜 (Ownerclan)</option>
                  <option value="ONCHANNEL">온채널 (Onchannel)</option>
                  <option value="DOMETOPIA">도매토피아 (Dometopia)</option>
                  <option value="ZENTRADE">젠트레이드 (Zentrade CSV/XML)</option>
                  <option value="DOMEGGOOK">도매꾹·도매매 (CSV)</option>
                </select>
                <button
                  type="button"
                  onClick={() => setCsvText(buildSupplierCsvTemplate(csvSupplier))}
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  예시 양식 채우기
                </button>
                <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100">
                  <Upload className="h-3 w-3" />
                  <span>파일 불러오기</span>
                  <input
                    type="file"
                    accept=".csv,.tsv,.txt,.xml"
                    onChange={handleCsvFileChange}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={5}
              placeholder="상품코드,상품명,공급가,소비자가,배송비,재고,원산지,카테고리,옵션,대표이미지URL (엑셀 복사·붙여넣기 또는 젠트레이드 XML 지원)"
              className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-[11px] text-slate-800 focus:border-[#0F4C3A] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                지원 컬럼 자동 인식: 상품코드, 상품명, 공급가/도매가, 소비자가, 배송비, 재고, 원산지, 카테고리, 옵션, 대표이미지URL, 과세여부, KC인증번호
              </span>
              <button
                type="button"
                disabled={importingCsv || csvText.trim().length < 10}
                onClick={() => void handleImportSupplierCsv()}
                className="btn-press h-9 rounded-xl bg-[#0F4C3A] px-4 text-xs font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
              >
                {importingCsv ? '6단계 심사·적재 중...' : '6단계 심사 및 일괄 소싱 실행'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 6-Channel Bulk Upload CSV Export Bar (4 Additional Marketplaces + Coupang/Naver Backup) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              추가 4대 마켓 및 쿠팡·네이버 일괄등록 CSV 내보내기
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              채널별 수수료·배송비·순마진 적합 심사를 통과한 진열 상품을 각 마켓 셀러센터 양식(UTF-8 BOM CSV, 도매 문구 0건 정제 상세 HTML 포함)으로 즉시 다운로드합니다.
            </p>
          </div>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 tabular-nums">
            진열 기준 {products.filter((p) => p.status === 'PUBLISHED' && p.stockQty > 0).length}종
          </span>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          {(
            [
              { id: 'ELEVEN_ST', label: '11번가 셀러오피스', tag: '추가 4대 마켓' },
              { id: 'GMARKET_AUCTION', label: 'G마켓·옥션 ESM+', tag: '추가 4대 마켓' },
              { id: 'KAKAO_TALKSTORE', label: '카카오 톡스토어', tag: '추가 4대 마켓' },
              { id: 'LOTTE_ON', label: '롯데온 스토어센터', tag: '추가 4대 마켓' },
              { id: 'COUPANG_WING', label: '쿠팡 윙 백업', tag: 'API 백업' },
              { id: 'NAVER_SMARTSTORE', label: '스마트스토어 백업', tag: 'API 백업' },
            ] as const
          ).map((ch) => {
            const eligible = products.filter(
              (p) =>
                p.status === 'PUBLISHED' &&
                p.stockQty > 0 &&
                p.channelPlans.some((cp) => cp.channel === ch.id && cp.status === 'SYNCED'),
            ).length;
            const isExporting = exportingChannel === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                disabled={isExporting || eligible === 0}
                onClick={() => void handleExportChannelCsv(ch.id, ch.label)}
                className="flex flex-col items-start justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-[#0F4C3A] hover:bg-emerald-50/40 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="text-[10px] font-bold text-slate-500">{ch.tag}</span>
                <span className="mt-1 text-xs font-extrabold text-slate-900">{ch.label}</span>
                <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] tabular-nums">
                  <Download className="h-3 w-3" />
                  {isExporting ? '생성 중...' : `${eligible}건 CSV 받기`}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Products + Real-Time Inventory & Margin Shock Test Controls */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              등록 상품 · MD 등급 · 실시간 재고 · 실등록/마진적합 ({filteredProducts.length}/{products.length}건)
            </h3>
            <p className="text-xs text-slate-500">
              객단가 스위트스팟·파손·사이즈·인증·옵션차 50% 초과 여부를 자동 판정해 S~D MD 등급을 부여하며, 실제 마켓 업로드 건수와 마진 적합 채널 수를 분리 표시합니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `전체 ${products.length}` },
                { id: 'S', label: `S등급 ${gradeCounts.S}` },
                { id: 'A', label: `A등급 ${gradeCounts.A}` },
                { id: 'B', label: `B등급 ${gradeCounts.B}` },
                { id: 'CD', label: `C·D등급 ${gradeCounts.CD}` },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setGradeFilter(btn.id)}
                className={`h-8 rounded-full border px-3 text-[11px] font-bold ${
                  gradeFilter === btn.id
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[1040px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                <th className="py-2.5 pr-4 font-bold">코드 / MD등급 / 상품명</th>
                <th className="px-3 py-2.5 font-bold">상태</th>
                <th className="px-3 py-2.5 text-right font-bold">공급가</th>
                <th className="px-3 py-2.5 text-right font-bold">판매가</th>
                <th className="px-3 py-2.5 text-right font-bold">실질순이익(마진율)</th>
                <th className="px-3 py-2.5 text-right font-bold">실시간재고</th>
                <th className="px-4 py-2.5 font-bold">실등록 / 적합</th>
                <th className="py-2.5 pl-3 text-right font-bold">실시간 방어 테스트 · API</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {filteredProducts.map(({ product: p, md }) => {
                const st = PRODUCT_STATUS_LABELS[p.status] ?? {
                  label: p.status,
                  tone: 'bg-slate-100 text-slate-700',
                };
                const eligibleChCount = p.channelPlans.filter((cp) => cp.status === 'SYNCED').length;
                const liveRegCount = p.channelPlans.filter((cp) => cp.liveRegistered === true).length;
                return (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {p.catalogCode}
                        </span>
                        <span
                          title={md.sourcingTip}
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-extrabold ${GRADE_BADGE_TONES[md.grade]}`}
                        >
                          MD {md.grade} ({p.selectionScore}점)
                        </span>
                        <span className="text-[10px] font-semibold text-slate-500">
                          {SUPPLIER_SOURCE_LABELS[p.supplierSource] ?? p.supplierSource} #{p.supplierItemNo}
                        </span>
                      </div>
                      <div className="mt-1 max-w-xs truncate font-bold text-slate-900">
                        {p.title}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {md.strengths.slice(0, 2).map((s) => (
                          <span
                            key={s}
                            className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800"
                          >
                            {s}
                          </span>
                        ))}
                        {md.risks.slice(0, 1).map((r) => (
                          <span
                            key={r}
                            className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700"
                          >
                            주의: {r}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className={`inline-block whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-bold ${st.tone}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-slate-700">{formatKrw(p.supplyPriceKrw)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-900">
                      {formatKrw(p.sellingPriceKrw)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <div className="font-extrabold text-[#0F4C3A]">{formatKrw(p.netProfitKrw)}</div>
                      <div className="text-[11px] text-slate-500">{formatPercent(p.netMarginRate)}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-800">{p.stockQty.toLocaleString()}개</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex flex-col gap-0.5">
                        <span
                          className={`inline-block w-fit whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            liveRegCount > 0
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          실등록 {liveRegCount}곳
                        </span>
                        <span className="text-[10px] text-slate-500">
                          마진적합 {eligibleChCount}/7
                        </span>
                      </div>
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => triggerShock(p.supplierItemNo, 'PRICE_HIKE')}
                          title="원가 2.1배 급등 주입"
                          className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-800 hover:bg-rose-100"
                        >
                          <TrendingUp className="h-3 w-3" />
                          원가급등
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerShock(p.supplierItemNo, 'OUT_OF_STOCK')}
                          title="실시간 품절 주입"
                          className="inline-flex items-center gap-1 rounded border border-orange-200 bg-orange-50 px-2 py-1 text-[10px] font-bold text-orange-800 hover:bg-orange-100"
                        >
                          <PackageX className="h-3 w-3" />
                          품절
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerShock(p.supplierItemNo, 'PHANTOM_STOCKOUT')}
                          title="업체 창고 유령재고 무장"
                          className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                        >
                          <AlertOctagon className="h-3 w-3" />
                          유령재고
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerShock(p.supplierItemNo, 'RESTOCK')}
                          title="재입고 자동 복구"
                          className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          <RefreshCcw className="h-3 w-3" />
                          재입고
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDetailModalProduct(p);
                            setDetailVideoInput((p.videoUrls ?? []).join('\n'));
                          }}
                          title="프리미엄 상세페이지 미리보기 · 영상 첨부 · 도매문구 자동 정제"
                          className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-800 hover:bg-indigo-100"
                        >
                          <Film className="h-3 w-3" />
                          상세·영상
                        </button>
                        <button
                          type="button"
                          onClick={() => inspectChannelPayloads(p, 'DRY_RUN')}
                          title="쿠팡 윙 / 스마트스토어 API JSON 확인"
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <Code2 className="h-3 w-3" />
                          API JSON
                        </button>
                        <button
                          type="button"
                          disabled={uploadingProductId === p.id}
                          onClick={() => inspectChannelPayloads(p, 'PRIVATE_DRAFT')}
                          title="쿠팡 임시저장(requested=false) + 네이버 판매대기·전시중지(WAIT/SUSPENSION) 비공개 실업로드"
                          className="inline-flex items-center gap-1 rounded border border-[#0F4C3A] bg-[#0F4C3A] px-2 py-1 text-[10px] font-bold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
                        >
                          {uploadingProductId === p.id ? '업로드중...' : '비공개 실업로드'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 6-Gate Screening Audit Log (Shows REJECTED traps transparently!) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-[#0F4C3A]" />
          <h3 className="text-sm font-extrabold text-slate-900">
            6단계 자동 심사 감사 이력 (합격·탈락 사유 투명 공개, 최근 {audits.length}건)
          </h3>
        </div>
        <div className="mt-3 max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                <th className="whitespace-nowrap py-2 pr-3 font-bold">판정</th>
                <th className="px-3 py-2 font-bold">상품번호 / 상품명</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">점수</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">예상순마진</th>
                <th className="py-2 pl-4 font-bold">게이트 판정 사유</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {audits.slice(0, 35).map((aud) => (
                <tr key={aud.id}>
                  <td className="whitespace-nowrap py-2.5 pr-3">
                    <span
                      className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 text-[10px] font-extrabold ${
                        aud.verdict === 'PUBLISHED'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : aud.verdict === 'REVIEW_QUEUE'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-rose-200 bg-rose-50 text-rose-800'
                      }`}
                    >
                      {aud.verdict === 'PUBLISHED'
                        ? '자동진열'
                        : aud.verdict === 'REVIEW_QUEUE'
                          ? '검토대기'
                          : '자동탈락'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-bold text-slate-900">{aud.title}</div>
                    <div className="text-[11px] text-slate-500">
                      #{aud.supplierItemNo} · {aud.categoryName} · 공급가 {formatKrw(aud.supplyPriceKrw)}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-extrabold text-slate-800">
                    <div className="inline-flex items-center gap-1">
                      {aud.evaluation?.merchandising?.grade && (
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-extrabold ${
                            GRADE_BADGE_TONES[aud.evaluation.merchandising.grade]
                          }`}
                        >
                          {aud.evaluation.merchandising.grade}
                        </span>
                      )}
                      <span>{aud.totalScore}점</span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold text-[#0F4C3A]">
                    {formatPercent(aud.netMarginRate)}
                  </td>
                  <td className="py-2.5 pl-4 text-[11px] text-slate-600">
                    <div>{aud.summaryReason}</div>
                    {aud.evaluation?.merchandising?.risks && aud.evaluation.merchandising.risks.length > 0 && (
                      <div className="mt-0.5 text-[10px] font-semibold text-rose-700">
                        리스크: {aud.evaluation.merchandising.risks[0]}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {payloadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="text-sm font-extrabold text-slate-900">
                {payloadModal.modeLabel} ({payloadModal.title})
              </div>
              <button
                type="button"
                onClick={() => setPayloadModal(null)}
                className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold"
              >
                닫기
              </button>
            </div>
            {(payloadModal.coupangSummary || payloadModal.naverSummary) && (
              <div className="grid gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs md:grid-cols-2">
                <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-slate-800">
                  <strong className="text-[#0F4C3A]">쿠팡 윙:</strong> {payloadModal.coupangSummary ?? '-'}
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-800">
                  <strong className="text-slate-900">네이버 스마트스토어:</strong> {payloadModal.naverSummary ?? '-'}
                </div>
              </div>
            )}
            <div className="grid gap-4 overflow-y-auto p-5 md:grid-cols-2">
              <div>
                <div className="mb-1.5 text-xs font-extrabold text-[#0F4C3A]">
                  쿠팡 윙 Open API 페이로드 (POST /marketplace/products)
                </div>
                <pre className="max-h-[60vh] overflow-auto rounded-xl bg-slate-900 p-3.5 text-[11px] text-slate-100">
                  {JSON.stringify(payloadModal.coupang, null, 2)}
                </pre>
              </div>
              <div>
                <div className="mb-1.5 text-xs font-extrabold text-slate-900">
                  네이버 스마트스토어 커머스 API 페이로드 (originProduct)
                </div>
                <pre className="max-h-[60vh] overflow-auto rounded-xl bg-slate-900 p-3.5 text-[11px] text-slate-100">
                  {JSON.stringify(payloadModal.naver, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {detailModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  프리미엄 상세페이지 · 영상 빌더 ({detailModalProduct.catalogCode})
                </div>
                <div className="text-[11px] text-slate-500">
                  {detailModalProduct.title} · 상세이미지 {detailModalProduct.detailImageUrls?.length ?? 0}컷 · 영상 {detailModalProduct.videoUrls?.length ?? 0}건
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailModalProduct(null)}
                className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold"
              >
                닫기
              </button>
            </div>

            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
              <label className="block text-[11px] font-bold text-slate-700">
                상품 소개 영상 URL (MP4 직링크 또는 YouTube 주소, 줄바꿈으로 최대 4개 입력 가능)
              </label>
              <div className="mt-1.5 flex gap-2">
                <textarea
                  rows={2}
                  value={detailVideoInput}
                  onChange={(e) => setDetailVideoInput(e.target.value)}
                  placeholder="https://example.com/product-demo.mp4 또는 https://youtu.be/..."
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-[#0F4C3A] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={rebuildingDetail}
                  onClick={async () => {
                    if (!isAuthenticated) {
                      onRequireAuth('상세페이지 고도화 및 영상 반영은 어드민 로그인 후 실행할 수 있습니다.');
                      return;
                    }
                    setRebuildingDetail(true);
                    try {
                      const videoUrls = detailVideoInput
                        .split(/\r?\n/)
                        .map((s) => s.trim())
                        .filter((s) => s.startsWith('http'));
                      const res = await apiRequest<{ product: StoreProduct }>(
                        `/api/admin/products/${detailModalProduct.id}/rebuild-detail`,
                        {
                          method: 'POST',
                          admin: true,
                          body: { videoUrls },
                        },
                      );
                      setDetailModalProduct(res.product);
                      onNotify(
                        `상세페이지 고도화 완료 (상세이미지 ${res.product.detailImageUrls?.length ?? 0}컷 · 영상 ${res.product.videoUrls?.length ?? 0}건)`,
                      );
                      onRefresh();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : '상세페이지 재구성 실패');
                    } finally {
                      setRebuildingDetail(false);
                    }
                  }}
                  className="shrink-0 rounded-xl bg-[#0F4C3A] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
                >
                  {rebuildingDetail ? '분석·재구성 중...' : '원본 이미지·영상 반영 재구성'}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto bg-slate-100 p-4">
              {detailModalProduct.detailHtml ? (
                <iframe
                  title="상세페이지 미리보기"
                  sandbox="allow-popups allow-same-origin"
                  srcDoc={detailModalProduct.detailHtml}
                  className="h-[58vh] w-full rounded-xl border border-slate-200 bg-white"
                />
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-600">
                  상단의 &apos;원본 이미지·영상 반영 재구성&apos; 버튼을 누르면 도매 문구를 제거하고 고품격 상세페이지와 영상을 자동 생성합니다.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
