import { useEffect, useState } from 'react';
import type { AdminAuthStatus } from '@shared/index';
import { KeyRound, Lock, ShieldCheck, UserPlus, X } from 'lucide-react';
import {
  apiRequest,
  setStoredAdminKey,
  setStoredAdminToken,
} from '../../lib/apiClient';

export type AuthModalMode = 'SETUP' | 'LOGIN' | 'CHANGE_PASSWORD';

interface Props {
  open: boolean;
  mode: AuthModalMode;
  authStatus: AdminAuthStatus;
  reason?: string | null;
  embedded?: boolean;
  onClose: () => void;
  onAuthenticated: (nextAuth: AdminAuthStatus, message: string) => void;
}

export function AdminAuthModal({
  open,
  mode,
  authStatus,
  reason,
  embedded = false,
  onClose,
  onAuthenticated,
}: Props) {
  const [username, setUsername] = useState(authStatus.authenticated && authStatus.username ? authStatus.username : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [showApiKeyMode, setShowApiKeyMode] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setUsername(authStatus.authenticated && authStatus.username ? authStatus.username : '');
    setPassword('');
    setConfirmPassword('');
    setCurrentPassword('');
    setApiKeyInput('');
    setShowApiKeyMode(false);
    setError(null);
  }, [open, mode, authStatus.authenticated, authStatus.username]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (showApiKeyMode) {
        const trimmed = apiKeyInput.trim();
        if (!trimmed) {
          setError('ADMIN_API_KEY를 입력하세요.');
          return;
        }
        setStoredAdminToken('');
        setStoredAdminKey(trimmed);
        const statusRes = await apiRequest<{ auth: AdminAuthStatus }>('/api/admin/auth/status', {
          admin: true,
        });
        if (!statusRes.auth.authenticated) {
          setStoredAdminKey('');
          setError('운영자 API 키가 일치하지 않습니다.');
          return;
        }
        onAuthenticated(statusRes.auth, '운영자 API 키로 수정 권한 인증을 완료했습니다.');
        return;
      }

      if (mode === 'SETUP') {
        if (password.length < 8) {
          setError('비밀번호는 8자 이상으로 설정하세요.');
          return;
        }
        if (password !== confirmPassword) {
          setError('비밀번호 확인이 일치하지 않습니다.');
          return;
        }
        const res = await apiRequest<{ token: string; auth: AdminAuthStatus }>(
          '/api/admin/auth/setup',
          {
            method: 'POST',
            body: { username: username.trim(), password },
          },
        );
        setStoredAdminKey('');
        setStoredAdminToken(res.token);
        onAuthenticated(
          res.auth,
          `최초 어드민 계정(${res.auth.username}) 생성 및 로그인을 완료했습니다.`,
        );
        return;
      }

      if (mode === 'LOGIN') {
        const res = await apiRequest<{ token: string; auth: AdminAuthStatus }>(
          '/api/admin/auth/login',
          {
            method: 'POST',
            body: { username: username.trim(), password },
          },
        );
        setStoredAdminKey('');
        setStoredAdminToken(res.token);
        onAuthenticated(res.auth, `어드민(${res.auth.username}) 수정 권한 로그인 완료.`);
        return;
      }

      if (mode === 'CHANGE_PASSWORD') {
        if (password.length < 8) {
          setError('새 비밀번호는 8자 이상으로 설정하세요.');
          return;
        }
        if (password !== confirmPassword) {
          setError('새 비밀번호 확인이 일치하지 않습니다.');
          return;
        }
        const res = await apiRequest<{ token: string; auth: AdminAuthStatus }>(
          '/api/admin/auth/password',
          {
            method: 'PUT',
            admin: true,
            body: { currentPassword, newPassword: password },
          },
        );
        setStoredAdminKey('');
        setStoredAdminToken(res.token);
        onAuthenticated(res.auth, '어드민 비밀번호를 변경하고 새 세션을 적용했습니다.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '인증 처리 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const title = showApiKeyMode
    ? '운영자 API 키 직접 인증 (고급)'
    : mode === 'SETUP'
      ? '최초 어드민 계정 생성'
      : mode === 'CHANGE_PASSWORD'
        ? '어드민 비밀번호 변경'
        : '어드민 계정 로그인';

  const subtitle = showApiKeyMode
    ? '서버 환경변수의 ADMIN_API_KEY로 즉시 관제 권한을 활성화합니다.'
    : mode === 'SETUP'
      ? '최초 1회 운영자 아이디와 비밀번호를 등록하면 내부 관제 OS 접근과 API·발주 제어가 보호되며 양대 서버에 자동 동기화됩니다.'
      : mode === 'CHANGE_PASSWORD'
        ? '비밀번호를 변경하면 이전 세션은 즉시 만료되고 새 7일 세션으로 갱신됩니다.'
        : '본 시스템은 내부 전용 자동화 관제 OS입니다. 운영자 계정으로 로그인해야 카탈로그, 마진, 주문, API 현황을 열람·제어할 수 있습니다.';

  const card = (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-slate-900">
          {mode === 'SETUP' && !showApiKeyMode ? (
            <UserPlus className="h-5 w-5 text-[#0F4C3A]" />
          ) : showApiKeyMode ? (
            <KeyRound className="h-5 w-5 text-[#0F4C3A]" />
          ) : (
            <Lock className="h-5 w-5 text-[#0F4C3A]" />
          )}
          <h2 className="text-base font-extrabold">{title}</h2>
        </div>
        {!embedded && (
          <button
            type="button"
            aria-label="닫기"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

        <p className="mt-2 text-xs leading-relaxed text-slate-600">{subtitle}</p>

        {reason && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            {reason}
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {showApiKeyMode ? (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                ADMIN_API_KEY
              </label>
              <input
                type="password"
                required
                autoFocus
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="서버 환경변수 ADMIN_API_KEY 입력"
                className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-[#0F4C3A] focus:outline-none"
              />
            </div>
          ) : (
            <>
              {mode !== 'CHANGE_PASSWORD' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    어드민 아이디
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="예: admin 또는 jinni2k"
                    className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-[#0F4C3A] focus:outline-none"
                  />
                </div>
              )}

              {mode === 'CHANGE_PASSWORD' && authStatus.authMethod === 'SESSION' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    현재 비밀번호
                  </label>
                  <input
                    type="password"
                    required
                    autoFocus
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="현재 사용 중인 비밀번호"
                    className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-[#0F4C3A] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  {mode === 'CHANGE_PASSWORD' ? '새 비밀번호 (8자 이상)' : mode === 'SETUP' ? '비밀번호 설정 (8자 이상)' : '비밀번호'}
                </label>
                <input
                  type="password"
                  required
                  autoFocus={mode === 'LOGIN'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'LOGIN' ? '어드민 비밀번호 입력' : '영문·숫자 포함 8자 이상'}
                  className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-[#0F4C3A] focus:outline-none"
                />
              </div>

              {(mode === 'SETUP' || mode === 'CHANGE_PASSWORD') && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    비밀번호 확인
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="비밀번호를 한 번 더 입력"
                    className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm focus:border-[#0F4C3A] focus:outline-none"
                  />
                </div>
              )}
            </>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="btn-press mt-2 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F4C3A] text-sm font-extrabold text-white hover:bg-[#0B3B2D] disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {submitting
              ? '인증 처리 중...'
              : showApiKeyMode
                ? 'API 키로 인증'
                : mode === 'SETUP'
                  ? '어드민 계정 생성 및 로그인'
                  : mode === 'CHANGE_PASSWORD'
                    ? '비밀번호 변경 적용'
                    : '어드민 로그인 (7일 유지)'}
          </button>
        </form>

        {mode !== 'CHANGE_PASSWORD' && (
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            <span>비공개 내부 전용 콘솔 · 검색엔진 차단 적용</span>
            <button
              type="button"
              onClick={() => {
                setShowApiKeyMode((prev) => !prev);
                setError(null);
              }}
              className="shrink-0 font-bold text-slate-700 underline underline-offset-2 hover:text-[#0F4C3A]"
            >
              {showApiKeyMode ? '아이디·비밀번호 로그인' : 'API 키로 인증'}
            </button>
          </div>
        )}
    </div>
  );

  if (embedded) {
    return card;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
    >
      {card}
    </div>
  );
}
