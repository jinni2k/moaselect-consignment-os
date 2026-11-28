import { handleStandaloneFallback } from './standaloneFallback';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

const STORAGE_ADMIN_KEY = 'moaselect_admin_key';

export function getStoredAdminKey(): string {
  return localStorage.getItem(STORAGE_ADMIN_KEY) ?? '';
}

export function setStoredAdminKey(key: string): void {
  localStorage.setItem(STORAGE_ADMIN_KEY, key);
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
    const key = getStoredAdminKey();
    if (key) {
      headers['x-admin-key'] = key;
    }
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
      throw new Error(message);
    }
    return data as T;
  } catch (err) {
    if (err instanceof TypeError) {
      return handleStandaloneFallback(path, options.method ?? 'GET', options.body) as T;
    }
    throw err;
  }
}

export async function ensureAdminKey(): Promise<string> {
  const existing = getStoredAdminKey();
  if (existing) {
    return existing;
  }
  try {
    const info = await apiRequest<{ localDemoKey: string | null }>('/api/admin/bootstrap-info');
    if (info.localDemoKey) {
      setStoredAdminKey(info.localDemoKey);
      return info.localDemoKey;
    }
  } catch {
    // Ignore when static or remote requires manual key entry
  }
  return '';
}
