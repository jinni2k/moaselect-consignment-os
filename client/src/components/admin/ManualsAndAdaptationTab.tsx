import { useState } from 'react';
import type {
  ConsignmentExceptionScenario,
  PlatformIntegrationConfig,
  SellerManualRule,
  SupplierSource,
} from '@shared/index';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Cpu,
  KeyRound,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { formatPercent } from '../../lib/formatters';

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
  lastDriftStatus: 'HEALTHY' | 'FALLBACK_USED' | 'DRIFT_ALERT';
  lastDriftMessage: string;
}

interface Props {
  rules: LiveRule[];
  exceptions: ConsignmentExceptionScenario[];
  adaptation: { supplierMappings: SupplierMappingProfile[] };
  config: PlatformIntegrationConfig;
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
  rules,
  exceptions,
  adaptation,
  config,
  onRefresh,
  onNotify,
}: Props) {
  const [domainFilter, setDomainFilter] = useState('ALL');
  const [killKeyword, setKillKeyword] = useState('');
  const [apiForm, setApiForm] = useState({
    mode: config.mode,
    apiKey: '',
    userId: config.userId,
    userPw: '',
    coupangVendorId: config.coupangVendorId,
    coupangAccessKey: '',
    coupangSecretKey: '',
    coupangOutboundCode: config.coupangOutboundCode,
    coupangReturnCenterCode: config.coupangReturnCenterCode,
    naverClientId: '',
    naverClientSecret: '',
    autopilotEnabled: config.autopilotEnabled,
    autopilotIntervalSec: config.autopilotIntervalSec,
  });

  const filteredRules =
    domainFilter === 'ALL' ? rules : rules.filter((r) => r.domain === domainFilter);

  const runIpKillSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!killKeyword.trim()) return;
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
      onNotify(err instanceof Error ? err.message : '킬스위치 실행 실패');
    }
  };

  const runDriftTest = async (source: SupplierSource) => {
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
      onNotify(err instanceof Error ? err.message : '드리프트 테스트 오류');
    }
  };

  const saveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ health: { message: string } }>('/api/admin/integrations', {
        method: 'PUT',
        admin: true,
        body: apiForm,
      });
      onNotify(`연동 설정 저장 완료: ${res.health.message}`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '연동 저장 실패');
    }
  };

  return (
    <div className="space-y-6">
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
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    m.lastDriftStatus === 'HEALTHY'
                      ? 'bg-emerald-100 text-emerald-800'
                      : m.lastDriftStatus === 'FALLBACK_USED'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {m.lastDriftStatus}
                </span>
              </div>
              <div className="mt-1 text-[10px] text-slate-500">버전 {m.version}</div>
              <div className="mt-2 space-y-1 text-[10px] text-slate-600">
                <div className="truncate">가격경로: {m.supplyPricePaths.join(' → ')}</div>
                <div className="truncate">재고경로: {m.stockPaths.join(' → ')}</div>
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

      {/* Business Seller Onboarding & API Key Checklist (Required Manual Legal Steps) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              사업자 입점 및 API 키 발급 온보딩 체크리스트 (5대 소싱처 · 7대 판매채널)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              본인인증(PASS)·사업자등록증·통신판매업신고증·정산계좌 제출이 필요한 공식 입점 링크입니다. 발급된 API 키를 아래 설정에 입력하면 즉시 실전 LIVE 자동화로 전환됩니다.
            </p>
          </div>
        </div>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          {[
            { name: '도매꾹·도매매 Open/Private API', status: config.apiKeyConfigured ? 'LIVE 연결' : '아이디 연결됨 (키발급 필요)', url: 'https://mobile.domeggook.com/APIs/gate', docs: '사업자전환 + Private 구매권한 + e-money 충전' },
            { name: '오너클랜 B2B API', status: '사업자 가입 필요', url: 'https://ownerclan.com/V2/service/api-center-guest-view.php', docs: '사업자등록증 + GraphQL 토큰 발급' },
            { name: '온채널 위탁 API', status: '사업자 가입 필요', url: 'https://www.onch3.co.kr/', docs: '사업자회원 승인 + 연동 API 키' },
            { name: '도매토피아 · 젠트레이드', status: '사업자 가입 필요', url: 'https://www.dometopia.com/', docs: '사업자회원 + 도매 DB 연동 신청' },
            { name: '쿠팡 윙 (WING Open API)', status: config.coupangAccessKeyConfigured ? 'LIVE 연결' : '키발급 필요', url: 'https://wing.coupang.com/', docs: '통신판매업신고증 + Access/Secret Key + 출고지/반품지 코드' },
            { name: '네이버 스마트스토어 커머스 API', status: config.naverClientIdConfigured ? 'LIVE 연결' : '키발급 필요', url: 'https://apicenter.commerce.naver.com/', docs: '애플리케이션 발급 + 호출 서버 고정 IP 등록' },
            { name: '11번가 · G마켓·옥션 ESM+', status: '입점·키발급 필요', url: 'https://www.esmplus.com/', docs: '셀러오피스 / ESM+ 2.0 Open API 인증키' },
            { name: '카카오 톡스토어 · 롯데온', status: '입점·키발급 필요', url: 'https://store-sell.kakao.com/', docs: '카카오 비즈니스 채널 + 스토어 Open API 승인' },
          ].map((item) => (
            <div key={item.name} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="font-extrabold text-slate-900">{item.name}</div>
              <div className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                {item.status}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-600">{item.docs}</p>
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-block text-[11px] font-bold text-[#0F4C3A] underline underline-offset-2"
              >
                공식 가입·API 발급 바로가기
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* Live API Credentials & Cloudflare Pages Online Deployment Config */}
      <form
        onSubmit={saveIntegrations}
        className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#0F4C3A]" />
            <h3 className="text-sm font-extrabold text-slate-900">
              실전 LIVE API 연동 설정 (도매꾹·도매매 / 쿠팡 윙 / 네이버 스마트스토어)
            </h3>
          </div>
          <button
            type="submit"
            className="btn-press h-10 rounded-xl bg-[#0F4C3A] px-4 text-xs font-extrabold text-white hover:bg-[#0B3B2D]"
          >
            API 연동 저장 및 헬스체크
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">실행 모드</label>
            <select
              value={apiForm.mode}
              onChange={(e) => setApiForm({ ...apiForm, mode: e.target.value as 'SANDBOX' | 'LIVE' })}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
            >
              <option value="SANDBOX">SANDBOX (내장 실전 시뮬레이터)</option>
              <option value="LIVE">LIVE (실제 도매꾹·쿠팡·스마트스토어 API)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              도매꾹 Open API Key ({config.apiKeyConfigured ? '등록됨' : '미등록'})
            </label>
            <input
              type="password"
              value={apiForm.apiKey}
              onChange={(e) => setApiForm({ ...apiForm, apiKey: e.target.value })}
              placeholder="새 키 입력 시에만 변경"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">도매꾹 회원 ID</label>
            <input
              value={apiForm.userId}
              onChange={(e) => setApiForm({ ...apiForm, userId: e.target.value })}
              placeholder="Private API 자동발주용"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              오토파일럿 실행 주기 (초)
            </label>
            <input
              type="number"
              min={10}
              value={apiForm.autopilotIntervalSec}
              onChange={(e) => setApiForm({ ...apiForm, autopilotIntervalSec: Number(e.target.value) })}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">쿠팡 윙 Vendor ID</label>
            <input
              value={apiForm.coupangVendorId}
              onChange={(e) => setApiForm({ ...apiForm, coupangVendorId: e.target.value })}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">쿠팡 출고지 코드</label>
            <input
              value={apiForm.coupangOutboundCode}
              onChange={(e) => setApiForm({ ...apiForm, coupangOutboundCode: e.target.value })}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">쿠팡 반품지 코드</label>
            <input
              value={apiForm.coupangReturnCenterCode}
              onChange={(e) => setApiForm({ ...apiForm, coupangReturnCenterCode: e.target.value })}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600">
              쿠팡 Access Key ({config.coupangAccessKeyConfigured ? '등록됨' : '미등록'})
            </label>
            <input
              type="password"
              value={apiForm.coupangAccessKey}
              onChange={(e) => setApiForm({ ...apiForm, coupangAccessKey: e.target.value })}
              placeholder="HMAC-SHA256 서명용"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </div>
        </div>
      </form>
    </div>
  );
}
