import {
  DOMEGGOOK_EMONEY_CHARGE_URL,
  DOMEGGOOK_EMONEY_LIST_URL,
  isRealExternalProductId,
  summarizeProductMerchandising,
  type AutopilotEventRecord,
  type ClaimRecord,
  type CsTicketRecord,
  type DomeggookAssetResult,
  type OrderRecord,
  type PlatformIntegrationConfig,
  type SalesChannel,
  type SellerHealthScorecard,
  type StoreProduct,
  type SupplierDirectoryEntry,
} from '@shared/index';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Play,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDateTime, formatKrw, formatPercent } from '../../lib/formatters';
import type { AdminTab } from '../../pages/AdminConsolePage';

export type EventStreamMode = 'LIVE' | 'SNAPSHOT' | 'CONNECTING' | 'DISCONNECTED';

export interface DashboardPayload {
  kpi: {
    publishedProducts: number;
    totalProducts: number;
    avgNetMarginRate: number;
    avgNetProfitKrw: number;
    totalOrders: number;
    grossRevenueKrw: number;
    realizedNetProfitKrw: number;
    estimatedVatPayableKrw: number;
    emoneyBalanceKrw: number;
    openClaimsCount: number;
    autoAnsweredCsRate: number;
    blockedMarginProducts: number;
    outOfStockProducts: number;
  };
  scorecard: SellerHealthScorecard;
  channelSummary: Array<{
    channel: SalesChannel;
    label: string;
    apiConnected?: boolean;
    liveRegisteredProducts?: number;
    eligibleProducts?: number;
    syncedProducts: number;
    blockedProducts: number;
    avgNetMarginRate: number;
    avgNetProfitKrw: number;
    settlementLockupDays: number;
  }>;
  categoryProfitability: Array<{
    categoryName: string;
    productCount: number;
    avgMarginPercent: number;
    avgProfitKrw: number;
  }>;
  suppliers: SupplierDirectoryEntry[];
  config: PlatformIntegrationConfig;
  recentEvents: AutopilotEventRecord[];
}

interface Props {
  data: DashboardPayload;
  products: StoreProduct[];
  orders: OrderRecord[];
  claims: ClaimRecord[];
  tickets: CsTicketRecord[];
  sseMode: EventStreamMode;
  busyAction: string | null;
  lastAssetSync: DomeggookAssetResult | null;
  onRunTick: (forceConfirm: boolean) => void;
  onSyncChannels: () => void;
  onTopupEmoney: () => void;
  onSyncEmoney: () => void;
  onOpenIntegrations?: () => void;
  onNavigateTab?: (tab: AdminTab) => void;
}

