'use client';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:8080';

export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  createdAt: string;
};

export type LinkItem = {
  shortCode: string;
  longUrl: string;
  status: 'active' | 'disabled' | 'deleted';
  expiresAt: string | null;
  createdAt: string;
  clicks: number;
};

function buildUrl(path: string) {
  return `${API_BASE.replace(/\/+$/, '')}${path}`;
}

const ACCESS_KEY = 'trimly_access_token';
const REFRESH_KEY = 'trimly_refresh_token';

export function getToken() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(ACCESS_KEY) ?? '';
}

export function getRefreshToken() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(REFRESH_KEY) ?? '';
}

export function setToken(token: string) {
  if (typeof window === 'undefined') return;
  if (!token) {
    window.localStorage.removeItem(ACCESS_KEY);
    return;
  }
  window.localStorage.setItem(ACCESS_KEY, token);
}

export function setRefreshToken(token: string) {
  if (typeof window === 'undefined') return;
  if (!token) {
    window.localStorage.removeItem(REFRESH_KEY);
    return;
  }
  window.localStorage.setItem(REFRESH_KEY, token);
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type TokenResponse = {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
};

async function tryRefreshAccessToken(): Promise<boolean> {
  const refresh = getRefreshToken();
  if (!refresh) return false;
  try {
    const resp = await fetch(buildUrl('/api/v1/auth/refresh'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: refresh }),
    });
    const data = (await resp.json().catch(() => ({}))) as TokenResponse & {
      error?: { message?: string };
    };
    if (!resp.ok) return false;
    if (data.accessToken && data.refreshToken) {
      setToken(data.accessToken);
      setRefreshToken(data.refreshToken);
      return true;
    }
  } catch {
    /* network */
  }
  return false;
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit,
  requireAuth = true,
  isRetry = false,
): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  if (!headers.has('content-type') && init?.body) {
    headers.set('content-type', 'application/json');
  }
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
    if (
      resp.status === 401 &&
      requireAuth &&
      !isRetry &&
      path !== '/api/v1/auth/refresh' &&
      path !== '/api/v1/auth/login' &&
      path !== '/api/v1/auth/signup' &&
      path !== '/api/v1/auth/forgot-password' &&
      path !== '/api/v1/auth/reset-password' &&
      path !== '/api/v1/auth/change-password'
    ) {
      const refreshed = await tryRefreshAccessToken();
      if (refreshed) {
        return apiFetch<T>(path, init, requireAuth, true);
      }
    }
    const message = data?.error?.message ?? data?.message ?? `Request failed (${resp.status})`;
    throw new ApiError(message, resp.status);
  }
  return data;
}

export async function signup(params: {
  email: string;
  password: string;
  displayName: string;
  avatarUrl?: string | null;
}) {
  return apiFetch<TokenResponse>(
    '/api/v1/auth/signup',
    {
      method: 'POST',
      body: JSON.stringify({
        email: params.email.trim(),
        password: params.password,
        displayName: params.displayName.trim(),
        avatarUrl: params.avatarUrl ?? null,
      }),
    },
    false,
  );
}

export async function login(email: string, password: string) {
  return apiFetch<TokenResponse>(
    '/api/v1/auth/login',
    { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) },
    false,
  );
}

export async function logout(params?: { allSessions?: boolean }) {
  const refreshToken = getRefreshToken();
  const body: { refreshToken?: string; allSessions?: boolean } = {};
  if (params?.allSessions) {
    body.allSessions = true;
  } else if (refreshToken) {
    body.refreshToken = refreshToken;
  }
  const requireAuth = params?.allSessions === true;
  try {
    await apiFetch<{ ok: boolean }>(
      '/api/v1/auth/logout',
      { method: 'POST', body: JSON.stringify(body) },
      requireAuth,
    );
  } catch {
    /* still clear local session */
  }
  clearSession();
}

export async function me() {
  return apiFetch<{ user: AuthUser }>('/api/v1/auth/me');
}

export async function updateProfile(input: { displayName?: string; avatarUrl?: string | null }) {
  return apiFetch<{ user: AuthUser | null }>('/api/v1/auth/me', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function forgotPassword(email: string) {
  return apiFetch<{ ok: boolean; message?: string }>(
    '/api/v1/auth/forgot-password',
    { method: 'POST', body: JSON.stringify({ email: email.trim() }) },
    false,
  );
}

export async function resetPassword(token: string, password: string) {
  return apiFetch<{ ok: boolean; message?: string }>(
    '/api/v1/auth/reset-password',
    { method: 'POST', body: JSON.stringify({ token, password }) },
    false,
  );
}

export async function changePassword(currentPassword: string, newPassword: string) {
  return apiFetch<{ ok: boolean }>(
    '/api/v1/auth/change-password',
    { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) },
    true,
  );
}

/** Rate-limited public signature for Cloudinary direct upload (e.g. during signup). */
export async function getPublicCloudinarySignature() {
  return apiFetch<{
    cloudName: string;
    apiKey: string;
    timestamp: number;
    signature: string;
    folder: string;
  }>('/api/v1/public/cloudinary-upload-signature', { method: 'POST', body: '{}' }, false);
}

/** Authenticated Cloudinary signature (profile photo while logged in). */
export async function getCloudinarySignature() {
  return apiFetch<{
    cloudName: string;
    apiKey: string;
    timestamp: number;
    signature: string;
    folder: string;
  }>('/api/v1/media/cloudinary-signature', { method: 'POST', body: '{}' });
}

export async function createShortLink(input: {
  longUrl: string;
  customAlias?: string;
  expiresAt?: string;
}) {
  return apiFetch<{ shortUrl: string; shortCode: string; expiresAt: string | null }>(
    '/api/v1/shorten',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function getHealth() {
  return apiFetch<{
    overall: 'pass' | 'fail';
    checkedAt: string;
    checks: Array<{ name: string; status: 'pass' | 'fail'; latencyMs: number; error?: string }>;
  }>('/api/v1/health', undefined, false);
}

export async function listLinks(input?: {
  limit?: number;
  offset?: number;
  search?: string;
  sort?: 'recent' | 'clicks';
}) {
  const params = new URLSearchParams();
  if (input?.limit != null) params.set('limit', String(input.limit));
  if (input?.offset != null) params.set('offset', String(input.offset));
  if (input?.search) params.set('search', input.search);
  if (input?.sort) params.set('sort', input.sort);
  const query = params.toString();
  return apiFetch<{ total: number; items: LinkItem[] }>(`/api/v1/links${query ? `?${query}` : ''}`);
}

export async function getLinkStats(shortCode: string) {
  return apiFetch<{
    shortCode: string;
    clicks: number;
    daily: Array<{ day: string; clicks: number }>;
  }>(`/api/v1/stats/${encodeURIComponent(shortCode)}`);
}

export async function deleteLink(shortCode: string) {
  await apiFetch(`/api/v1/${encodeURIComponent(shortCode)}`, { method: 'DELETE' });
}

export async function getDashboardSummary() {
  return apiFetch<{
    totalLinks: number;
    activeLinks: number;
    expiredLinks: number;
    totalClicks: number;
    clicksToday: number;
  }>('/api/v1/dashboard/summary');
}

export async function getClicksTimeseries(days = 30) {
  return apiFetch<{ daily: Array<{ day: string; clicks: number }> }>(
    `/api/v1/analytics/timeseries?days=${days}`,
  );
}
