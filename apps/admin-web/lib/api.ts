'use client';

const API_BASE =
  process.env.NEXT_PUBLIC_ADMIN_API_BASE ??
  process.env.NEXT_PUBLIC_API_BASE ??
  'http://localhost:8080';
const ACCESS_KEY = 'trimly_admin_access_token';
const REFRESH_KEY = 'trimly_admin_refresh_token';

export type AdminMe = {
  user: {
    id: string;
    email: string;
    displayName: string;
  };
  role: 'admin';
};

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function buildUrl(path: string) {
  return `${API_BASE.replace(/\/+$/, '')}${path}`;
}

export function getToken() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(ACCESS_KEY) ?? '';
}

export function getRefreshToken() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(REFRESH_KEY) ?? '';
}

export function setSession(accessToken: string, refreshToken: string) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ACCESS_KEY, accessToken);
  window.localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
}

async function tryRefreshAccessToken() {
  const refresh = getRefreshToken();
  if (!refresh) return false;
  try {
    const resp = await fetch(buildUrl('/api/v1/auth/refresh'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: refresh }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      accessToken?: string;
      refreshToken?: string;
    };
    if (!resp.ok || !data.accessToken || !data.refreshToken) return false;
    setSession(data.accessToken, data.refreshToken);
    return true;
  } catch {
    return false;
  }
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit,
  requireAuth = true,
  retried = false,
): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  if (!headers.has('content-type') && init?.body) headers.set('content-type', 'application/json');
  if (requireAuth) {
    const token = getToken();
    if (token) headers.set('authorization', `Bearer ${token}`);
  }
  const resp = await fetch(buildUrl(path), { ...init, headers });
  const data = (await resp.json().catch(() => ({}))) as T & {
    error?: { message?: string };
    message?: string;
  };
  if (!resp.ok) {
    if (resp.status === 401 && requireAuth && !retried && path !== '/api/v1/auth/refresh') {
      const refreshed = await tryRefreshAccessToken();
      if (refreshed) return apiFetch<T>(path, init, requireAuth, true);
    }
    const message = data?.error?.message ?? data?.message ?? `Request failed (${resp.status})`;
    throw new ApiError(message, resp.status);
  }
  return data;
}

export async function adminLogin(email: string, password: string) {
  return apiFetch<{ accessToken: string; refreshToken: string }>(
    '/api/v1/auth/login',
    { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) },
    false,
  );
}

export async function adminMe() {
  return apiFetch<AdminMe>('/api/v1/admin/me');
}

export async function adminOverview() {
  return apiFetch<{ users: number; totalLinks: number; activeLinks: number }>(
    '/api/v1/admin/overview',
  );
}

export async function adminHealth() {
  return apiFetch<{ status: string; checks: Record<string, boolean> }>('/ready', undefined, false);
}
