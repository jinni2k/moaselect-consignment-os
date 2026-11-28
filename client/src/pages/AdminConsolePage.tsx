import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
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
  RefreshCw,
} from 'lucide-react';
import {
  apiRequest,
  buildApiUrl,
  ensureAdminKey,
  getStoredAdminKey,
  setStoredAdminKey,
} from '../lib/apiClient';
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

export function AdminConsolePage() {
  const [activeTab, setActiveTab] = useState<AdminTab>('OVERVIEW');
  const [authReady, setAuthReady] = useState(false);
  const [authVerified, setAuthVerified] = useState(false);
  const [needsManualKey, setNeedsManualKey] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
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
      lastDriftStatus: 'HEALTHY' | 'FALLBACK_USED' | 'DRIFT_ALERT';
      lastDriftMessage: string;
    }>;
  }>({ supplierMappings: [] });

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      // Authenticate via primary dashboard first before fanning out 7 secondary requests
      const dash = await apiRequest<DashboardPayload & { policy: MarginPolicy }>(
        '/api/admin/dashboard',
        { admin: true },
      );
      const [prds, aud, ords, clms, cs, ldg, man] = await Promise.all([
        apiRequest<{ products: StoreProduct[] }>('/api/admin/products', { admin: true }),
        apiRequest<{ audits: typeof audits; winningPresets?: WinningNichePreset[] }>(
          '/api/admin/sourcing/audits',
          { admin: true },
        ),
        apiRequest<{ orders: OrderRecord[] }>('/api/admin/orders', { admin: true }),
        apiRequest<{ claims: ClaimRecord[] }>('/api/admin/claims', { admin: true }),
        apiRequest<{ tickets: CsTicketRecord[] }>('/api/admin/cs', { admin: true }),
        apiRequest<{ entries: LedgerEntryRecord[] }>('/api/admin/ledger', { admin: true }),
        apiRequest<{
          rules: LiveRule[];
          exceptions: ConsignmentExceptionScenario[];
          adaptation: typeof adaptation;
        }>('/api/admin/manuals', { admin: true }),
      ]);

      setDashboard(dash);
      setPolicy(dash.policy);
      setProducts(prds.products);
      setAudits(aud.audits);
      if (aud.winningPresets) {
        setWinningPresets(aud.winningPresets);
      }
      setOrders(ords.orders);
      setClaims(clms.claims);
      setTickets(cs.tickets);
      setLedger(ldg.entries);
      setRules(man.rules);
      setExceptions(man.exceptions);
      setAdaptation(man.adaptation);
      setAuthError(null);
      setAuthVerified(true);
      setNeedsManualKey(false);
    } catch (err) {
      if (err instanceof Error && err.message.includes('인증')) {
        setStoredAdminKey('');
        setAuthReady(false);
        setAuthVerified(false);
        setAuthError('운영자 인증 키가 유효하지 않습니다. 전용 ADMIN_API_KEY를 입력해 주세요.');
        setNeedsManualKey(true);
      } else {
        notify(err instanceof Error ? err.message : '관제 데이터를 불러오지 못했습니다.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void ensureAdminKey().then((k) => {
      if (!k) {
        setNeedsManualKey(true);
        setLoading(false);
      } else {
        setAuthReady(true);
      }
    });
  }, []);

  useEffect(() => {
    if (!authReady) return;
    void loadAll();
  }, [authReady, loadAll]);

  useEffect(() => {
    if (!authVerified) return;
    const key = getStoredAdminKey();
    if (!key) return;

    const es = new EventSource(
      buildApiUrl(`/api/admin/events/stream?adminKey=${encodeURIComponent(key)}`),
    );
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
  }, [authVerified]);

  const handleRunTick = async (forceConfirm: boolean) => {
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
      notify(err instanceof Error ? err.message : '오토파일럿 실행 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncChannels = async () => {
    setBusyAction('channels');
    try {
      const res = await apiRequest<{ syncedCount: number; blockedCount: number }>(
        '/api/admin/channels/sync',
        { method: 'POST', admin: true, body: {} },
      );
      notify(`멀티채널 동기화 완료: 성공 ${res.syncedCount}건 / 매뉴얼·마진 차단 ${res.blockedCount}건`);
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : '채널 동기화 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTopupEmoney = async () => {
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
      notify(err instanceof Error ? err.message : '예치금 충전 실패');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncEmoney = async () => {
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
      notify(err instanceof Error ? err.message : '도매꾹 실잔액 조회 실패');
    } finally {
      setBusyAction(null);
    }
  };

  if (needsManualKey) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = keyInput.trim();
            if (!trimmed) return;
            setAuthError(null);
            setStoredAdminKey(trimmed);
            setNeedsManualKey(false);
            setAuthReady(true);
          }}
          className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-lg"
        >
          <div className="flex items-center gap-2 text-slate-900">
            <Lock className="h-5 w-5 text-[#0F4C3A]" />
            <h1 className="text-base font-extrabold">마진옵스 운영자 관제센터 인증</h1>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            프로덕션 보안이 활성화되었습니다. 발급된 전용 <code>ADMIN_API_KEY</code>를 입력하세요.
          </p>
          {authError && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {authError}
            </div>
          )}
          <input
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            required
            placeholder="운영자 전용 인증 키 입력"
            className="mt-4 h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm"
          />
          <button
            type="submit"
            className="mt-3 h-11 w-full rounded-xl bg-[#0F4C3A] text-sm font-bold text-white hover:bg-[#0B3B2D]"
          >
            관제센터 입장
          </button>
        </form>
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'OVERVIEW', label: '통합 관제 · 7채널 KPI', icon: LayoutDashboard },
    { id: 'SOURCING', label: '자동소싱 · 실시간재고 · 상품', icon: Layers },
    { id: 'MARGIN', label: '마진 시뮬레이터 · 방어정책', icon: Calculator },
    { id: 'OPERATIONS', label: '주문 · 발주 · 클레임 · 원장', icon: ClipboardList },
    { id: 'INTEGRATIONS', label: 'API 통합 설정', icon: KeyRound },
    { id: 'MANUALS', label: '내장매뉴얼 · 14예외 · 변경대응', icon: BookOpenCheck },
  ];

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
                5대 도매소싱처 · 7대 판매채널 · 실시간 재고 · 마진 최우선 완전 자율 운영
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll()}
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              새로고침
            </button>
            <button
              type="button"
              onClick={() => {
                setStoredAdminKey('');
                setKeyInput('');
                setAuthReady(false);
                setAuthVerified(false);
                setNeedsManualKey(true);
              }}
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Lock className="h-3.5 w-3.5" />
              잠금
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
              />
            )}

            {activeTab === 'SOURCING' && dashboard && (
              <SourcingAndProductsTab
                products={products}
                audits={audits}
                suppliers={dashboard.suppliers}
                winningPresets={winningPresets}
                onRefresh={() => void loadAll()}
                onNotify={notify}
              />
            )}

            {activeTab === 'MARGIN' && policy && (
              <MarginLabTab
                policy={policy}
                onPolicySaved={() => void loadAll()}
                onNotify={notify}
              />
            )}

            {activeTab === 'OPERATIONS' && (
              <OperationsAndLedgerTab
                orders={orders}
                claims={claims}
                tickets={tickets}
                ledger={ledger}
                onRefresh={() => void loadAll()}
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
                onRefresh={() => void loadAll()}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
