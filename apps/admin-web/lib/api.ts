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

export type AdminOverview = {
  users: number;
  usersToday: number;
  admins: number;
  totalLinks: number;
  activeLinks: number;
  disabledLinks: number;
  deletedLinks: number;
  expiredLinks: number;
  linksToday: number;
  totalClicks: number;
  clicksToday: number;
};
export type AdminUser = {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  emailVerified: boolean;
  createdAt: string;
  links: number;
};
export type AdminLink = {
  shortCode: string;
  longUrl: string;
  status: 'active' | 'disabled' | 'deleted';
  expiresAt: string | null;
  createdAt: string;
  owner: string | null;
  clicks: number;
};
export type LinkStatus = AdminLink['status'];
export type TopLink = { shortCode: string; clicks: number; longUrl: string; status: string };
export type AuditRow = {
  id: string;
  admin: string;
  action: string;
  target: string;
  detail: string | null;
  at: string;
};
export type BlockRule = {
  id: string;
  kind: 'domain' | 'url';
  value: string;
  regions: string[] | null;
  reason: string;
  createdBy: string;
  createdAt: string;
};
export type HealthReport = {
  overall: 'pass' | 'fail';
  checkedAt: string;
  checks: Array<{ name: string; status: 'pass' | 'fail'; latencyMs: number; error?: string }>;
};

const qs = (o: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const adminApi = {
  overview: () => apiFetch<AdminOverview>('/api/v1/admin/overview'),
  timeseries: (days = 14) =>
    apiFetch<{ daily: Array<{ day: string; clicks: number }> }>(
      `/api/v1/admin/timeseries${qs({ days })}`,
    ),
  topLinks: (limit = 8, days = 30) =>
    apiFetch<{ items: TopLink[] }>(`/api/v1/admin/top-links${qs({ limit, days })}`),
  users: (search: string, offset: number, limit = 15) =>
    apiFetch<{ total: number; items: AdminUser[] }>(
      `/api/v1/admin/users${qs({ search, offset, limit })}`,
    ),
  links: (search: string, status: string, offset: number, limit = 15) =>
    apiFetch<{ total: number; items: AdminLink[] }>(
      `/api/v1/admin/links${qs({ search, status, offset, limit })}`,
    ),
  setLinkStatus: (code: string, status: LinkStatus) =>
    apiFetch<{ ok: true }>(`/api/v1/admin/links/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  setUserAdmin: (id: string, isAdmin: boolean) =>
    apiFetch<{ ok: true }>(`/api/v1/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isAdmin }),
    }),
  blocklist: () => apiFetch<{ items: BlockRule[] }>('/api/v1/admin/blocklist'),
  addBlock: (b: { kind: string; value: string; regions: string; reason: string }) =>
    apiFetch<BlockRule>('/api/v1/admin/blocklist', { method: 'POST', body: JSON.stringify(b) }),
  removeBlock: (id: string) =>
    apiFetch<{ ok: true }>(`/api/v1/admin/blocklist/${id}/remove`, { method: 'POST' }),
  audit: (limit = 50) => apiFetch<{ items: AuditRow[] }>(`/api/v1/admin/audit${qs({ limit })}`),
  health: () => apiFetch<HealthReport>('/api/v1/health', undefined, false),
};
