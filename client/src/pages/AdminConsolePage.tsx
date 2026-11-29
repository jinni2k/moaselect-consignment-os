import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  AdminAuthStatus,
  AutopilotEventRecord,
  ClaimRecord,
  ConsignmentExceptionScenario,
  CsTicketRecord,
  DomeggookAssetResult,
  LedgerEntryRecord,
  MarginPolicy,
  MerchandisingProfile,
  OrderRecord,
  SellerManualRule,
  StoreProduct,
  SupplierSource,
  WinningNichePreset,
} from '@shared/index';
import {
  ArrowLeft,
  BookOpenCheck,
  Calculator,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  LayoutDashboard,
  Layers,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  ApiError,
  apiRequest,
  buildApiUrl,
  clearStoredAdminAuth,
  ensureAdminKey,
  getStoredAdminKey,
  getStoredAdminToken,
} from '../lib/apiClient';
import { AdminAuthModal, type AuthModalMode } from '../components/admin/AdminAuthModal';
import { MarginLabTab } from '../components/admin/MarginLabTab';
import { ManualsAndAdaptationTab } from '../components/admin/ManualsAndAdaptationTab';
import { OperationsAndLedgerTab } from '../components/admin/OperationsAndLedgerTab';
import { OverviewTab, type DashboardPayload } from '../components/admin/OverviewTab';
import { SourcingAndProductsTab } from '../components/admin/SourcingAndProductsTab';

