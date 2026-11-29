import { handleStandaloneFallback } from './standaloneFallback';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

const STORAGE_ADMIN_KEY = 'moaselect_admin_key';
const STORAGE_ADMIN_TOKEN = 'moaselect_admin_session_token';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function getStoredAdminKey(): string {
  return localStorage.getItem(STORAGE_ADMIN_KEY) ?? '';
}

export function setStoredAdminKey(key: string): void {
  if (key) {
    localStorage.setItem(STORAGE_ADMIN_KEY, key);
  } else {
    localStorage.removeItem(STORAGE_ADMIN_KEY);
  }
}

export function getStoredAdminToken(): string {
  return localStorage.getItem(STORAGE_ADMIN_TOKEN) ?? '';
}

export function setStoredAdminToken(token: string): void {
  if (token) {
    localStorage.setItem(STORAGE_ADMIN_TOKEN, token);
  } else {
    localStorage.removeItem(STORAGE_ADMIN_TOKEN);
  }
}

export function clearStoredAdminAuth(): void {
  localStorage.removeItem(STORAGE_ADMIN_TOKEN);
  localStorage.removeItem(STORAGE_ADMIN_KEY);
}

export function getAdminAuthHeaders(): Record<string, string> {
  const token = getStoredAdminToken();
  if (token) {
    return { Authorization: `Bearer ${token}` };
  }
  const key = getStoredAdminKey();
  if (key) {
    return { 'x-admin-key': key };
  }
  return {};
}

export function buildApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    admin?: boolean;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.admin) {
    Object.assign(headers, getAdminAuthHeaders());
  }

  try {
    const res = await fetch(buildApiUrl(path), {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const contentType = res.headers.get('content-type') ?? '';
    // Static Cloudflare Pages deployment without a remote API returns index.html (text/html) for /api/*
    if (contentType.includes('text/html')) {
      return handleStandaloneFallback(path, options.method ?? 'GET', options.body) as T;
    }

    const text = await res.text();
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};

    if (!res.ok) {
      const message =
        typeof data.message === 'string'
          ? data.message
          : `API 요청 실패 (${res.status})`;
      const code = typeof data.error === 'string' ? data.error : 'API_ERROR';
      throw new ApiError(message, res.status, code);
    }
    return data as T;
  } catch (err) {
    if (err instanceof TypeError) {
      return handleStandaloneFallback(path, options.method ?? 'GET', options.body) as T;
    }
    throw err;
  }
}

export async function downloadAdminCsv(path: string, fallbackFilename: string): Promise<{
  filename: string;
  rowCount: number | null;
}> {
  const res = await fetch(buildApiUrl(path), {
    method: 'GET',
    headers: {
      Accept: 'text/csv, application/json',
      ...getAdminAuthHeaders(),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let msg = `CSV 다운로드 실패 (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { message?: string };
      if (parsed.message) msg = parsed.message;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(msg, res.status, 'CSV_EXPORT_ERROR');
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const match = cd.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] ?? fallbackFilename;
  const rowCountHeader = res.headers.get('x-export-row-count');
  const rowCount = rowCountHeader !== null ? Number(rowCountHeader) : null;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { filename, rowCount: Number.isFinite(rowCount) ? rowCount : null };
}

export async function ensureAdminKey(): Promise<string> {
  const existingToken = getStoredAdminToken();
  if (existingToken) {
    return existingToken;
  }
  const existingKey = getStoredAdminKey();
  if (existingKey) {
    return existingKey;
  }
  try {
    const info = await apiRequest<{ localDemoKey: string | null }>('/api/admin/bootstrap-info');
    if (info.localDemoKey) {
      setStoredAdminKey(info.localDemoKey);
      return info.localDemoKey;
    }
  } catch {
    // Ignore when static or remote runs in viewer mode
  }
  return '';
}
