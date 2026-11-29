import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  mergeAutopilotEvents,
  type AdminAuthStatus,
  type AutopilotEventRecord,
  type ClaimRecord,
  type ConsignmentExceptionScenario,
  type CsTicketRecord,
  type DomeggookAssetResult,
  type LedgerEntryRecord,
  type MarginPolicy,
  type MerchandisingProfile,
  type OrderRecord,
  type SellerManualRule,
  type StoreProduct,
  type SupplierSource,
  type WinningNichePreset,
} from '@shared/index';
import {
  BookOpenCheck,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Eye,
  KeyRound,
  LayoutDashboard,
  Layers,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  ApiError,
  apiRequest,
  buildApiUrl,
  clearStoredAdminAuth,
  ensureAdminKey,
  getAdminAuthHeaders,
  getStoredAdminKey,
  getStoredAdminToken,
} from '../lib/apiClient';
import { AdminAuthModal, type AuthModalMode } from '../components/admin/AdminAuthModal';
import { MarginLabTab } from '../components/admin/MarginLabTab';
import { ManualsAndAdaptationTab } from '../components/admin/ManualsAndAdaptationTab';
import { OperationsAndLedgerTab } from '../components/admin/OperationsAndLedgerTab';
import { OverviewTab, type DashboardPayload, type EventStreamMode } from '../components/admin/OverviewTab';
import { SourcingAndProductsTab } from '../components/admin/SourcingAndProductsTab';

export type AdminTab = 'OVERVIEW' | 'SOURCING' | 'OPERATIONS' | 'MARGIN' | 'INTEGRATIONS' | 'MANUALS';

interface LiveRule extends SellerManualRule {
  liveStats: {
    checked: number;
    passed: number;
    failed: number;
    complianceRate: number;
  };
}

const DEFAULT_AUTH_STATUS: AdminAuthStatus = {
  accountExists: false,
  username: null,
  authenticated: false,
  authMethod: 'NONE',
  sessionExpiresAt: null,
};

