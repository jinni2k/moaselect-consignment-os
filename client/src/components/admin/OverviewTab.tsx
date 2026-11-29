import {
  DOMEGGOOK_EMONEY_CHARGE_URL,
  DOMEGGOOK_EMONEY_LIST_URL,
  type AutopilotEventRecord,
  type DomeggookAssetResult,
  type PlatformIntegrationConfig,
  type SalesChannel,
  type SellerHealthScorecard,
  type SupplierDirectoryEntry,
} from '@shared/index';
import {
  Activity,
  AlertTriangle,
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
  busyAction: string | null;
  lastAssetSync: DomeggookAssetResult | null;
  onRunTick: (forceConfirm: boolean) => void;
  onSyncChannels: () => void;
  onTopupEmoney: () => void;
  onSyncEmoney: () => void;
  onOpenIntegrations?: () => void;
}

export function OverviewTab({
  data,
  busyAction,
  lastAssetSync,
  onRunTick,
  onSyncChannels,
  onTopupEmoney,
  onSyncEmoney,
  onOpenIntegrations,
}: Props) {
  const { kpi, scorecard } = data;
  const connectedSupplierCount = data.suppliers.filter((s) => s.connected).length;
  const connectedChannelCount = data.channelSummary.filter(
    (c) => c.apiConnected ?? c.channel === 'OWN_MALL',
  ).length;
  const hasRealOrders = scorecard.hasRealOrderData ?? kpi.totalOrders > 0;
  const hasRealCs = scorecard.hasRealCsData ?? false;

  const channelChartData = data.channelSummary.map((c) => ({
    name: c.label.split(' ')[0] ?? c.label,
    순이익: c.avgNetProfitKrw,
    순마진율: Number((c.avgNetMarginRate * 100).toFixed(1)),
  }));

  return (
    <div className="space-y-6">
      {/* Control Actions Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900">
            자율 위탁 운영 엔진 실시간 관제
          </h2>
          <p className="text-xs text-slate-500">
            연동 모드 <strong className="text-slate-800">{data.config.mode}</strong> · 오토파일럿 주기{' '}
            <strong className="tabular-nums text-slate-800">{data.config.autopilotIntervalSec}초</strong> ·{' '}
            실연동 소싱처 <strong className="tabular-nums text-slate-800">{connectedSupplierCount}/{data.suppliers.length}</strong> ·{' '}
            실연동 판매채널 <strong className="tabular-nums text-slate-800">{connectedChannelCount}/{data.channelSummary.length}</strong>
            {onOpenIntegrations && (
              <button
                type="button"
                onClick={onOpenIntegrations}
                className="ml-2 font-bold text-[#0F4C3A] underline underline-offset-2"
              >
                사이트별 연동 등록
              </button>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onRunTick(false)}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0F4C3A] px-4 text-xs font-bold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {busyAction === 'tick' ? '실행 중...' : '전 절차 자율 사이클 실행'}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => onRunTick(true)}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            송장·배송·구매확정 진행
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onSyncChannels}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C3A]" />
            7채널 등록 페이로드 동기화
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onSyncEmoney}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#0F4C3A] ${busyAction === 'emoney-sync' ? 'animate-spin' : ''}`} />
            {busyAction === 'emoney-sync' ? '실잔액 조회 중...' : '실잔액 조회 (getMyAsset)'}
          </button>
          <a
            href={DOMEGGOOK_EMONEY_CHARGE_URL}
            target="_blank"
            rel="noreferrer"
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-xs font-extrabold text-amber-900 hover:bg-amber-100"
          >
            <Wallet className="h-3.5 w-3.5 text-amber-700" />
            도매꾹 이머니 충전
            <ExternalLink className="h-3 w-3" />
          </a>
          {data.config.mode === 'SANDBOX' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onTopupEmoney}
              className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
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

      {/* 6 Institutional KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">평균 실질 순마진율 (전 비용·세금 차감 후)</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-[#0F4C3A] tabular-nums">
              {formatPercent(kpi.avgNetMarginRate)}
            </span>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              건당 평균 {formatKrw(kpi.avgNetProfitKrw)}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 tabular-nums">
            판매중 {kpi.publishedProducts}건 / 마진차단 {kpi.blockedMarginProducts}건 / 품절차단 {kpi.outOfStockProducts}건
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">누적 매출 및 실현 순이익</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
              {formatKrw(kpi.realizedNetProfitKrw)}
            </span>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              총매출 {formatKrw(kpi.grossRevenueKrw)}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 tabular-nums">
            누적 주문 {kpi.totalOrders}건 · 예상 부가세 납부액 {formatKrw(kpi.estimatedVatPayableKrw)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-500">도매꾹 e-money 예치금 및 현금흐름</span>
            {lastAssetSync?.pendingPrivateApiApproval ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                Private API 승인 대기
              </span>
            ) : lastAssetSync?.ok && lastAssetSync.source === 'LIVE_PRIVATE_API' ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                실잔액 동기화됨
              </span>
            ) : null}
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
              <span>미정산 운전자본 잠김액 {formatKrw(scorecard.cashflowLockupKrw)}</span>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2 text-[11px] font-bold">
            <a
              href={DOMEGGOOK_EMONEY_CHARGE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#0F4C3A] underline underline-offset-2"
            >
              충전 페이지 바로가기
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={DOMEGGOOK_EMONEY_LIST_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-slate-600 underline underline-offset-2 hover:text-slate-900"
            >
              충전·사용 내역
            </a>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onSyncEmoney}
              className="text-slate-700 underline underline-offset-2 hover:text-slate-900 disabled:opacity-50"
            >
              getMyAsset 동기화
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">쿠팡 윙 예상 셀러점수 (3대 SLA)</div>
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
          <div className="text-xs font-bold text-slate-500">판매채널 매뉴얼 자동 준수율</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-[#0F4C3A] tabular-nums">
              {formatPercent(scorecard.manualRuleComplianceRate)}
            </span>
            <span className="text-xs font-semibold text-slate-500">7대 마켓 규칙 사전 감사</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            이미지·고시정보·출고지/반품지·옵션차·세금계산서 자동 검증
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-bold text-slate-500">클레임 및 CS 자동 처리율</div>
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
            업체 재고오류 시 0원 무료반품·전액환불 자동 집행 규칙 활성화
          </div>
        </div>
      </div>

      {/* 7-Channel Comparison Table & Chart */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <h3 className="text-sm font-extrabold text-slate-900">
            7대 판매 채널별 예상 평균 순이익 비교 (원)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            각 채널의 카테고리 수수료, 배송비 수수료(3.3%), 부가세를 모두 차감한 건당 예상 순이익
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

        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">
              7대 채널 실연동 · 실등록 · 마진적합 현황
            </h3>
            {onOpenIntegrations && (
              <button
                type="button"
                onClick={onOpenIntegrations}
                className="text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
              >
                채널 키 등록
              </button>
            )}
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                  <th className="py-2 font-bold">판매 채널</th>
                  <th className="py-2 text-center font-bold">연동</th>
                  <th className="py-2 text-right font-bold">실등록 / 적합</th>
                  <th className="py-2 text-right font-bold">순마진</th>
                  <th className="py-2 text-right font-bold">정산잠김</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {data.channelSummary.map((ch) => {
                  const connected = ch.apiConnected ?? ch.channel === 'OWN_MALL';
                  const liveCount = ch.liveRegisteredProducts ?? (ch.channel === 'OWN_MALL' ? ch.syncedProducts : 0);
                  const eligibleCount = ch.eligibleProducts ?? ch.syncedProducts;
                  return (
                    <tr key={ch.channel}>
                      <td className="py-2.5 font-semibold text-slate-800">{ch.label}</td>
                      <td className="py-2.5 text-center">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                            connected
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {connected ? '실연동' : '미연동'}
                        </span>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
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
                      <td className="py-2.5 text-right font-bold text-[#0F4C3A]">
                        {formatPercent(ch.avgNetMarginRate)}
                      </td>
                      <td className="py-2.5 text-right text-slate-600">
                        D+{ch.settlementLockupDays}일
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Real-Time Autopilot Audit Stream */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#0F4C3A]" />
            <h3 className="text-sm font-extrabold text-slate-900">
              실시간 자율 운영 오토파일럿 로그 (SSE 라이브 스트림)
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-emerald-700">실시간 연결됨</span>
        </div>

        <div className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto">
          {data.recentEvents.map((evt) => {
            const badgeTone =
              evt.severity === 'CRITICAL'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : evt.severity === 'WARN'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : evt.severity === 'SUCCESS'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200';
            return (
              <div key={evt.id} className="flex flex-col gap-1 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between">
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
          })}
        </div>
      </div>
    </div>
  );
}
