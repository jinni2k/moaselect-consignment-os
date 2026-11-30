import { useEffect, useState } from 'react';
import {
  DOMEGGOOK_EMONEY_CHARGE_URL,
  DOMEGGOOK_EMONEY_LIST_URL,
  type ConsignmentExceptionScenario,
  type PlatformIntegrationConfig,
  type SellerManualRule,
  type SinglePlatformHealthResult,
  type SupplierSource,
} from '@shared/index';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Cpu,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Wallet,
  Wrench,
} from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/apiClient';
import { formatDateTime, formatPercent } from '../../lib/formatters';

interface ApiHealthEntry {
  ok: boolean;
  message: string;
}

interface ExtendedHealthBundle {
  suppliers: {
    OWNERCLAN: SinglePlatformHealthResult;
    ONCHANNEL: SinglePlatformHealthResult;
    DOMETOPIA: SinglePlatformHealthResult;
    ZENTRADE: SinglePlatformHealthResult;
  };
  channels: {
    ELEVEN_ST: SinglePlatformHealthResult;
    GMARKET_AUCTION: SinglePlatformHealthResult;
    KAKAO_TALKSTORE: SinglePlatformHealthResult;
    LOTTE_ON: SinglePlatformHealthResult;
  };
}

interface IntegrationsDiagnosticState {
  domeggook: ApiHealthEntry | null;
  coupang: ApiHealthEntry | null;
  naver: ApiHealthEntry | null;
  extended: ExtendedHealthBundle | null;
}

interface LiveRule extends SellerManualRule {
  liveStats: {
    checked: number;
    passed: number;
    failed: number;
    complianceRate: number;
  };
}

interface SupplierMappingProfile {
  source: SupplierSource;
  version: string;
  updatedAt: string;
  titlePaths: string[];
  supplyPricePaths: string[];
  stockPaths: string[];
  shippingFeePaths: string[];
  lastDriftStatus: 'HEALTHY' | 'FALLBACK_USED' | 'DRIFT_ALERT' | 'NOT_CONNECTED';
  lastDriftMessage: string;
}