export function OverviewTab({
  data,
  products,
  orders,
  claims,
  tickets,
  sseMode,
  busyAction,
  lastAssetSync,
  onRunTick,
  onSyncChannels,
  onTopupEmoney,
  onSyncEmoney,
  onOpenIntegrations,
  onNavigateTab,
}: Props) {
  const { kpi, scorecard } = data;
  const connectedSupplierCount = data.suppliers.filter((s) => s.connected).length;

  // Separate real 6 external marketplaces from internal reference baseline (OWN_MALL)
  const externalChannels = data.channelSummary.filter((c) => c.channel !== 'OWN_MALL');
  const ownMallBaseline = data.channelSummary.find((c) => c.channel === 'OWN_MALL') ?? null;
  const connectedExternalCount = externalChannels.filter((c) => c.apiConnected).length;

  const hasRealOrders = scorecard.hasRealOrderData ?? kpi.totalOrders > 0;
  const hasRealCs = scorecard.hasRealCsData ?? tickets.length > 0;
  const privateApiApproved = Boolean(
    data.config.domeggookPrivateApiApproved ||
      (lastAssetSync?.ok && lastAssetSync.source === 'LIVE_PRIVATE_API'),
  );

  // Stage-by-stage real-time pipeline metrics
  const publishedCount = products.filter((p) => p.status === 'PUBLISHED').length || kpi.publishedProducts;
  const reviewQueueCount = products.filter((p) => p.status === 'REVIEW_QUEUE').length;
  const detailReadyCount = products.filter((p) => Boolean(p.detailHtml && p.detailHtml.length > 200)).length;
  const riskFlaggedCount = products.filter((p) => {
    const md =
      p.merchandising ?? summarizeProductMerchandising({ ...p, merchandising: undefined });
    return md.risks.length > 0;
  }).length;

  const coupangListings = products.filter((p) => {
    const cp = p.channelPlans.find((c) => c.channel === 'COUPANG_WING');
    return Boolean(cp && isRealExternalProductId('COUPANG_WING', cp.externalProductId));
  });
  const naverListings = products.filter((p) => {
    const cp = p.channelPlans.find((c) => c.channel === 'NAVER_SMARTSTORE');
    return Boolean(cp && isRealExternalProductId('NAVER_SMARTSTORE', cp.externalProductId));
  });

  const lastStockSyncEvent = data.recentEvents.find(
    (e) => e.procedureCode === 'P2_MARGIN_GUARD' || e.title.includes('재고') || e.title.includes('크론'),
  );

  const pendingDispatchOrders = orders.filter(
    (o) => o.status === 'PAID' || o.status === 'AWAITING_EMONEY' || o.status === 'MARGIN_HOLD',
  ).length;
  const openTicketsCount = tickets.filter((t) => t.status !== 'CLOSED').length;

  const pipelineStages: Array<{
    step: string;
    title: string;
    statusLabel: string;
    tone: 'emerald' | 'amber' | 'slate';
    primaryMetric: string;
    detailLines: string[];
    targetTab: AdminTab;
  }> = [
    {
      step: '1단계',
      title: '소싱처 연동',
      statusLabel: privateApiApproved ? '전 기능 실연동' : 'Private 승인대기',
      tone: privateApiApproved ? 'emerald' : 'amber',
      primaryMetric: `${connectedSupplierCount} / ${data.suppliers.length}곳 연결`,
      detailLines: [
        `도매꾹 Open API ${data.config.apiKeyConfigured ? '실연동' : '미연동'}`,
        privateApiApproved ? 'Private API 자동발주 활성' : 'Private API 403 승인대기 (6h 감시)',
      ],
      targetTab: 'INTEGRATIONS',
    },
    {
      step: '2단계',
      title: '카탈로그 검수',
      statusLabel: reviewQueueCount > 0 ? `검토대기 ${reviewQueueCount}건` : '전량 준비',
      tone: 'emerald',
      primaryMetric: `준비 ${publishedCount} / 전체 ${products.length || kpi.totalProducts}`,
      detailLines: [
        `상세 HTML ${detailReadyCount}/${products.length || kpi.totalProducts}건`,
        `검토대기 ${reviewQueueCount}건 · 주의표시 ${riskFlaggedCount}건`,
      ],
      targetTab: 'SOURCING',
    },
    {
      step: '3단계',
      title: '외부 마켓 실등록',
      statusLabel: coupangListings.length + naverListings.length > 0 ? '비공개 검증됨' : '미등록',
      tone: connectedExternalCount >= 2 ? 'emerald' : 'amber',
      primaryMetric: `외부 마켓 ${connectedExternalCount} / ${externalChannels.length}`,
      detailLines: [
        `쿠팡 실등록 ${coupangListings.length}건 · 네이버 ${naverListings.length}건`,
        `4대 마켓 CSV 일괄등록 준비됨`,
      ],
      targetTab: 'SOURCING',
    },
    {
      step: '4단계',
      title: '30분 재고·마진 감시',
      statusLabel: kpi.outOfStockProducts + kpi.blockedMarginProducts > 0 ? '차단 가동' : '정상 감시',
      tone: 'emerald',
      primaryMetric: lastStockSyncEvent ? formatDateTime(lastStockSyncEvent.createdAt) : '크론 대기',
      detailLines: [
        `품절차단 ${kpi.outOfStockProducts} · 마진차단 ${kpi.blockedMarginProducts}`,
        '쿠팡·네이버 실채널 역전송 연동',
      ],
      targetTab: 'OVERVIEW',
    },
    {
      step: '5단계',
      title: '주문 수집·자동발주',
      statusLabel: privateApiApproved ? '자동발주 가능' : '승인 후 개시',
      tone: privateApiApproved ? 'emerald' : 'amber',
      primaryMetric: `이머니 ${formatKrw(kpi.emoneyBalanceKrw)}`,
      detailLines: [
        `안전배수 ${scorecard.emoneyCoverageRatio}x · 발주대기 ${pendingDispatchOrders}건`,
        '쿠팡 ACCEPT · 네이버 PAYED 폴링',
      ],
      targetTab: 'OPERATIONS',
    },
    {
      step: '6단계',
      title: '송장·정산·부가세',
      statusLabel: kpi.totalOrders > 0 ? '실거래 집계중' : '개시 대기',
      tone: kpi.totalOrders > 0 ? 'emerald' : 'slate',
      primaryMetric: `실주문 ${kpi.totalOrders}건`,
      detailLines: [
        `순이익 ${formatKrw(kpi.realizedNetProfitKrw)} · VAT ${formatKrw(kpi.estimatedVatPayableKrw)}`,
        `클레임 ${claims.length}건 · 미완료 CS ${openTicketsCount}건`,
      ],
      targetTab: 'OPERATIONS',
    },
  ];

  const channelChartData = externalChannels.map((c) => ({
    name: c.label.split(' ')[0] ?? c.label,
    순이익: c.avgNetProfitKrw,
    순마진율: Number((c.avgNetMarginRate * 100).toFixed(1)),
  }));

  const sseBadge =
    sseMode === 'LIVE'
      ? { label: '실시간 SSE 스트림 수신중', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
      : sseMode === 'SNAPSHOT'
        ? { label: '스냅샷 조회 · 30초 자동갱신', cls: 'bg-sky-50 text-sky-800 border-sky-200' }
        : sseMode === 'CONNECTING'
          ? { label: '스트림 연결 확인 중', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
          : { label: '스트림 대기', cls: 'bg-slate-100 text-slate-500 border-slate-200' };

  return (
    <div className="space-y-6">
      {/* 6-Stage Real-Time Automation Pipeline Progress Board */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              위탁판매 자동화 6단계 실시간 진행 현황
            </h2>
            <p className="text-xs text-slate-500">
              소싱처 연동부터 카탈로그 검수, 외부 6대 마켓 실등록, 30분 재고·마진 감시, 자동발주, 부가세 정산까지의 현재 상태를 실시간 집계합니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-bold text-slate-700">
              모드 {data.config.mode}
            </span>
            <span
              className={`rounded-lg border px-2.5 py-1 font-extrabold ${
                privateApiApproved
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {privateApiApproved
                ? '도매꾹 Private API 승인 완료'
                : '도매꾹 Private API 승인 대기 (403)'}
            </span>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {pipelineStages.map((stage) => {
            const pillCls =
              stage.tone === 'emerald'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : stage.tone === 'amber'
                  ? 'bg-amber-50 text-amber-900 border-amber-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200';
            return (
              <button
                key={stage.step}
                type="button"
                onClick={() => onNavigateTab?.(stage.targetTab)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors hover:border-[#0F4C3A] hover:bg-white"
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] font-extrabold text-slate-500">{stage.step}</span>
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${pillCls}`}>
                      {stage.statusLabel}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs font-extrabold text-slate-900">
                    <span>{stage.title}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F4C3A]" />
                  </div>
                  <div className="mt-2 text-sm font-extrabold text-[#0F4C3A] tabular-nums">
                    {stage.primaryMetric}
                  </div>
                </div>
                <div className="mt-2.5 space-y-0.5 border-t border-slate-200/70 pt-2 text-[11px] leading-snug text-slate-600">
                  {stage.detailLines.map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Control Bar (Separated from Simulation Action) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <div className="text-sm font-extrabold text-slate-900">실운영 즉시 실행 제어</div>
          <p className="text-xs text-slate-500">
            실연동 소싱처{' '}
            <strong className="tabular-nums text-slate-800">
              {connectedSupplierCount}/{data.suppliers.length}
            </strong>{' '}
            · 실연동 외부 마켓{' '}
            <strong className="tabular-nums text-slate-800">
              {connectedExternalCount}/{externalChannels.length}
            </strong>{' '}
            · 오토파일럿 주기{' '}
            <strong className="tabular-nums text-slate-800">{data.config.autopilotIntervalSec}초</strong>
            {onOpenIntegrations && (
              <button
                type="button"
                onClick={onOpenIntegrations}
                className="ml-2 font-bold text-[#0F4C3A] underline underline-offset-2"
              >
                API 키·연동 관리
              </button>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onRunTick(false)}
            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F4C3A] px-3.5 text-xs font-bold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {busyAction === 'tick' ? '점검 실행 중...' : '재고·마진 자율 점검'}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onSyncChannels}
            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C3A]" />
            6대 마켓 페이로드 검증
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onSyncEmoney}
            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#0F4C3A] ${busyAction === 'emoney-sync' ? 'animate-spin' : ''}`} />
            {busyAction === 'emoney-sync' ? '실잔액 조회 중...' : '이머니 실잔액 조회'}
          </button>
          <a
            href={DOMEGGOOK_EMONEY_CHARGE_URL}
            target="_blank"
            rel="noreferrer"
            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-extrabold text-amber-900 hover:bg-amber-100"
          >
            <Wallet className="h-3.5 w-3.5 text-amber-700" />
            도매꾹 충전
            <ExternalLink className="h-3 w-3" />
          </a>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onRunTick(true)}
            title="테스트·수동 정산 진행용"
            className="btn-press inline-flex h-9 items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className="h-3 w-3" />
            {busyAction === 'tick-confirm' ? '처리 중...' : '수동 구매확정 진행(보조)'}
          </button>
          {data.config.mode === 'SANDBOX' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onTopupEmoney}
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Wallet className="h-3.5 w-3.5 text-amber-700" />
              샌드박스 예치금 +50만원
            </button>
          )}
        </div>
      </div>

      {/* Risk Alerts */}
      {scorecard.riskAlerts.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
            <AlertTriangle className="h-4 w-4" />
            자동 방어 경보 ({scorecard.riskAlerts.length}건)
          </div>
          <ul className="mt-1.5 list-disc pl-5 text-xs text-amber-900/90">
            {scorecard.riskAlerts.map((alert) => (
              <li key={alert}>{alert}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 6 Core Operational KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">평균 예상 순마진율 (세금·수수료 반영)</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-[#0F4C3A] tabular-nums">
              {formatPercent(kpi.avgNetMarginRate)}
            </span>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              건당 평균 {formatKrw(kpi.avgNetProfitKrw)}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 tabular-nums">
            판매준비 {publishedCount}건 · 검토대기 {reviewQueueCount}건 · 마진차단 {kpi.blockedMarginProducts}건 · 품절차단 {kpi.outOfStockProducts}건
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">누적 실매출 및 실현 순이익</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
              {formatKrw(kpi.realizedNetProfitKrw)}
            </span>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              총매출 {formatKrw(kpi.grossRevenueKrw)}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 tabular-nums">
            누적 실주문 {kpi.totalOrders}건 · 예상 부가세 납부액 {formatKrw(kpi.estimatedVatPayableKrw)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-500">도매꾹 e-money 예치금</span>
            {privateApiApproved ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                실잔액 연동됨
              </span>
            ) : (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                Private API 승인 대기
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
              {formatKrw(kpi.emoneyBalanceKrw)}
            </span>
            <span className="text-xs font-bold text-emerald-700 tabular-nums">
              안전배수 {scorecard.emoneyCoverageRatio}x
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 tabular-nums">
            {lastAssetSync?.ok && lastAssetSync.source === 'LIVE_PRIVATE_API' ? (
              <span>
                현금성 {formatKrw(lastAssetSync.emoneyCashKrw)} · 카드성 {formatKrw(lastAssetSync.emoneyCardKrw)} · 포인트 {lastAssetSync.pointKrw.toLocaleString()}P
              </span>
            ) : (
              <span>미정산 운전자본 잠김액 {formatKrw(scorecard.cashflowLockupKrw)} · 승인 전 수동 기준액</span>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2 text-[11px] font-bold">
            <a
              href={DOMEGGOOK_EMONEY_CHARGE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#0F4C3A] underline underline-offset-2"
            >
              충전 페이지
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={DOMEGGOOK_EMONEY_LIST_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-slate-600 underline underline-offset-2 hover:text-slate-900"
            >
              사용 내역
            </a>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onSyncEmoney}
              className="text-slate-700 underline underline-offset-2 hover:text-slate-900 disabled:opacity-50"
            >
              getMyAsset 조회
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">쿠팡 윙 셀러점수 (3대 SLA)</div>
          <div className="mt-2 flex items-baseline justify-between">
            {hasRealOrders ? (
              <>
                <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
                  {scorecard.estimatedWingSellerScore}점
                </span>
                <span
                  className={`text-xs font-semibold ${
                    scorecard.estimatedWingSellerScore >= 90 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {scorecard.estimatedWingSellerScore >= 90 ? '페널티 안전권' : '주의 구간'}
                </span>
              </>
            ) : (
              <>
                <span className="text-2xl font-extrabold text-slate-400">집계 대기</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 tabular-nums">
                  실주문 0건
                </span>
              </>
            )}
          </div>
          <div className="mt-2 text-[11px] text-slate-500 tabular-nums">
            {hasRealOrders
              ? `정시출고 ${formatPercent(scorecard.onTimeDispatchRate, 0)} · 주문이행 ${formatPercent(scorecard.orderFulfillmentRate, 0)} · 24h CS ${hasRealCs ? formatPercent(scorecard.csWithin24hRate, 0) : '문의 0건'}`
              : '첫 실주문 발생 시 정시출고·주문이행·24h CS 실측 점수가 자동 산출됩니다.'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">외부 마켓 매뉴얼 사전 준수율</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-[#0F4C3A] tabular-nums">
              {formatPercent(scorecard.manualRuleComplianceRate)}
            </span>
            <span className="text-xs font-semibold text-slate-500">6대 외부 마켓 규칙 검사</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            이미지·고시정보·출고지/반품지·옵션차·세금계산서 자동 검증
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">클레임 및 CS 처리 현황</div>
          <div className="mt-2 flex items-baseline justify-between">
            {hasRealCs ? (
              <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
                {formatPercent(kpi.autoAnsweredCsRate, 0)}
              </span>
            ) : (
              <span className="text-2xl font-extrabold text-slate-400">문의 0건</span>
            )}
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              진행 클레임 {kpi.openClaimsCount}건
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            클레임 귀책 판정 및 24h CS 초안 지원 (마켓 환불 최종 승인은 셀러센터 확인)
          </div>
        </div>
      </div>

      {/* 6 External Marketplaces Chart & Table (xl:grid-cols-12 avoids 1024px cramping) */}
      <div className="grid gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 xl:col-span-6">
          <h3 className="text-sm font-extrabold text-slate-900">
            외부 6대 판매 마켓별 예상 평균 순이익 (원)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            각 마켓의 카테고리 수수료, 배송비 수수료(3.3~3.63%), 부가세를 차감한 건당 예상 순이익
          </p>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={channelChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip formatter={(val: number) => `${val.toLocaleString()}원`} />
                <Bar dataKey="순이익" fill="#0F4C3A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 xl:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">
              외부 6대 마켓 실연동 · 실등록 · 마진적합 현황
            </h3>
            {onOpenIntegrations && (
              <button
                type="button"
                onClick={onOpenIntegrations}
                className="text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
              >
                마켓 키 등록
              </button>
            )}
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                  <th className="py-2 pr-2 font-bold">외부 판매 마켓</th>
                  <th className="px-2 py-2 text-center font-bold whitespace-nowrap">API 연동</th>
                  <th className="px-2.5 py-2 text-right font-bold whitespace-nowrap">실등록 / 적합</th>
                  <th className="px-2.5 py-2 text-right font-bold whitespace-nowrap">순마진</th>
                  <th className="pl-2.5 py-2 text-right font-bold whitespace-nowrap">정산잠김</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {externalChannels.map((ch) => {
                  const connected = Boolean(ch.apiConnected);
                  const liveCount = ch.liveRegisteredProducts ?? 0;
                  const eligibleCount = ch.eligibleProducts ?? ch.syncedProducts;
                  return (
                    <tr key={ch.channel}>
                      <td className="py-2.5 pr-2 font-semibold text-slate-800 whitespace-nowrap">
                        {ch.label}
                      </td>
                      <td className="px-2 py-2.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            connected
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {connected ? '실연동' : '미연동'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                        <span className={`font-extrabold ${liveCount > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                          {liveCount}건
                        </span>
                        <span className="ml-1 text-[10px] text-slate-400">
                          / 적합 {eligibleCount}
                        </span>
                        {ch.blockedProducts > 0 && (
                          <span className="ml-1 text-[10px] text-rose-600">
                            (차단 {ch.blockedProducts})
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-bold text-[#0F4C3A] whitespace-nowrap">
                        {formatPercent(ch.avgNetMarginRate)}
                      </td>
                      <td className="pl-2.5 py-2.5 text-right text-slate-600 whitespace-nowrap">
                        D+{ch.settlementLockupDays}일
                      </td>
                    </tr>
                  );
                })}
                {ownMallBaseline && (
                  <tr className="bg-slate-50/80 text-slate-500">
                    <td className="py-2 pr-2 text-[11px] font-medium whitespace-nowrap">
                      내부 마진 기준가 (자체몰 미운영)
                    </td>
                    <td className="px-2 py-2 text-center whitespace-nowrap">
                      <span className="inline-block rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        기준용
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-right text-[11px] whitespace-nowrap">
                      준비 {ownMallBaseline.syncedProducts}건
                    </td>
                    <td className="px-2.5 py-2 text-right text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                      {formatPercent(ownMallBaseline.avgNetMarginRate)}
                    </td>
                    <td className="pl-2.5 py-2 text-right text-[11px] whitespace-nowrap">
                      참고용
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Real-Time Autopilot Audit Stream */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#0F4C3A]" />
            <h3 className="text-sm font-extrabold text-slate-900">
              실시간 자율 운영 오토파일럿 로그 ({data.recentEvents.length}건)
            </h3>
          </div>
          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${sseBadge.cls}`}>
            {sseBadge.label}
          </span>
        </div>

        <div className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto">
          {data.recentEvents.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              기록된 오토파일럿 이벤트가 없습니다.
            </div>
          ) : (
            data.recentEvents.map((evt) => {
              const badgeTone =
                evt.severity === 'CRITICAL'
                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                  : evt.severity === 'WARN'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : evt.severity === 'SUCCESS'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200';
              return (
                <div
                  key={evt.id}
                  className="flex flex-col gap-1 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2">
                    <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${badgeTone}`}>
                      {evt.procedureCode}
                    </span>
                    <div>
                      <div className="font-bold text-slate-900">{evt.title}</div>
                      <div className="text-slate-600">{evt.detail}</div>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                    {formatDateTime(evt.createdAt)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