type AdminTab = 'OVERVIEW' | 'SOURCING' | 'MARGIN' | 'OPERATIONS' | 'INTEGRATIONS' | 'MANUALS';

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
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('LOGIN');
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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
      // Load read-only non-PII monitoring views immediately without blocking on login
      const [dash, prds, aud, man] = await Promise.all([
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
      ]);

      const nextAuth: AdminAuthStatus = dash.auth ?? DEFAULT_AUTH_STATUS;
      setAuthStatus(nextAuth);
      setDashboard(dash);
      setPolicy(dash.policy);
      setProducts(prds.products);
      setAudits(aud.audits);
      if (aud.winningPresets) {
        setWinningPresets(aud.winningPresets);
      }
      setRules(man.rules);
      setExceptions(man.exceptions);
      setAdaptation(man.adaptation);

      // Clear stale stored credentials silently if server reported unauthenticated
      if (!nextAuth.authenticated && (getStoredAdminToken() || getStoredAdminKey())) {
        clearStoredAdminAuth();
      }

      // Load customer PII & financial ledger only when authenticated as admin
      if (nextAuth.authenticated) {
        const [ords, clms, cs, ldg] = await Promise.all([
          apiRequest<{ orders: OrderRecord[] }>('/api/admin/orders', { admin: true }),
          apiRequest<{ claims: ClaimRecord[] }>('/api/admin/claims', { admin: true }),
          apiRequest<{ tickets: CsTicketRecord[] }>('/api/admin/cs', { admin: true }),
          apiRequest<{ entries: LedgerEntryRecord[] }>('/api/admin/ledger', { admin: true }),
        ]);
        setOrders(ords.orders);
        setClaims(clms.claims);
        setTickets(cs.tickets);
        setLedger(ldg.entries);
      } else {
        setOrders([]);
        setClaims([]);
        setTickets([]);
        setLedger([]);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '관제 데이터를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void ensureAdminKey().finally(() => {
      void loadAll();
    });
  }, [loadAll]);

  useEffect(() => {
    if (!authStatus.authenticated) return;
    const token = getStoredAdminToken();
    const key = getStoredAdminKey();
    const qs = token
      ? `adminToken=${encodeURIComponent(token)}`
      : key
        ? `adminKey=${encodeURIComponent(key)}`
        : '';
    if (!qs) return;

    const es = new EventSource(buildApiUrl(`/api/admin/events/stream?${qs}`));
    es.onmessage = (msg) => {
      try {
        const evt = JSON.parse(msg.data) as AutopilotEventRecord;
        setDashboard((prev) =>
          prev
            ? {
                ...prev,
                recentEvents: [evt, ...prev.recentEvents].slice(0, 40),
              }
            : prev,
        );
      } catch {
        // Ignore non-JSON keepalive
      }
    };
    return () => {
      es.close();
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
    setBusyAction('tick');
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
        `자율 사이클 완료: 재가격 ${res.sync.repricedCount} / 품절차단 ${res.sync.outOfStockCount} / 송장 ${res.fulfillment.shippedCount} / 구매확정 ${res.fulfillment.confirmedCount}`,
      );
      await loadAll();
    } catch (err) {
      handleProtectedError(err, '오토파일럿 실행 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncChannels = async () => {
    if (!requireEditAuth('멀티채널 등록 페이로드 동기화는 어드민 계정 로그인 후 실행할 수 있습니다.')) return;
    setBusyAction('channels');
    try {
      const res = await apiRequest<{ syncedCount: number; blockedCount: number }>(
        '/api/admin/channels/sync',
        { method: 'POST', admin: true, body: {} },
      );
      notify(`멀티채널 동기화 완료: 성공 ${res.syncedCount}건 / 매뉴얼·마진 차단 ${res.blockedCount}건`);
      await loadAll();
    } catch (err) {
      handleProtectedError(err, '채널 동기화 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTopupEmoney = async () => {
    if (!requireEditAuth('예치금 충전은 어드민 계정 로그인 후 실행할 수 있습니다.')) return;
    setBusyAction('emoney');
    try {
      await apiRequest('/api/admin/emoney/topup', {
        method: 'POST',
        admin: true,
        body: { amountKrw: 500000, memo: '관제센터 즉시 운영 예치금 충전' },
      });
      notify('도매꾹 e-money 500,000원 충전 및 대기 주문 자동발주 완료');
      await loadAll();
    } catch (err) {
      handleProtectedError(err, '예치금 충전 실패');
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
    notify('어드민 로그아웃 완료. 열람 모드로 전환되었습니다.');
    await loadAll();
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard; protectedTab?: boolean }> = [
    { id: 'OVERVIEW', label: '통합 관제 · 7채널 KPI', icon: LayoutDashboard },
    { id: 'SOURCING', label: '자동소싱 · 실시간재고 · 상품', icon: Layers },
    { id: 'MARGIN', label: '마진 시뮬레이터 · 방어정책', icon: Calculator },
    { id: 'OPERATIONS', label: '주문 · 발주 · 클레임 · 원장', icon: ClipboardList, protectedTab: true },
    { id: 'INTEGRATIONS', label: 'API 통합 설정', icon: KeyRound, protectedTab: true },
    { id: 'MANUALS', label: '내장매뉴얼 · 14예외 · 변경대응', icon: BookOpenCheck },
  ];

  const renderProtectedTabGate = (title: string, description: string) => (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-[#0F4C3A]">
        <Lock className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-base font-extrabold text-slate-900">{title}</h2>
      <p className="mt-2 text-xs leading-relaxed text-slate-600">{description}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP', description)}
          className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0F4C3A] px-5 text-xs font-extrabold text-white hover:bg-[#0B3B2D]"
        >
          {authStatus.accountExists ? <LogIn className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
          {authStatus.accountExists ? '어드민 계정 로그인' : '최초 어드민 계정 생성'}
        </button>
      </div>
    </div>
  );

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
              고객 스토어 보기
            </Link>
            <div>
              <div className="text-sm font-extrabold text-slate-900">
                마진옵스 관제센터 <span className="text-[#0F4C3A]">MarginOps OS</span>
              </div>
              <div className="text-[11px] text-slate-500">
                5대 도매소싱처 · 7대 판매채널 확장 지원 · 실시간 재고 · 마진 최우선 자율 운영
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {authStatus.authenticated ? (
              <>
                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C3A]" />
                  어드민 · {authStatus.username}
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
            ) : (
              <>
                <span className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] font-bold text-slate-600">
                  열람 모드 (수정 시 로그인)
                </span>
                <button
                  type="button"
                  onClick={() => openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP')}
                  className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F4C3A] px-3.5 text-xs font-extrabold text-white hover:bg-[#0B3B2D]"
                >
                  {authStatus.accountExists ? (
                    <LogIn className="h-3.5 w-3.5" />
                  ) : (
                    <UserPlus className="h-3.5 w-3.5" />
                  )}
                  {authStatus.accountExists ? '어드민 로그인' : '어드민 계정 생성'}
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

        <nav className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto border-t border-slate-100 px-4 py-2 sm:px-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`btn-press inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
                {item.protectedTab && !authStatus.authenticated && (
                  <Lock className={`h-3 w-3 ${active ? 'text-amber-300' : 'text-slate-400'}`} />
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {loading && !dashboard ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm font-semibold text-slate-500">
            자율 위탁 운영 데이터를 불러오는 중입니다...
          </div>
        ) : (
          <>
            {activeTab === 'OVERVIEW' && dashboard && (
              <OverviewTab
                data={dashboard}
                busyAction={busyAction}
                lastAssetSync={lastAssetSync}
                onRunTick={handleRunTick}
                onSyncChannels={handleSyncChannels}
                onTopupEmoney={handleTopupEmoney}
                onSyncEmoney={handleSyncEmoney}
                onOpenIntegrations={() => setActiveTab('INTEGRATIONS')}
              />
            )}

            {activeTab === 'SOURCING' && dashboard && (
              <SourcingAndProductsTab
                products={products}
                audits={audits}
                suppliers={dashboard.suppliers}
                winningPresets={winningPresets}
                isAuthenticated={authStatus.authenticated}
                onRequireAuth={(reason) => openAuthModal(authStatus.accountExists ? 'LOGIN' : 'SETUP', reason)}
                onOpenIntegrations={() => setActiveTab('INTEGRATIONS')}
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

            {activeTab === 'OPERATIONS' &&
              (authStatus.authenticated ? (
                <OperationsAndLedgerTab
                  products={products}
                  orders={orders}
                  claims={claims}
                  tickets={tickets}
                  ledger={ledger}
                  onRefresh={() => void loadAll()}
                  onNotify={notify}
                />
              ) : (
                renderProtectedTabGate(
                  '고객 주문·클레임·정산 원장 보호 영역',
                  '주문자 성명·연락처·배송지 및 부가세 원장은 개인정보 보호를 위해 어드민 계정 로그인 후 열람·처리할 수 있습니다.',
                )
              ))}

            {activeTab === 'INTEGRATIONS' &&
              dashboard &&
              (authStatus.authenticated ? (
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
              ) : (
                renderProtectedTabGate(
                  '5대 도매처 · 7대 마켓 API 통합 설정 보호 영역',
                  '도매꾹·오너클랜·온채널·도매토피아·젠트레이드 및 쿠팡·스마트스토어·11번가·G마켓·톡스토어·롯데온 API 키는 어드민 계정 로그인 후 조회·등록할 수 있습니다.',
                )
              ))}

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
