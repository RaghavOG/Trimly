'use client'

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:8080'

export type AuthUser = {
  id: string
  email: string
}

export type LinkItem = {
  shortCode: string
  longUrl: string
  status: 'active' | 'disabled' | 'deleted'
  expiresAt: string | null
  createdAt: string
  clicks: number
}

function buildUrl(path: string) {
  return `${API_BASE.replace(/\/+$/, '')}${path}`
}

export function getToken() {
  if (typeof window === 'undefined') return ''
  return window.localStorage.getItem('trimly_access_token') ?? ''
}

export function setToken(token: string) {
  if (typeof window === 'undefined') return
  if (!token) {
    window.localStorage.removeItem('trimly_access_token')
    return
  }
  window.localStorage.setItem('trimly_access_token', token)
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function apiFetch<T>(path: string, init?: RequestInit, requireAuth = true): Promise<T> {
  const headers = new Headers(init?.headers ?? {})
  if (!headers.has('content-type') && init?.body) {
    headers.set('content-type', 'application/json')
  }
  if (requireAuth) {
    const token = getToken()
    if (token) headers.set('authorization', `Bearer ${token}`)
  }

  const resp = await fetch(buildUrl(path), { ...init, headers })
  const data = (await resp.json().catch(() => ({}))) as T & {
    error?: { message?: string }
    message?: string
  }
  if (!resp.ok) {
    const message = data?.error?.message ?? data?.message ?? `Request failed (${resp.status})`
    throw new ApiError(message, resp.status)
  }
  return data
}

export async function signup(email: string, password: string) {
  return apiFetch<{ accessToken: string; user: AuthUser }>(
    '/api/v1/auth/signup',
    { method: 'POST', body: JSON.stringify({ email, password }) },
    false
  )
}

export async function login(email: string, password: string) {
  return apiFetch<{ accessToken: string; user: AuthUser }>(
    '/api/v1/auth/login',
    { method: 'POST', body: JSON.stringify({ email, password }) },
    false
  )
}

export async function me() {
  return apiFetch<{ user: AuthUser }>('/api/v1/auth/me')
}

export async function createShortLink(input: {
  longUrl: string
  customAlias?: string
  expiresAt?: string
}) {
  return apiFetch<{ shortUrl: string; shortCode: string; expiresAt: string | null }>(
    '/api/v1/shorten',
    { method: 'POST', body: JSON.stringify(input) }
  )
}

export async function getHealth() {
  return apiFetch<{
    overall: 'pass' | 'fail'
    checkedAt: string
    checks: Array<{ name: string; status: 'pass' | 'fail'; latencyMs: number; error?: string }>
  }>('/api/v1/health', undefined, false)
}

export async function listLinks(input?: { limit?: number; offset?: number; search?: string }) {
  const params = new URLSearchParams()
  if (input?.limit != null) params.set('limit', String(input.limit))
  if (input?.offset != null) params.set('offset', String(input.offset))
  if (input?.search) params.set('search', input.search)
  const query = params.toString()
  return apiFetch<{ total: number; items: LinkItem[] }>(`/api/v1/links${query ? `?${query}` : ''}`)
}

export async function getLinkStats(shortCode: string) {
  return apiFetch<{ shortCode: string; clicks: number; daily: Array<{ day: string; clicks: number }> }>(
    `/api/v1/stats/${encodeURIComponent(shortCode)}`
  )
}

export async function deleteLink(shortCode: string) {
  await apiFetch(`/api/v1/${encodeURIComponent(shortCode)}`, { method: 'DELETE' })
}

export async function getDashboardSummary() {
  return apiFetch<{
    totalLinks: number
    activeLinks: number
    expiredLinks: number
    totalClicks: number
    clicksToday: number
  }>('/api/v1/dashboard/summary')
}

export async function getClicksTimeseries(days = 30) {
  return apiFetch<{ daily: Array<{ day: string; clicks: number }> }>(
    `/api/v1/analytics/timeseries?days=${days}`
  )
}