interface Props {
  viewMode?: 'ALL' | 'INTEGRATIONS' | 'MANUALS';
  rules: LiveRule[];
  exceptions: ConsignmentExceptionScenario[];
  adaptation: { supplierMappings: SupplierMappingProfile[] };
  config: PlatformIntegrationConfig;
  isAuthenticated: boolean;
  onRequireAuth: (reason: string) => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

const DOMAIN_LABELS: Record<string, string> = {
  ALL: '전체 매뉴얼',
  COUPANG_WING: '쿠팡 윙',
  NAVER_SMARTSTORE: '스마트스토어',
  ELEVEN_ST: '11번가',
  GMARKET_AUCTION: 'G마켓·옥션',
  KAKAO_TALKSTORE: '톡스토어',
  LOTTE_ON: '롯데온',
  DOMEGGOOK: '도매꾹·재고',
  KR_COMMERCE_LAW: '전자상거래법·지재권',
};

export function ManualsAndAdaptationTab({
  viewMode = 'ALL',
  rules,
  exceptions,
  adaptation,
  config,
  isAuthenticated,
  onRequireAuth,
  onRefresh,
  onNotify,
}: Props) {
  const [domainFilter, setDomainFilter] = useState('ALL');
  const [killKeyword, setKillKeyword] = useState('');
  const [savingApi, setSavingApi] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<IntegrationsDiagnosticState>({
    domeggook: null,
    coupang: null,
    naver: null,
    extended: null,
  });
  const [apiForm, setApiForm] = useState({
    mode: config.mode,
    market: config.market,
    apiKey: '',
    userId: config.userId,
    userPw: '',
    // Additional 4 Wholesale Suppliers
    ownerclanEnabled: Boolean(config.ownerclanEnabled),
    ownerclanUserId: config.ownerclanUserId ?? '',
    ownerclanApiToken: '',
    onchannelEnabled: Boolean(config.onchannelEnabled),
    onchannelUserId: config.onchannelUserId ?? '',
    onchannelApiKey: '',
    dometopiaEnabled: Boolean(config.dometopiaEnabled),
    dometopiaUserId: config.dometopiaUserId ?? '',
    dometopiaApiKey: '',
    zentradeEnabled: Boolean(config.zentradeEnabled),
    zentradeUserId: config.zentradeUserId ?? '',
    zentradeApiKey: '',
    // Primary 2 External Sales Channels
    coupangWingEnabled: config.coupangWingEnabled,
    coupangVendorId: config.coupangVendorId,
    coupangAccessKey: '',
    coupangSecretKey: '',
    coupangOutboundCode: config.coupangOutboundCode,
    coupangReturnCenterCode: config.coupangReturnCenterCode,
    naverSmartStoreEnabled: config.naverSmartStoreEnabled,
    naverClientId: '',
    naverClientSecret: '',
    // Additional 4 External Sales Channels
    elevenStEnabled: Boolean(config.elevenStEnabled),
    elevenStApiKey: '',
    gmarketAuctionEnabled: Boolean(config.gmarketAuctionEnabled),
    esmMasterId: config.esmMasterId ?? '',
    esmApiKey: '',
    esmSecretKey: '',
    kakaoTalkStoreEnabled: Boolean(config.kakaoTalkStoreEnabled),
    kakaoSellerId: config.kakaoSellerId ?? '',
    kakaoApiKey: '',
    lotteOnEnabled: Boolean(config.lotteOnEnabled),
    lotteOnSellerId: config.lotteOnSellerId ?? '',
    lotteOnApiKey: '',
    // Autopilot
    autopilotEnabled: config.autopilotEnabled,
    autopilotIntervalSec: config.autopilotIntervalSec,
  });

  useEffect(() => {
    setApiForm((prev) => ({
      ...prev,
      mode: config.mode,
      market: config.market,
      userId: config.userId,
      ownerclanEnabled: Boolean(config.ownerclanEnabled),
      ownerclanUserId: config.ownerclanUserId ?? '',
      onchannelEnabled: Boolean(config.onchannelEnabled),
      onchannelUserId: config.onchannelUserId ?? '',
      dometopiaEnabled: Boolean(config.dometopiaEnabled),
      dometopiaUserId: config.dometopiaUserId ?? '',
      zentradeEnabled: Boolean(config.zentradeEnabled),
      zentradeUserId: config.zentradeUserId ?? '',
      coupangWingEnabled: config.coupangWingEnabled,
      coupangVendorId: config.coupangVendorId,
      coupangOutboundCode: config.coupangOutboundCode,
      coupangReturnCenterCode: config.coupangReturnCenterCode,
      naverSmartStoreEnabled: config.naverSmartStoreEnabled,
      elevenStEnabled: Boolean(config.elevenStEnabled),
      gmarketAuctionEnabled: Boolean(config.gmarketAuctionEnabled),
      esmMasterId: config.esmMasterId ?? '',
      kakaoTalkStoreEnabled: Boolean(config.kakaoTalkStoreEnabled),
      kakaoSellerId: config.kakaoSellerId ?? '',
      lotteOnEnabled: Boolean(config.lotteOnEnabled),
      lotteOnSellerId: config.lotteOnSellerId ?? '',
      autopilotEnabled: config.autopilotEnabled,
      autopilotIntervalSec: config.autopilotIntervalSec,
    }));
  }, [config]);

  const runLiveDiagnostics = async (silent = false) => {
    setTestingApi(true);
    try {
      const res = await apiRequest<{
        health?: ApiHealthEntry;
        coupangHealth?: ApiHealthEntry;
        naverHealth?: ApiHealthEntry;
        extendedHealth?: ExtendedHealthBundle;
      }>('/api/admin/integrations/test', {
        method: 'POST',
        admin: true,
        body: {},
      });
      setDiagnostics({
        domeggook: res.health ?? null,
        coupang: res.coupangHealth ?? null,
        naver: res.naverHealth ?? null,
        extended: res.extendedHealth ?? null,
      });
      setLastCheckedAt(new Date().toISOString());
      if (!silent) {
        const allResults = [
          res.health?.ok,
          res.coupangHealth?.ok,
          res.naverHealth?.ok,
          res.extendedHealth?.suppliers.OWNERCLAN.ok,
          res.extendedHealth?.suppliers.ONCHANNEL.ok,
          res.extendedHealth?.suppliers.DOMETOPIA.ok,
          res.extendedHealth?.suppliers.ZENTRADE.ok,
          res.extendedHealth?.channels.ELEVEN_ST.ok,
          res.extendedHealth?.channels.GMARKET_AUCTION.ok,
          res.extendedHealth?.channels.KAKAO_TALKSTORE.ok,
          res.extendedHealth?.channels.LOTTE_ON.ok,
        ];
        const okCount = allResults.filter(Boolean).length;
        onNotify(`전체 11개 외부 API 실시간 연결 점검 완료 (${okCount}/11 실연동 확인)`);
        onRefresh();
      }
    } catch {
      try {
        const res = await apiRequest<{
          health?: ApiHealthEntry;
          coupangHealth?: ApiHealthEntry;
          naverHealth?: ApiHealthEntry;
          extendedHealth?: ExtendedHealthBundle;
        }>('/api/admin/integrations', { admin: true });
        setDiagnostics({
          domeggook: res.health ?? null,
          coupang: res.coupangHealth ?? null,
          naver: res.naverHealth ?? null,
          extended: res.extendedHealth ?? null,
        });
      } catch {
        // Ignore silent probe error
      }
    } finally {
      setTestingApi(false);
    }
  };

  useEffect(() => {
    if (viewMode === 'MANUALS' || !isAuthenticated) return;
    void runLiveDiagnostics(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, isAuthenticated]);

  const filteredRules =
    domainFilter === 'ALL' ? rules : rules.filter((r) => r.domain === domainFilter);

  const runIpKillSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!killKeyword.trim()) return;
    if (!isAuthenticated) {
      onRequireAuth('EX-13 지재권 긴급 킬스위치는 어드민 계정 로그인 후 실행할 수 있습니다.');
      return;
    }
    try {
      const res = await apiRequest<{ retiredCount: number }>(
        '/api/admin/exceptions/ip-killswitch',
        {
          method: 'POST',
          admin: true,
          body: { keyword: killKeyword.trim() },
        },
      );
      onNotify(`[EX-13 킬스위치] "${killKeyword}" 관련 ${res.retiredCount}개 상품 7채널 즉시 내림 완료`);
      setKillKeyword('');
      onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : '킬스위치 실행 실패');
      }
    }
  };

  const runDriftTest = async (source: SupplierSource) => {
    if (!isAuthenticated) {
      onRequireAuth('외부 사이트 구조 변경 복구 테스트는 어드민 계정 로그인 후 실행할 수 있습니다.');
      return;
    }
    try {
      const res = await apiRequest<{
        result: { recovered: boolean; usedFallback: boolean };
      }>(`/api/admin/adaptation/drift-test/${source}`, {
        method: 'POST',
        admin: true,
        body: {
          samplePayload: {
            title: '외부 사이트 구조 변경 테스트 상품',
            price: { supply: 10900 },
            stockQty: 74,
            shippingFee: 2500,
          },
        },
      });
      onNotify(
        `[${source}] 스키마 드리프트 테스트: ${res.result.recovered ? '폴백 경로 무중단 복구 성공' : '복구 실패'}`,
      );
      onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth(err.message);
      } else {
        onNotify(err instanceof Error ? err.message : '드리프트 테스트 오류');
      }
    }
  };

  const saveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingApi(true);
    try {
      const payload: Record<string, unknown> = {
        mode: apiForm.mode,
        market: apiForm.market,
        userId: apiForm.userId.trim(),
        ownerclanEnabled: apiForm.ownerclanEnabled,
        ownerclanUserId: apiForm.ownerclanUserId.trim(),
        onchannelEnabled: apiForm.onchannelEnabled,
        onchannelUserId: apiForm.onchannelUserId.trim(),
        dometopiaEnabled: apiForm.dometopiaEnabled,
        dometopiaUserId: apiForm.dometopiaUserId.trim(),
        zentradeEnabled: apiForm.zentradeEnabled,
        zentradeUserId: apiForm.zentradeUserId.trim(),
        coupangWingEnabled: apiForm.coupangWingEnabled,
        coupangVendorId: apiForm.coupangVendorId.trim(),
        coupangOutboundCode: apiForm.coupangOutboundCode.trim(),
        coupangReturnCenterCode: apiForm.coupangReturnCenterCode.trim(),
        naverSmartStoreEnabled: apiForm.naverSmartStoreEnabled,
        elevenStEnabled: apiForm.elevenStEnabled,
        gmarketAuctionEnabled: apiForm.gmarketAuctionEnabled,
        esmMasterId: apiForm.esmMasterId.trim(),
        kakaoTalkStoreEnabled: apiForm.kakaoTalkStoreEnabled,
        kakaoSellerId: apiForm.kakaoSellerId.trim(),
        lotteOnEnabled: apiForm.lotteOnEnabled,
        lotteOnSellerId: apiForm.lotteOnSellerId.trim(),
        autopilotEnabled: apiForm.autopilotEnabled,
        autopilotIntervalSec: Math.max(10, Number(apiForm.autopilotIntervalSec) || 30),
      };
      if (apiForm.apiKey.trim()) payload.apiKey = apiForm.apiKey.trim();
      if (apiForm.userPw.trim()) payload.userPw = apiForm.userPw.trim();
      if (apiForm.ownerclanApiToken.trim()) payload.ownerclanApiToken = apiForm.ownerclanApiToken.trim();
      if (apiForm.onchannelApiKey.trim()) payload.onchannelApiKey = apiForm.onchannelApiKey.trim();
      if (apiForm.dometopiaApiKey.trim()) payload.dometopiaApiKey = apiForm.dometopiaApiKey.trim();
      if (apiForm.zentradeApiKey.trim()) payload.zentradeApiKey = apiForm.zentradeApiKey.trim();
      if (apiForm.coupangAccessKey.trim()) payload.coupangAccessKey = apiForm.coupangAccessKey.trim();
      if (apiForm.coupangSecretKey.trim()) payload.coupangSecretKey = apiForm.coupangSecretKey.trim();
      if (apiForm.naverClientId.trim()) payload.naverClientId = apiForm.naverClientId.trim();
      if (apiForm.naverClientSecret.trim()) payload.naverClientSecret = apiForm.naverClientSecret.trim();
      if (apiForm.elevenStApiKey.trim()) payload.elevenStApiKey = apiForm.elevenStApiKey.trim();
      if (apiForm.esmApiKey.trim()) payload.esmApiKey = apiForm.esmApiKey.trim();
      if (apiForm.esmSecretKey.trim()) payload.esmSecretKey = apiForm.esmSecretKey.trim();
      if (apiForm.kakaoApiKey.trim()) payload.kakaoApiKey = apiForm.kakaoApiKey.trim();
      if (apiForm.lotteOnApiKey.trim()) payload.lotteOnApiKey = apiForm.lotteOnApiKey.trim();

      const res = await apiRequest<{
        health?: ApiHealthEntry;
        coupangHealth?: ApiHealthEntry;
        naverHealth?: ApiHealthEntry;
        extendedHealth?: ExtendedHealthBundle;
      }>('/api/admin/integrations', {
        method: 'PUT',
        admin: true,
        body: payload,
      });
      setDiagnostics({
        domeggook: res.health ?? null,
        coupang: res.coupangHealth ?? null,
        naver: res.naverHealth ?? null,
        extended: res.extendedHealth ?? null,
      });
      setLastCheckedAt(new Date().toISOString());
      setApiForm((prev) => ({
        ...prev,
        apiKey: '',
        userPw: '',
        ownerclanApiToken: '',
        onchannelApiKey: '',
        dometopiaApiKey: '',
        zentradeApiKey: '',
        coupangAccessKey: '',
        coupangSecretKey: '',
        naverClientId: '',
        naverClientSecret: '',
        elevenStApiKey: '',
        esmApiKey: '',
        esmSecretKey: '',
        kakaoApiKey: '',
        lotteOnApiKey: '',
      }));
      onNotify(`전체 5대 도매처 · 7대 마켓 연동 설정 저장 및 진단 완료`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '연동 저장 실패');
    } finally {
      setSavingApi(false);
    }
  };

  const showManuals = viewMode === 'ALL' || viewMode === 'MANUALS';
  const showIntegrations = viewMode === 'ALL' || viewMode === 'INTEGRATIONS';

  return (
    <div className="space-y-6">
      {showManuals && (
        <>
          {/* Embedded Executable Seller Manuals */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="h-4 w-4 text-[#0F4C3A]" />
            <h3 className="text-sm font-extrabold text-slate-900">
              프로그램 내장 실행형 판매자 매뉴얼 센터 ({rules.length}대 핵심 규칙 · 실시간 자동 집행)
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(DOMAIN_LABELS).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDomainFilter(k)}
                className={`h-8 rounded-full border px-3 text-[11px] font-bold ${
                  domainFilter === k
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {filteredRules.map((rule) => (
            <div
              key={rule.ruleId}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {rule.ruleId}
                  </span>
                  <span className="text-[11px] font-bold text-[#0F4C3A]">
                    {DOMAIN_LABELS[rule.domain] ?? rule.domain}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800 tabular-nums">
                  <CheckCircle2 className="h-3 w-3" />
                  준수율 {formatPercent(rule.liveStats.complianceRate, 0)}
                </span>
              </div>
              <h4 className="mt-2 font-extrabold text-slate-900">{rule.title}</h4>
              <p className="mt-1 text-slate-600">{rule.exactSpecification}</p>
              <div className="mt-2.5 rounded-lg border border-emerald-200 bg-white p-2.5 text-[11px]">
                <strong className="text-[#0F4C3A]">코드 자동 집행:</strong> {rule.automationEnforcement}
              </div>
              <div className="mt-1.5 text-[11px] text-rose-700">
                <strong>위반 리스크:</strong> {rule.penaltyOnViolation}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 14 Real-World Consignment Exception Playbook + EX-13 Kill Switch */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-700" />
            <h3 className="text-sm font-extrabold text-slate-900">
              실전 위탁판매 14대 예외 사고 자동 대응 플레이북 (EX-01 ~ EX-14)
            </h3>
          </div>

          <form onSubmit={runIpKillSwitch} className="flex items-center gap-2">
            <input
              value={killKeyword}
              onChange={(e) => setKillKeyword(e.target.value)}
              placeholder="EX-13 지재권 긴급 내림 키워드"
              className="h-9 rounded-lg border border-rose-300 px-3 text-xs focus:outline-none"
            />
            <button
              type="submit"
              className="btn-press inline-flex h-9 items-center gap-1 rounded-lg bg-rose-700 px-3 text-xs font-extrabold text-white hover:bg-rose-800"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              7채널 0초 킬스위치
            </button>
          </form>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {exceptions.map((ex) => (
            <div key={ex.code} className="rounded-xl border border-slate-200 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="rounded bg-rose-50 px-2 py-0.5 text-[10px] font-extrabold text-rose-800">
                  {ex.code} · {ex.stage}
                </span>
                <span className="text-[10px] font-bold text-slate-500">{ex.enforcedByModule}</span>
              </div>
              <h4 className="mt-1.5 font-extrabold text-slate-900">{ex.title}</h4>
              <p className="mt-1 text-[11px] text-slate-600">{ex.automatedResponse}</p>
              <div className="mt-2 grid gap-1 rounded-lg bg-slate-50 p-2.5 text-[11px]">
                <div>
                  <strong className="text-[#0F4C3A]">고객 부담 원칙:</strong> {ex.customerBurdenRule}
                </div>
                <div>
                  <strong className="text-slate-800">공급사 책임:</strong> {ex.supplierAccountabilityRule}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Schema Drift & Resilient Website Change Adaptation */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <Wrench className="h-4 w-4 text-[#0F4C3A]" />
          <h3 className="text-sm font-extrabold text-slate-900">
            외부 사이트·API 구조 변경 무중단 대응 센터 (Resilient Schema Drift Registry)
          </h3>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          도매꾹·오너클랜·온채널 등 외부 사이트 HTML/API 필드가 수시로 변경되어도 다중 폴백 경로와 CSS 셀렉터 핫패치로 핵심 뼈대 수정 없이 즉시 복구합니다.
        </p>

        <div className="mt-4 grid gap-3 lg:grid-cols-5">
          {adaptation.supplierMappings.map((m) => (
            <div key={m.source} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-900">{m.source}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                    m.lastDriftStatus === 'HEALTHY'
                      ? 'bg-emerald-100 text-emerald-800'
                      : m.lastDriftStatus === 'FALLBACK_USED'
                        ? 'bg-amber-100 text-amber-900'
                        : m.lastDriftStatus === 'NOT_CONNECTED'
                          ? 'bg-slate-200 text-slate-600'
                          : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {m.lastDriftStatus === 'NOT_CONNECTED' ? '미연동' : m.lastDriftStatus}
                </span>
              </div>
              <div className="mt-1 text-[10px] text-slate-500">버전 {m.version}</div>
              <div className="mt-2 space-y-1 text-[10px] leading-relaxed text-slate-600">
                <div className="break-all">가격경로: {m.supplyPricePaths.join(' → ')}</div>
                <div className="break-all">재고경로: {m.stockPaths.join(' → ')}</div>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-700">{m.lastDriftMessage}</p>
              <button
                type="button"
                onClick={() => runDriftTest(m.source)}
                className="btn-press mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-800 hover:bg-slate-100"
              >
                <Cpu className="h-3 w-3" />
                변경복구 테스트
              </button>
            </div>
          ))}
        </div>
      </section>
        </>
      )}

      {showIntegrations && (
        <>
      {/* Live API Credentials & Self-Service Web Settings Center */}
      <form
        onSubmit={saveIntegrations}
        className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#0F4C3A]" />
              <h3 className="text-sm font-extrabold text-slate-900">
                5대 도매소싱처 · 외부 6대 마켓 통합 API 등록 및 실시간 점검 센터
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              모든 도매처와 외부 판매 마켓의 API 키·계정·출고지 코드를 웹에서 직접 등록하고 실시간 연결 상태를 검증합니다.
              {lastCheckedAt && (
                <span className="ml-2 font-semibold text-[#0F4C3A] tabular-nums">
                  최근 점검 {formatDateTime(lastCheckedAt)}
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testingApi}
              onClick={() => void runLiveDiagnostics(false)}
              className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${testingApi ? 'animate-spin' : ''}`} />
              {testingApi ? '전체 연결 점검 중...' : '전체 11개 연결 점검'}
            </button>
            <button
              type="submit"
              disabled={savingApi}
              className="btn-press h-10 rounded-xl bg-[#0F4C3A] px-4 text-xs font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
            >
              {savingApi ? '저장·검증 중...' : '전체 연동 설정 저장 및 헬스체크'}
            </button>
          </div>
        </div>

        {/* Live 11-Platform Symmetrical Status Overview (5 Suppliers + 6 External Marketplaces) */}
        {(() => {
          const supplierCards = [
            {
              title: '도매꾹·도매매',
              configured: config.apiKeyConfigured,
              ok: diagnostics.domeggook ? diagnostics.domeggook.ok : config.apiKeyConfigured,
              partial: config.apiKeyConfigured && !config.domeggookPrivateApiApproved,
              message:
                diagnostics.domeggook?.message ||
                (config.apiKeyConfigured
                  ? config.domeggookPrivateApiApproved
                    ? 'Open + Private API 실연동 완료'
                    : 'Open API 실연동 완료 (Private 발주·이머니 승인대기)'
                  : 'Open API 키 미등록'),
            },
            {
              title: '오너클랜',
              configured: Boolean(config.ownerclanTokenConfigured && config.ownerclanEnabled),
              ok: Boolean(diagnostics.extended?.suppliers.OWNERCLAN.ok),
              partial: diagnostics.extended?.suppliers.OWNERCLAN.state === 'PARTIAL_APPROVAL_PENDING',
              message:
                diagnostics.extended?.suppliers.OWNERCLAN.message ||
                (config.ownerclanTokenConfigured ? 'GraphQL 토큰/계정 등록됨 (점검 필요)' : 'API 토큰·계정 미등록'),
            },
            {
              title: '온채널',
              configured: Boolean(config.onchannelApiKeyConfigured && config.onchannelEnabled),
              ok: Boolean(diagnostics.extended?.suppliers.ONCHANNEL.ok),
              partial: diagnostics.extended?.suppliers.ONCHANNEL.state === 'PARTIAL_APPROVAL_PENDING',
              message:
                diagnostics.extended?.suppliers.ONCHANNEL.message ||
                (config.onchannelApiKeyConfigured
                  ? 'Open API JWT 등록됨 (단일 IP 35.212.218.148 승인 확인)'
                  : 'Open API Bearer JWT 미등록'),
            },
            {
              title: '도매토피아',
              configured: Boolean(config.dometopiaApiKeyConfigured && config.dometopiaEnabled),
              ok: Boolean(diagnostics.extended?.suppliers.DOMETOPIA.ok),
              partial: false,
              message:
                diagnostics.extended?.suppliers.DOMETOPIA.message ||
                (config.dometopiaApiKeyConfigured ? 'API 키 등록됨 (파트너 IP 승인 확인)' : 'API 키 미등록'),
            },
            {
              title: '젠트레이드',
              configured: Boolean(config.zentradeApiKeyConfigured && config.zentradeEnabled),
              ok: Boolean(diagnostics.extended?.suppliers.ZENTRADE.ok),
              partial: false,
              message:
                diagnostics.extended?.suppliers.ZENTRADE.message ||
                (config.zentradeApiKeyConfigured ? 'API 키 등록됨 (파트너 IP 승인 확인)' : 'API 키 미등록'),
            },
          ];

          const channelCards = [
            {
              title: '쿠팡 윙 (WING)',
              configured: Boolean(config.coupangWingEnabled && config.coupangAccessKeyConfigured),
              ok: diagnostics.coupang
                ? diagnostics.coupang.ok
                : Boolean(config.coupangWingEnabled && config.coupangAccessKeyConfigured),
              partial: false,
              message:
                diagnostics.coupang?.message ||
                (config.coupangAccessKeyConfigured
                  ? `Vendor ${config.coupangVendorId || '-'} 키 등록됨`
                  : 'Access/Secret Key 미등록'),
            },
            {
              title: '네이버 스마트스토어',
              configured: Boolean(config.naverSmartStoreEnabled && config.naverClientIdConfigured),
              ok: diagnostics.naver
                ? diagnostics.naver.ok
                : Boolean(config.naverSmartStoreEnabled && config.naverClientIdConfigured),
              partial: false,
              message:
                diagnostics.naver?.message ||
                (config.naverClientIdConfigured ? 'Client ID/Secret 등록됨' : '커머스 API 키 미등록'),
            },
            {
              title: '11번가',
              configured: Boolean(config.elevenStEnabled && config.elevenStApiKeyConfigured),
              ok: Boolean(diagnostics.extended?.channels.ELEVEN_ST.ok),
              partial: false,
              message:
                diagnostics.extended?.channels.ELEVEN_ST.message ||
                (config.elevenStApiKeyConfigured ? 'Open API 키 등록됨 (점검 필요)' : 'Open API 키 미등록'),
            },
            {
              title: 'G마켓·옥션 (ESM+)',
              configured: Boolean(config.gmarketAuctionEnabled && config.esmApiKeyConfigured),
              ok: Boolean(diagnostics.extended?.channels.GMARKET_AUCTION.ok),
              partial: false,
              message:
                diagnostics.extended?.channels.GMARKET_AUCTION.message ||
                (config.esmApiKeyConfigured ? 'ESM+ 2.0 키 등록됨 (점검 필요)' : 'ESM+ API 키 미등록'),
            },
            {
              title: '카카오톡 쇼핑하기',
              configured: Boolean(config.kakaoTalkStoreEnabled && config.kakaoApiKeyConfigured),
              ok: Boolean(diagnostics.extended?.channels.KAKAO_TALKSTORE.ok),
              partial: false,
              message:
                diagnostics.extended?.channels.KAKAO_TALKSTORE.message ||
                (config.kakaoApiKeyConfigured ? '톡스토어 키 등록됨 (점검 필요)' : '톡스토어 API 키 미등록'),
            },
            {
              title: '롯데온 (LotteON)',
              configured: Boolean(config.lotteOnEnabled && config.lotteOnApiKeyConfigured),
              ok: Boolean(diagnostics.extended?.channels.LOTTE_ON.ok),
              partial: false,
              message:
                diagnostics.extended?.channels.LOTTE_ON.message ||
                (config.lotteOnApiKeyConfigured ? '롯데온 키 등록됨 (점검 필요)' : '롯데온 API 키 미등록'),
            },
          ];

          const renderCard = (card: (typeof supplierCards)[number]) => {
            const badge = card.ok
              ? card.partial
                ? { label: '조회연동 · 승인대기', cls: 'bg-amber-100 text-amber-900' }
                : { label: 'LIVE 정상', cls: 'bg-emerald-100 text-emerald-800' }
              : card.configured
                ? { label: '키등록 · 점검필요', cls: 'bg-sky-100 text-sky-900' }
                : { label: '미연동', cls: 'bg-slate-200 text-slate-600' };
            return (
              <div
                key={card.title}
                className={`rounded-xl border p-3 ${
                  card.ok
                    ? 'border-emerald-200/80 bg-emerald-50/30'
                    : card.configured
                      ? 'border-sky-200 bg-sky-50/30'
                      : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900">{card.title}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold whitespace-nowrap ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-slate-600">{card.message}</p>
              </div>
            );
          };

          return (
            <div className="space-y-4 text-xs">
              <div>
                <div className="mb-2 text-[11px] font-extrabold text-slate-600">
                  도매 소싱처 5곳 (실연동 {supplierCards.filter((c) => c.ok).length}/5)
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                  {supplierCards.map(renderCard)}
                </div>
              </div>
              <div>
                <div className="mb-2 text-[11px] font-extrabold text-slate-600">
                  외부 판매 마켓 6곳 (실연동 {channelCards.filter((c) => c.ok).length}/6)
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {channelCards.map(renderCard)}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Section 1: Global Runtime & Autopilot */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="text-xs font-extrabold text-slate-800">1. 공통 실행 모드 및 오토파일럿</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">실행 모드</label>
              <select
                value={apiForm.mode}
                onChange={(e) => setApiForm({ ...apiForm, mode: e.target.value as 'SANDBOX' | 'LIVE' })}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 py-0 text-xs leading-normal"
              >
                <option value="LIVE">LIVE (실제 도매·오픈마켓 API)</option>
                <option value="SANDBOX">SANDBOX (내장 실전 시뮬레이터)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">도매꾹 기본 소싱 마켓</label>
              <select
                value={apiForm.market}
                onChange={(e) => setApiForm({ ...apiForm, market: e.target.value as 'supply' | 'dome' })}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 py-0 text-xs leading-normal"
              >
                <option value="supply">도매매 (위탁 낱개배송 전용)</option>
                <option value="dome">도매꾹 (대량 도매)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                오토파일럿 실행 주기 (초)
              </label>
              <input
                type="number"
                min={10}
                max={3600}
                value={apiForm.autopilotIntervalSec}
                onChange={(e) => setApiForm({ ...apiForm, autopilotIntervalSec: Number(e.target.value) })}
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <label className="flex h-10 w-full cursor-pointer items-center justify-between rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-700">
                <span>24시간 자율 감시 활성화</span>
                <input
                  type="checkbox"
                  checked={apiForm.autopilotEnabled}
                  onChange={(e) => setApiForm({ ...apiForm, autopilotEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[#0F4C3A]"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Section 2: 5 Wholesale Suppliers */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-slate-900">
              2. 국내 5대 도매 공급처 API 등록 (도매꾹·오너클랜·온채널·도매토피아·젠트레이드)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={DOMEGGOOK_EMONEY_CHARGE_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-[11px] font-extrabold text-amber-900 hover:bg-amber-100"
              >
                <Wallet className="h-3 w-3 text-amber-700" />
                도매꾹 이머니 충전
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={DOMEGGOOK_EMONEY_LIST_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
              >
                이머니 내역
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {/* 2-1 Domeggook */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-800">2-1. 도매꾹 · 도매매 Open/Private API</span>
              <a
                href="https://openapi.domeggook.com/main/index"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
              >
                API 발급·승인센터 <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  Open/Private API Key ({config.apiKeyConfigured ? '등록됨' : '미등록'})
                </label>
                <input
                  type="password"
                  value={apiForm.apiKey}
                  onChange={(e) => setApiForm({ ...apiForm, apiKey: e.target.value })}
                  placeholder={config.apiKeyConfigured ? '변경 시에만 새 키 입력' : '발급받은 aid 키 입력'}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">도매꾹 회원 ID</label>
                <input
                  value={apiForm.userId}
                  onChange={(e) => setApiForm({ ...apiForm, userId: e.target.value })}
                  placeholder="Private API 자동발주용 ID"
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  도매꾹 비밀번호 ({config.hasPassword ? '등록됨' : '미등록'})
                </label>
                <input
                  type="password"
                  value={apiForm.userPw}
                  onChange={(e) => setApiForm({ ...apiForm, userPw: e.target.value })}
                  placeholder={config.hasPassword ? '변경 시에만 입력' : 'Private API 세션 로그인용'}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                />
              </div>
            </div>
          </div>

          {/* 2-2 ~ 2-5 Additional 4 Suppliers */}
          <div className="grid gap-3 lg:grid-cols-2">
            {/* Ownerclan */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">2-2. 오너클랜 (GraphQL v1 API)</span>
                <div className="flex items-center gap-3">
                  <a
                    href="https://ownerclan.com/V2/service/api-center-main.php"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
                  >
                    토큰 발급 <ExternalLink className="h-3 w-3" />
                  </a>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={apiForm.ownerclanEnabled}
                      onChange={(e) => setApiForm({ ...apiForm, ownerclanEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0F4C3A]"
                    />
                    <span>사용</span>
                  </label>
                </div>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">오너클랜 판매자 ID</label>
                  <input
                    value={apiForm.ownerclanUserId}
                    onChange={(e) => setApiForm({ ...apiForm, ownerclanUserId: e.target.value })}
                    placeholder="오너클랜 계정 ID"
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    GraphQL JWT 토큰 또는 판매사 비밀번호 ({config.ownerclanTokenConfigured ? '등록됨' : '미등록'})
                  </label>
                  <input
                    type="password"
                    value={apiForm.ownerclanApiToken}
                    onChange={(e) => setApiForm({ ...apiForm, ownerclanApiToken: e.target.value })}
                    placeholder={
                      config.ownerclanTokenConfigured
                        ? '변경 시에만 입력'
                        : 'JWT 토큰 또는 오너클랜 비밀번호(자동 토큰 발급)'
                    }
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Onchannel */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">2-3. 온채널 (Open API v0.1 REST)</span>
                <div className="flex items-center gap-3">
                  <a
                    href="https://onchannelnotice.oopy.io/3684b16e-2bf1-8011-88c9-e0a1c7d30797"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
                  >
                    Open API 가이드 <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href="https://api.onch3.co.kr/openapi"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 underline underline-offset-2"
                  >
                    Swagger 문서 <ExternalLink className="h-3 w-3" />
                  </a>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={apiForm.onchannelEnabled}
                      onChange={(e) => setApiForm({ ...apiForm, onchannelEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0F4C3A]"
                    />
                    <span>사용</span>
                  </label>
                </div>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">온채널 회원 ID</label>
                  <input
                    value={apiForm.onchannelUserId}
                    onChange={(e) => setApiForm({ ...apiForm, onchannelUserId: e.target.value })}
                    placeholder="온채널 사업자 ID"
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    온채널 Open API Bearer JWT ({config.onchannelApiKeyConfigured ? '등록됨' : '미등록'})
                  </label>
                  <input
                    type="password"
                    value={apiForm.onchannelApiKey}
                    onChange={(e) => setApiForm({ ...apiForm, onchannelApiKey: e.target.value })}
                    placeholder={config.onchannelApiKeyConfigured ? '변경 시에만 입력' : '승인 후 발급된 Bearer JWT 입력'}
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500">
                마이페이지 &gt; 온채널 API 관리에서 사용 승인(영업일 3일 이내) 후 Bearer JWT를 입력하세요. 고정 IP{' '}
                <code className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px] font-bold text-slate-800">35.212.218.148</code>{' '}
                단일 등록만 지원(CIDR 불가)하며, 쿠팡 다중 API 충돌 방지를 위해 온채널 내장 쿠팡 마켓 연동은 꺼 두세요.
              </p>
            </div>

            {/* Dometopia */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">2-4. 도매토피아 (도매 DB API)</span>
                <div className="flex items-center gap-3">
                  <a
                    href="https://www.dometopia.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
                  >
                    가입·발급 <ExternalLink className="h-3 w-3" />
                  </a>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={apiForm.dometopiaEnabled}
                      onChange={(e) => setApiForm({ ...apiForm, dometopiaEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0F4C3A]"
                    />
                    <span>사용</span>
                  </label>
                </div>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">도매토피아 회원 ID</label>
                  <input
                    value={apiForm.dometopiaUserId}
                    onChange={(e) => setApiForm({ ...apiForm, dometopiaUserId: e.target.value })}
                    placeholder="도매토피아 사업자 ID"
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    도매 DB API Key ({config.dometopiaApiKeyConfigured ? '등록됨' : '미등록'})
                  </label>
                  <input
                    type="password"
                    value={apiForm.dometopiaApiKey}
                    onChange={(e) => setApiForm({ ...apiForm, dometopiaApiKey: e.target.value })}
                    placeholder={config.dometopiaApiKeyConfigured ? '변경 시에만 입력' : '도매 DB API Key 입력'}
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Zentrade */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">2-5. 젠트레이드 (XML/JSON API)</span>
                <div className="flex items-center gap-3">
                  <a
                    href="https://www.zentrade.co.kr/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
                  >
                    가입·발급 <ExternalLink className="h-3 w-3" />
                  </a>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={apiForm.zentradeEnabled}
                      onChange={(e) => setApiForm({ ...apiForm, zentradeEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0F4C3A]"
                    />
                    <span>사용</span>
                  </label>
                </div>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">젠트레이드 회원 ID</label>
                  <input
                    value={apiForm.zentradeUserId}
                    onChange={(e) => setApiForm({ ...apiForm, zentradeUserId: e.target.value })}
                    placeholder="젠트레이드 사업자 ID"
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    젠트레이드 API Key ({config.zentradeApiKeyConfigured ? '등록됨' : '미등록'})
                  </label>
                  <input
                    type="password"
                    value={apiForm.zentradeApiKey}
                    onChange={(e) => setApiForm({ ...apiForm, zentradeApiKey: e.target.value })}
                    placeholder={config.zentradeApiKeyConfigured ? '변경 시에만 입력' : 'XML/JSON API Key 입력'}
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Section 3: Coupang Wing */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800">3. 쿠팡 윙 (WING Open API)</span>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={apiForm.coupangWingEnabled}
                onChange={(e) => setApiForm({ ...apiForm, coupangWingEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#0F4C3A]"
              />
              <span>쿠팡 윙 연동 사용</span>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">Vendor ID (업체코드)</label>
              <input
                value={apiForm.coupangVendorId}
                onChange={(e) => setApiForm({ ...apiForm, coupangVendorId: e.target.value })}
                placeholder="예: A00185260"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                Access Key ({config.coupangAccessKeyConfigured ? '등록됨' : '미등록'})
              </label>
              <input
                type="password"
                value={apiForm.coupangAccessKey}
                onChange={(e) => setApiForm({ ...apiForm, coupangAccessKey: e.target.value })}
                placeholder={config.coupangAccessKeyConfigured ? '변경 시에만 입력' : 'Access Key 입력'}
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                Secret Key ({config.coupangAccessKeyConfigured ? '등록됨' : '미등록'})
              </label>
              <input
                type="password"
                value={apiForm.coupangSecretKey}
                onChange={(e) => setApiForm({ ...apiForm, coupangSecretKey: e.target.value })}
                placeholder={config.coupangAccessKeyConfigured ? '변경 시에만 입력' : 'Secret Key 입력'}
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">출고지 코드 (비우면 자동조회)</label>
              <input
                value={apiForm.coupangOutboundCode}
                onChange={(e) => setApiForm({ ...apiForm, coupangOutboundCode: e.target.value })}
                placeholder="자동 조회 또는 숫자코드"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">반품지 코드 (비우면 자동조회)</label>
              <input
                value={apiForm.coupangReturnCenterCode}
                onChange={(e) => setApiForm({ ...apiForm, coupangReturnCenterCode: e.target.value })}
                placeholder="자동 조회 또는 숫자코드"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            쿠팡 Open API 키는 발급일 기준 180일마다 만료되므로 만료 전 쿠팡 윙에서 재발급 후 이 화면에서 즉시 갱신할 수 있습니다.
          </p>
        </div>

        {/* Section 4: Naver SmartStore */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800">4. 네이버 스마트스토어 (커머스 API)</span>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={apiForm.naverSmartStoreEnabled}
                onChange={(e) => setApiForm({ ...apiForm, naverSmartStoreEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#0F4C3A]"
              />
              <span>스마트스토어 연동 사용</span>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                애플리케이션 ID / Client ID ({config.naverClientIdConfigured ? '등록됨' : '미등록'})
              </label>
              <input
                type="password"
                value={apiForm.naverClientId}
                onChange={(e) => setApiForm({ ...apiForm, naverClientId: e.target.value })}
                placeholder={config.naverClientIdConfigured ? '변경 시에만 새 Client ID 입력' : '커머스 API Client ID 입력'}
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                애플리케이션 시크릿 / Client Secret ({config.naverClientIdConfigured ? '등록됨' : '미등록'})
              </label>
              <input
                type="password"
                value={apiForm.naverClientSecret}
                onChange={(e) => setApiForm({ ...apiForm, naverClientSecret: e.target.value })}
                placeholder={config.naverClientIdConfigured ? '변경 시에만 새 Client Secret 입력' : '$2a$04$... 시크릿 입력'}
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            24시간 클라우드 고정 IP 서버(35.212.218.148)가 네이버 커머스 API 허용 IP에 등록되어 있으면 저장 즉시 OAuth2 서명 토큰을 자동 검증합니다.
          </p>
        </div>

        {/* Section 5: Additional 4 Open Market Sales Channels */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-4">
          <div>
            <div className="text-xs font-extrabold text-slate-900">
              5. 추가 4대 판매 마켓 API 등록 (11번가 · G마켓/옥션 ESM+ · 카카오톡 쇼핑하기 · 롯데온)
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              입점 후 각 판매자 센터에서 발급받은 API 키와 판매자 코드를 입력하고 사용 스위치를 켜면 실시간 연결 점검과 상품 페이로드 연동이 활성화됩니다.
            </p>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            {/* 11st */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">5-1. 11번가 (Open API)</span>
                <div className="flex items-center gap-3">
                  <a
                    href="https://openapi.11st.co.kr/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
                  >
                    키 발급 <ExternalLink className="h-3 w-3" />
                  </a>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={apiForm.elevenStEnabled}
                      onChange={(e) => setApiForm({ ...apiForm, elevenStEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0F4C3A]"
                    />
                    <span>사용</span>
                  </label>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  11번가 Open API Key ({config.elevenStApiKeyConfigured ? '등록됨' : '미등록'})
                </label>
                <input
                  type="password"
                  value={apiForm.elevenStApiKey}
                  onChange={(e) => setApiForm({ ...apiForm, elevenStApiKey: e.target.value })}
                  placeholder={config.elevenStApiKeyConfigured ? '변경 시에만 입력' : '32자리 Open API Key 입력'}
                  className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                />
              </div>
            </div>

            {/* Gmarket / Auction ESM+ */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">5-2. G마켓·옥션 (ESM+ 2.0 JWT API)</span>
                <div className="flex items-center gap-3">
                  <a
                    href="https://www.esmplus.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
                  >
                    ESM+ 센터 <ExternalLink className="h-3 w-3" />
                  </a>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={apiForm.gmarketAuctionEnabled}
                      onChange={(e) => setApiForm({ ...apiForm, gmarketAuctionEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0F4C3A]"
                    />
                    <span>사용</span>
                  </label>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">ESM Master ID</label>
                  <input
                    value={apiForm.esmMasterId}
                    onChange={(e) => setApiForm({ ...apiForm, esmMasterId: e.target.value })}
                    placeholder="ESM+ 마스터 ID"
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    API Key ({config.esmApiKeyConfigured ? '등록됨' : '미등록'})
                  </label>
                  <input
                    type="password"
                    value={apiForm.esmApiKey}
                    onChange={(e) => setApiForm({ ...apiForm, esmApiKey: e.target.value })}
                    placeholder={config.esmApiKeyConfigured ? '변경 시 입력' : 'ESM+ API Key'}
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">Secret Key</label>
                  <input
                    type="password"
                    value={apiForm.esmSecretKey}
                    onChange={(e) => setApiForm({ ...apiForm, esmSecretKey: e.target.value })}
                    placeholder={config.esmApiKeyConfigured ? '변경 시 입력' : 'JWT HS256 Secret'}
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Kakao TalkStore */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">5-3. 카카오톡 쇼핑하기 (톡스토어 API)</span>
                <div className="flex items-center gap-3">
                  <a
                    href="https://store-sell.kakao.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
                  >
                    판매자센터 <ExternalLink className="h-3 w-3" />
                  </a>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={apiForm.kakaoTalkStoreEnabled}
                      onChange={(e) => setApiForm({ ...apiForm, kakaoTalkStoreEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0F4C3A]"
                    />
                    <span>사용</span>
                  </label>
                </div>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">판매자 ID (Seller ID)</label>
                  <input
                    value={apiForm.kakaoSellerId}
                    onChange={(e) => setApiForm({ ...apiForm, kakaoSellerId: e.target.value })}
                    placeholder="톡스토어 판매자 ID"
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    Open API Key ({config.kakaoApiKeyConfigured ? '등록됨' : '미등록'})
                  </label>
                  <input
                    type="password"
                    value={apiForm.kakaoApiKey}
                    onChange={(e) => setApiForm({ ...apiForm, kakaoApiKey: e.target.value })}
                    placeholder={config.kakaoApiKeyConfigured ? '변경 시에만 입력' : '카카오 커머스 API 키'}
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* LotteON */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">5-4. 롯데온 (LotteON Open API)</span>
                <div className="flex items-center gap-3">
                  <a
                    href="https://store.lotteon.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
                  >
                    스토어센터 <ExternalLink className="h-3 w-3" />
                  </a>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={apiForm.lotteOnEnabled}
                      onChange={(e) => setApiForm({ ...apiForm, lotteOnEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0F4C3A]"
                    />
                    <span>사용</span>
                  </label>
                </div>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">거래처코드 (trNo)</label>
                  <input
                    value={apiForm.lotteOnSellerId}
                    onChange={(e) => setApiForm({ ...apiForm, lotteOnSellerId: e.target.value })}
                    placeholder="예: LO10012345"
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    Open API Key ({config.lotteOnApiKeyConfigured ? '등록됨' : '미등록'})
                  </label>
                  <input
                    type="password"
                    value={apiForm.lotteOnApiKey}
                    onChange={(e) => setApiForm({ ...apiForm, lotteOnApiKey: e.target.value })}
                    placeholder={config.lotteOnApiKeyConfigured ? '변경 시에만 입력' : '롯데온 Bearer API 키'}
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Business Seller Onboarding & API Key Checklist (All 5 Suppliers + 6 External Channels) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              전체 11개 외부 사이트 사업자 입점 · API 키 발급 가이드 (고정 IP 35.212.218.148)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              사업자등록증·통신판매업신고증·정산계좌로 입점한 뒤 발급된 API 키를 위 입력란에 저장하면 즉시 실연동으로 전환됩니다.
            </p>
          </div>
        </div>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          {[
            { name: '도매꾹·도매매', connected: config.apiKeyConfigured, status: config.apiKeyConfigured ? (config.domeggookPrivateApiApproved ? '실연동 완료' : '조회연동 · 발주 승인대기') : '미등록', url: 'https://openapi.domeggook.com/main/index', docs: 'Open API 조회 + Private 구매권한 승인 + 이머니 충전' },
            { name: '오너클랜', connected: Boolean(config.ownerclanTokenConfigured && config.ownerclanEnabled), status: config.ownerclanTokenConfigured ? '키 등록됨' : '미연동', url: 'https://ownerclan.com/V2/service/api-center-main.php', docs: '운영 판매사 API 신청 완료 · ID/비밀번호 자동 JWT 발급' },
            { name: '온채널', connected: Boolean(config.onchannelApiKeyConfigured && config.onchannelEnabled), status: config.onchannelApiKeyConfigured ? '키 등록됨' : '승인 신청 필요', url: 'https://api.onch3.co.kr/openapi', docs: 'Open API v0.1 Bearer JWT · 단일 IP 35.212.218.148 · 판매신청 필수' },
            { name: '도매토피아', connected: Boolean(config.dometopiaApiKeyConfigured && config.dometopiaEnabled), status: config.dometopiaApiKeyConfigured ? '키 등록됨' : '미연동', url: 'https://www.dometopia.com/', docs: '사업자회원 + 도매 DB 연동 키 신청' },
            { name: '젠트레이드', connected: Boolean(config.zentradeApiKeyConfigured && config.zentradeEnabled), status: config.zentradeApiKeyConfigured ? '키 등록됨' : '미연동', url: 'https://www.zentrade.co.kr/', docs: '사업자회원 + XML/JSON 공급 연동 신청' },
            { name: '쿠팡 윙 (WING)', connected: Boolean(config.coupangWingEnabled && config.coupangAccessKeyConfigured), status: config.coupangAccessKeyConfigured ? '실연동 완료' : '미연동', url: 'https://wing.coupang.com/', docs: 'Access/Secret Key + 출고지·반품지 코드 + IP 35.212.218.148' },
            { name: '네이버 스마트스토어', connected: Boolean(config.naverSmartStoreEnabled && config.naverClientIdConfigured), status: config.naverClientIdConfigured ? '실연동 완료' : '미연동', url: 'https://apicenter.commerce.naver.com/', docs: '커머스 API Client ID/Secret + 허용 IP 35.212.218.148' },
            { name: '11번가', connected: Boolean(config.elevenStEnabled && config.elevenStApiKeyConfigured), status: config.elevenStApiKeyConfigured ? '키 등록됨' : '미연동', url: 'https://openapi.11st.co.kr/', docs: '셀러오피스 입점 + Open API 키 발급' },
            { name: 'G마켓·옥션 (ESM+)', connected: Boolean(config.gmarketAuctionEnabled && config.esmApiKeyConfigured), status: config.esmApiKeyConfigured ? '키 등록됨' : '미연동', url: 'https://www.esmplus.com/', docs: 'ESM+ 2.0 Master ID + API/Secret Key (HS256 JWT)' },
            { name: '카카오톡 쇼핑하기', connected: Boolean(config.kakaoTalkStoreEnabled && config.kakaoApiKeyConfigured), status: config.kakaoApiKeyConfigured ? '키 등록됨' : '미연동', url: 'https://store-sell.kakao.com/', docs: '카카오 비즈니스 채널 + 톡스토어 Open API 승인' },
            { name: '롯데온 (LotteON)', connected: Boolean(config.lotteOnEnabled && config.lotteOnApiKeyConfigured), status: config.lotteOnApiKeyConfigured ? '키 등록됨' : '미연동', url: 'https://store.lotteon.com/', docs: '스토어센터 입점 + 거래처코드·Open API 키 발급' },
          ].map((item) => (
            <div key={item.name} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-extrabold text-slate-900">{item.name}</div>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                    item.connected
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {item.status}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-600">{item.docs}</p>
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
              >
                공식 가입·API 발급 바로가기 <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ))}
        </div>
      </section>
        </>
      )}
    </div>
  );
}