export function AdminConsolePage() {
  const [activeTab, setActiveTab] = useState<AdminTab>('OVERVIEW');
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus>(DEFAULT_AUTH_STATUS);
  const [authChecked, setAuthChecked] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('LOGIN');
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sseMode, setSseMode] = useState<EventStreamMode>('CONNECTING');

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [policy, setPolicy] = useState<MarginPolicy | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [lastAssetSync, setLastAssetSync] = useState<DomeggookAssetResult | null>(null);
  const [winningPresets, setWinningPresets] = useState<WinningNichePreset[]>([]);
  const [audits, setAudits] = useState<
    Array<{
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
    }>
  >([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [tickets, setTickets] = useState<CsTicketRecord[]>([]);
  const [ledger, setLedger] = useState<LedgerEntryRecord[]>([]);
  const [rules, setRules] = useState<LiveRule[]>([]);
  const [exceptions, setExceptions] = useState<ConsignmentExceptionScenario[]>([]);
  const [adaptation, setAdaptation] = useState<{
    supplierMappings: Array<{
      source: SupplierSource;
      version: string;
      updatedAt: string;
      titlePaths: string[];
      supplyPricePaths: string[];
      stockPaths: string[];
      shippingFeePaths: string[];
      lastDriftStatus: 'HEALTHY' | 'FALLBACK_USED' | 'DRIFT_ALERT' | 'NOT_CONNECTED';
      lastDriftMessage: string;
    }>;
  }>({ supplierMappings: [] });

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3500);
  };

  const openAuthModal = useCallback(
    (mode?: AuthModalMode, reason?: string | null) => {
      const targetMode = mode ?? (authStatus.accountExists ? 'LOGIN' : 'SETUP');
      setAuthModalMode(targetMode);
      setAuthModalReason(reason ?? null);
      setAuthModalOpen(true);
    },
    [authStatus.accountExists],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Check auth status first so unauthenticated visitors never trigger 401 console errors
      const statusRes = await apiRequest<{ auth: AdminAuthStatus }>('/api/admin/auth/status', {
        admin: true,
      });
      const nextAuth = statusRes.auth ?? DEFAULT_AUTH_STATUS;
      setAuthStatus(nextAuth);
      setAuthChecked(true);

      if (!nextAuth.authenticated) {
        if (getStoredAdminToken() || getStoredAdminKey()) {
          clearStoredAdminAuth();
        }
        setDashboard(null);
        setPolicy(null);
        setProducts([]);
        setAudits([]);
        setOrders([]);
        setClaims([]);
        setTickets([]);
        setLedger([]);
        setSseMode('DISCONNECTED');
        return;
      }

      // 2. Load full internal operations payload once authenticated
      const [dash, prds, aud, man, ords, clms, cs, ldg] = await Promise.all([
        apiRequest<DashboardPayload & { policy: MarginPolicy; auth?: AdminAuthStatus }>(
          '/api/admin/dashboard',
          { admin: true },
        ),
        apiRequest<{ products: StoreProduct[] }>('/api/admin/products', { admin: true }),
        apiRequest<{ audits: typeof audits; winningPresets?: WinningNichePreset[] }>(
          '/api/admin/sourcing/audits',
          { admin: true },
        ),
        apiRequest<{
          rules: LiveRule[];
          exceptions: ConsignmentExceptionScenario[];
          adaptation: typeof adaptation;
        }>('/api/admin/manuals', { admin: true }),
        apiRequest<{ orders: OrderRecord[] }>('/api/admin/orders', { admin: true }),
        apiRequest<{ claims: ClaimRecord[] }>('/api/admin/claims', { admin: true }),
        apiRequest<{ tickets: CsTicketRecord[] }>('/api/admin/cs', { admin: true }),
        apiRequest<{ entries: LedgerEntryRecord[] }>('/api/admin/ledger', { admin: true }),
      ]);

      setDashboard({
        ...dash,
        recentEvents: mergeAutopilotEvents([], dash.recentEvents ?? [], 40),
      });
      setPolicy(dash.policy);
      setProducts(prds.products);
      setAudits(aud.audits);
      if (aud.winningPresets) {
        setWinningPresets(aud.winningPresets);
      }
      setRules(man.rules);
      setExceptions(man.exceptions);
      setAdaptation(man.adaptation);
      setOrders(ords.orders);
      setClaims(clms.claims);
      setTickets(cs.tickets);
      setLedger(ldg.entries);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAdminAuth();
        setAuthStatus((prev) => ({
          ...prev,
          authenticated: false,
          authMethod: 'NONE',
          sessionExpiresAt: null,
        }));
        setAuthChecked(true);
        setDashboard(null);
      } else {
        notify(err instanceof Error ? err.message : '관제 데이터를 불러오지 못했습니다.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void ensureAdminKey().finally(() => {
      void loadAll();
    });
  }, [loadAll]);

  // Honest, deduplicated SSE / Snapshot event sync (eliminates Worker 3s reconnect duplication)
  useEffect(() => {
    if (!authStatus.authenticated) {
      setSseMode('DISCONNECTED');
      return;
    }

    const controller = new AbortController();
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    const mergeIncoming = (items: AutopilotEventRecord[]) => {
      if (items.length === 0) return;
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              recentEvents: mergeAutopilotEvents(prev.recentEvents, items, 40),
            }
          : prev,
      );
    };

    const startSnapshotPolling = () => {
      setSseMode('SNAPSHOT');
      pollTimer = setInterval(() => {
        if (cancelled) return;
        void apiRequest<{ events: AutopilotEventRecord[] }>('/api/admin/events', { admin: true })
          .then((res) => mergeIncoming(res.events ?? []))
          .catch(() => undefined);
      }, 30000);
    };

    const connect = async () => {
      setSseMode('CONNECTING');
      try {
        const res = await fetch(buildApiUrl('/api/admin/events/stream'), {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            ...getAdminAuthHeaders(),
          },
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          if (!cancelled) startSnapshotPolling();
          return;
        }

        const streamModeHeader = (res.headers.get('x-stream-mode') ?? '').toLowerCase();
        const isSnapshot = streamModeHeader === 'snapshot';
        if (!cancelled) {
          setSseMode(isSnapshot ? 'SNAPSHOT' : 'LIVE');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          const batch: AutopilotEventRecord[] = [];
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;
            try {
              const parsed = JSON.parse(payload) as AutopilotEventRecord;
              if (parsed && parsed.id) batch.push(parsed);
            } catch {
              // Ignore non-JSON keepalive
            }
          }
          if (batch.length > 0 && !cancelled) {
            mergeIncoming(batch);
          }
        }

        if (!cancelled) {
          // Stream ended cleanly (Workers snapshot response) — switch to gentle 30s polling
          startSnapshotPolling();
        }
      } catch {
        if (!cancelled && !controller.signal.aborted) {
          startSnapshotPolling();
        }
      }
    };

    void connect();

    return () => {
      cancelled = true;
      controller.abort();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [authStatus.authenticated]);

  const requireEditAuth = (reason: string): boolean => {
    if (authStatus.authenticated) return true;
    openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP', reason);
    return false;
  };

  const handleProtectedError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.status === 401) {
      openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP', err.message);
      return;
    }
    notify(err instanceof Error ? err.message : fallback);
  };

  const handleRunTick = async (forceConfirm: boolean) => {
    if (!requireEditAuth('자율 운영 사이클 실행은 어드민 계정 로그인 후 실행할 수 있습니다.')) return;
    setBusyAction(forceConfirm ? 'tick-confirm' : 'tick');
    try {
      const res = await apiRequest<{
        sync: { repricedCount: number; pausedMarginCount: number; outOfStockCount: number };
        fulfillment: { shippedCount: number; deliveredCount: number; confirmedCount: number };
      }>('/api/admin/autopilot/tick', {
        method: 'POST',
        admin: true,
        body: { forceConfirmDelivered: forceConfirm },
      });
      notify(
        `자율 점검 완료 · 재가격 ${res.sync.repricedCount} / 품절차단 ${res.sync.outOfStockCount} / 송장 ${res.fulfillment.shippedCount} / 구매확정 ${res.fulfillment.confirmedCount}`,
      );
      await loadAll();
    } catch (err) {
      handleProtectedError(err, '오토파일럿 실행 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncChannels = async () => {
    if (!requireEditAuth('멀티채널 등록 페이로드 점검은 어드민 계정 로그인 후 실행할 수 있습니다.')) return;
    setBusyAction('channels');
    try {
      const res = await apiRequest<{ syncedCount: number; blockedCount: number }>(
        '/api/admin/channels/sync',
        { method: 'POST', admin: true, body: {} },
      );
      notify(`멀티채널 페이로드 검증 완료 · 적합 ${res.syncedCount}건 / 차단 ${res.blockedCount}건`);
      await loadAll();
    } catch (err) {
      handleProtectedError(err, '채널 페이로드 검증 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTopupEmoney = async () => {
    if (!requireEditAuth('예치금 기록 반영은 어드민 계정 로그인 후 실행할 수 있습니다.')) return;
    setBusyAction('emoney');
    try {
      await apiRequest('/api/admin/emoney/topup', {
        method: 'POST',
        admin: true,
        body: { amountKrw: 500000, memo: '관제센터 운영 예치금 충전 기록' },
      });
      notify('도매꾹 e-money 500,000원 충전 기록 반영 완료');
      await loadAll();
    } catch (err) {
      handleProtectedError(err, '예치금 기록 반영 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncEmoney = async () => {
    if (!requireEditAuth('도매꾹 실잔액 조회(getMyAsset)는 어드민 계정 로그인 후 실행할 수 있습니다.')) return;
    setBusyAction('emoney-sync');
    try {
      const res = await apiRequest<{ asset: DomeggookAssetResult }>('/api/admin/emoney/sync', {
        method: 'POST',
        admin: true,
        body: {},
      });
      setLastAssetSync(res.asset);
      notify(res.asset.message);
      await loadAll();
    } catch (err) {
      handleProtectedError(err, '도매꾹 실잔액 조회 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/admin/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network issue
    }
    clearStoredAdminAuth();
    setAuthStatus((prev) => ({
      ...prev,
      authenticated: false,
      authMethod: 'NONE',
      sessionExpiresAt: null,
    }));
    setDashboard(null);
    setProducts([]);
    notify('어드민 로그아웃 완료');
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'OVERVIEW', label: '실시간 관제', icon: LayoutDashboard },
    { id: 'SOURCING', label: '상품·실등록', icon: Layers },
    { id: 'OPERATIONS', label: '주문·발주·정산', icon: ClipboardList },
    { id: 'MARGIN', label: '마진·정책', icon: Calculator },
    { id: 'INTEGRATIONS', label: 'API 연동', icon: KeyRound },
    { id: 'MANUALS', label: '매뉴얼·예외', icon: BookOpenCheck },
  ];

  // Full Private Login Gate when unauthenticated (zero internal business data leaked)
  if (authChecked && !authStatus.authenticated) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-10 text-slate-900">
        <div className="mb-6 text-center">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-[11px] font-extrabold text-[#0F4C3A]">
            <ShieldCheck className="h-3.5 w-3.5" />
            INTERNAL OPERATIONS OS · PRIVATE ACCESS ONLY
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
            모아셀렉트 위탁판매 자동화 관제 OS
          </h1>
          <p className="mt-1.5 text-xs text-slate-500">
            도매 소싱 · 쿠팡/네이버/4대 마켓 등록 · 30분 재고감시 · 자동발주 · 부가세 정산 통합 콘솔
          </p>
        </div>

        <AdminAuthModal
          open={true}
          embedded={true}
          mode={authStatus.accountExists ? 'LOGIN' : 'SETUP'}
          authStatus={authStatus}
          reason={authModalReason}
          onClose={() => undefined}
          onAuthenticated={(nextAuth, message) => {
            setAuthStatus(nextAuth);
            setAuthModalReason(null);
            notify(message);
            void loadAll();
          }}
        />

        {toast && (
          <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xl">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>{toast}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-xs font-black tracking-tight text-white">
              MS
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <span>모아셀렉트 관제 OS</span>
                <span className="rounded bg-[#0F4C3A]/10 px-1.5 py-0.5 text-[10px] font-extrabold text-[#0F4C3A]">
                  내부 전용
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                5대 도매소싱처 · 외부 6대 판매마켓 · 실시간 재고·마진 자율 관제
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/preview"
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Eye className="h-3.5 w-3.5 text-[#0F4C3A]" />
              상세 검수 뷰
            </Link>

            {authStatus.authenticated && (
              <>
                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C3A]" />
                  {authStatus.username}
                </span>
                {authStatus.accountExists && (
                  <button
                    type="button"
                    onClick={() => openAuthModal('CHANGE_PASSWORD')}
                    className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    비밀번호 변경
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  로그아웃
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void loadAll()}
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              새로고침
            </button>
          </div>
        </div>

        {/* Wrap-safe concise navigation bar: zero horizontal scrollbar at 1024px & 768px */}
        <nav className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-1 border-t border-slate-100 px-4 py-2 sm:px-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`btn-press inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {loading && !dashboard ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm font-semibold text-slate-500">
            내부 자동화 관제 데이터를 불러오는 중입니다...
          </div>
        ) : (
          <>
            {activeTab === 'OVERVIEW' && dashboard && (
              <OverviewTab
                data={dashboard}
                products={products}
                orders={orders}
                claims={claims}
                tickets={tickets}
                sseMode={sseMode}
                busyAction={busyAction}
                lastAssetSync={lastAssetSync}
                onRunTick={handleRunTick}
                onSyncChannels={handleSyncChannels}
                onTopupEmoney={handleTopupEmoney}
                onSyncEmoney={handleSyncEmoney}
                onOpenIntegrations={() => setActiveTab('INTEGRATIONS')}
                onNavigateTab={(tab) => setActiveTab(tab)}
              />
            )}

            {activeTab === 'SOURCING' && dashboard && (
              <SourcingAndProductsTab
                products={products}
                audits={audits}
                suppliers={dashboard.suppliers}
                config={dashboard.config}
                winningPresets={winningPresets}
                isAuthenticated={authStatus.authenticated}
                onRequireAuth={(reason) => openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP', reason)}
                onOpenIntegrations={() => setActiveTab('INTEGRATIONS')}
                onRefresh={() => void loadAll()}
                onNotify={notify}
              />
            )}

            {activeTab === 'OPERATIONS' && (
              <OperationsAndLedgerTab
                products={products}
                orders={orders}
                claims={claims}
                tickets={tickets}
                ledger={ledger}
                onRefresh={() => void loadAll()}
                onNotify={notify}
              />
            )}

            {activeTab === 'MARGIN' && policy && (
              <MarginLabTab
                policy={policy}
                isAuthenticated={authStatus.authenticated}
                onRequireAuth={(reason) => openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP', reason)}
                onPolicySaved={() => void loadAll()}
                onNotify={notify}
              />
            )}

            {activeTab === 'INTEGRATIONS' && dashboard && (
              <ManualsAndAdaptationTab
                viewMode="INTEGRATIONS"
                rules={rules}
                exceptions={exceptions}
                adaptation={adaptation}
                config={dashboard.config}
                isAuthenticated={authStatus.authenticated}
                onRequireAuth={(reason) => openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP', reason)}
                onRefresh={() => void loadAll()}
                onNotify={notify}
              />
            )}

            {activeTab === 'MANUALS' && dashboard && (
              <ManualsAndAdaptationTab
                viewMode="MANUALS"
                rules={rules}
                exceptions={exceptions}
                adaptation={adaptation}
                config={dashboard.config}
                isAuthenticated={authStatus.authenticated}
                onRequireAuth={(reason) => openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP', reason)}
                onRefresh={() => void loadAll()}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      <AdminAuthModal
        open={authModalOpen}
        mode={authModalMode}
        authStatus={authStatus}
        reason={authModalReason}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthModalReason(null);
        }}
        onAuthenticated={(nextAuth, message) => {
          setAuthStatus(nextAuth);
          setAuthModalOpen(false);
          setAuthModalReason(null);
          notify(message);
          void loadAll();
        }}
      />

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
