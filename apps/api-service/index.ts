import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { URL } from 'node:url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { JwtPayload, SignOptions } from 'jsonwebtoken';
import { v2 as cloudinary } from 'cloudinary';
import { logger } from '@trimly/logger';
import {
  initDb,
  insertUrlMapping,
  disableUrlMappingForUser,
  pingDb,
  getClickStatsForUser,
  listLinksForUser,
  getDashboardSummaryForUser,
  getClicksTimeseriesForUser,
  createUser,
  findUserByEmail,
  findUserById,
  insertRefreshToken,
  findValidRefreshToken,
  revokeRefreshTokenByHash,
  revokeAllRefreshTokensForUser,
  updateUserProfile,
  upsertPasswordResetToken,
  takePasswordResetToken,
  updateUserPasswordHash,
  setUserAdminByEmail,
  leaseIdBlock,
  listBlockRules,
  addBlockRule,
  removeBlockRule,
  createBlocklist,
  isDeepLinkScheme,
  adminGetOverview,
  adminListUsers,
  adminSetUserAdmin,
  adminListLinks,
  adminSetLinkStatus,
  adminTopLinks,
  adminClicksTimeseries,
  adminWriteAudit,
  adminListAudit,
} from '@trimly/db';
import { setString, delKey, pingRedis, rateLimitAllow } from '@trimly/cache';
import { publishNotification } from '@trimly/queue/notifications';
import { pingKafka } from '@trimly/queue/health';
import { createCodec, createRangeAllocator, KEYSPACE } from '@trimly/shortcode';

const PORT = Number(process.env.PORT ?? '3001');
/** Secret that scrambles the counter -> code permutation. MUST be set (and never changed) in production. */
const SHORTCODE_SECRET = Number(process.env.SHORTCODE_SECRET ?? '123456789') >>> 0;
const SHORTCODE_BLOCK_SIZE = Math.max(1, Number(process.env.SHORTCODE_BLOCK_SIZE ?? '100000'));
const RATE_LIMIT_AUTH_PER_MIN = Number(process.env.RATE_LIMIT_AUTH_PER_MIN ?? '30');
const RATE_LIMIT_SHORTEN_PER_MIN = Number(process.env.RATE_LIMIT_SHORTEN_PER_MIN ?? '60');
const RATE_LIMIT_WINDOW_SEC = 60;
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:80';
const REDIRECT_READY_URL = process.env.REDIRECT_READY_URL ?? 'http://redirect-service:3002/readyz';
const ANALYTICS_READY_URL =
  process.env.ANALYTICS_READY_URL ?? 'http://analytics-service:3004/readyz';
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-insecure-jwt-secret';
if (
  process.env.NODE_ENV === 'production' &&
  (!process.env.JWT_SECRET ||
    /^dev-|change-me/.test(process.env.JWT_SECRET) ||
    !process.env.SHORTCODE_SECRET ||
    process.env.SHORTCODE_SECRET === '123456789')
) {
  throw new Error('Refusing to start in production with default JWT_SECRET / SHORTCODE_SECRET');
}
/** Short-lived access token (prefer JWT_ACCESS_EXPIRES_IN; JWT_EXPIRES_IN kept for backward compatibility). */
const JWT_ACCESS_EXPIRES_IN =
  process.env.JWT_ACCESS_EXPIRES_IN ?? process.env.JWT_EXPIRES_IN ?? '15m';
const REFRESH_TOKEN_PEPPER = process.env.REFRESH_TOKEN_PEPPER ?? JWT_SECRET;
const PASSWORD_RESET_PEPPER = process.env.PASSWORD_RESET_PEPPER ?? REFRESH_TOKEN_PEPPER;
const REFRESH_TOKEN_TTL_DAYS = Math.max(1, Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? '30'));
const PASSWORD_RESET_TTL_MIN = Math.max(15, Number(process.env.PASSWORD_RESET_TTL_MIN ?? '60'));
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? 'http://localhost:3000';
const ADMIN_WEB_ORIGIN = process.env.ADMIN_WEB_ORIGIN ?? 'http://localhost:3006';
const CORS_ORIGINS = (process.env.CORS_ORIGINS ?? `${CORS_ORIGIN},${ADMIN_WEB_ORIGIN}`)
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? process.env.TRIMLY_ADMIN_EMAILS ?? '')
  .split(',')
  .map((x) => x.trim().toLowerCase())
  .filter(Boolean);
const ADMIN_BOOTSTRAP_EMAIL = (
  process.env.ADMIN_BOOTSTRAP_EMAIL ??
  process.env.ADMIN_BOOTSTRAP_USER_EMAIL ??
  ''
).trim();
/** Public web app origin for password-reset links (defaults to CORS_ORIGIN). */
const WEB_APP_URL = (process.env.WEB_URL ?? process.env.TRIMLY_WEB_URL ?? CORS_ORIGIN).replace(
  /\/+$/,
  '',
);
const CLOUDINARY_CLOUD_NAME = (
  process.env.CLOUDINARY_NAME ??
  process.env.CLOUDINARY_CLOUD_NAME ??
  ''
).trim();
const CLOUDINARY_API_KEY = (process.env.CLOUDINARY_API_KEY ?? '').trim();
const CLOUDINARY_API_SECRET = (process.env.CLOUDINARY_API_SECRET ?? '').trim();
const CLOUDINARY_UPLOAD_FOLDER = process.env.CLOUDINARY_UPLOAD_FOLDER ?? 'trimly/avatars';
const DISPLAY_NAME_MAX = 120;

const SHORTCODE_RE = /^[A-Za-z0-9_-]{1,32}$/;
const RESERVED_ALIASES = new Set([
  'api',
  'health',
  'healthz',
  'ready',
  'readyz',
  'app',
  'health-ui',
  'links',
  'auth',
  'admin',
  'stats',
  'dashboard',
  'analytics',
  'media',
  'public',
  'favicon',
  'robots',
]);
const MAX_JSON_BODY_BYTES = 1_048_576; // 1 MiB

const shortCodec = createCodec(SHORTCODE_SECRET);
const shortCodeAllocator = createRangeAllocator(async (size) => {
  const r = await leaseIdBlock('short_code', size);
  if (r.end > KEYSPACE) throw new Error('short code keyspace exhausted (62^7); move to 8 chars');
  return r;
}, SHORTCODE_BLOCK_SIZE);

async function getNewShortCode(): Promise<string> {
  return shortCodec.encode(await shortCodeAllocator.nextCounter());
}

function getClientIp(req: http.IncomingMessage): string {
  // nginx sets X-Real-IP to the real peer; the first X-Forwarded-For hop is client-controlled.
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real.length) return real.trim();
  return req.socket.remoteAddress ?? 'unknown';
}

function getCorsHeaders(req: http.IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  const normalized = typeof origin === 'string' ? origin.replace(/\/+$/, '').toLowerCase() : '';
  const matched = CORS_ORIGINS.find((x) => x.replace(/\/+$/, '').toLowerCase() === normalized);
  const allowedOrigin =
    typeof origin === 'string' && matched ? origin : (CORS_ORIGINS[0] ?? CORS_ORIGIN);
  return {
    'access-control-allow-origin': allowedOrigin,
    'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization',
    'access-control-allow-credentials': 'true',
    vary: 'Origin',
  };
}

function sendJson(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  statusCode: number,
  obj: unknown,
) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    ...getCorsHeaders(req),
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  statusCode: number,
  text: string,
) {
  res.writeHead(statusCode, {
    ...getCorsHeaders(req),
    'content-type': 'text/plain; charset=utf-8',
  });
  res.end(text);
}

function sendHtml(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  statusCode: number,
  html: string,
) {
  res.writeHead(statusCode, {
    ...getCorsHeaders(req),
    'content-type': 'text/html; charset=utf-8',
  });
  res.end(html);
}

function getBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice('Bearer '.length).trim();
    if (token) return token;
  }
  return null;
}

type AuthUser = { userId: string; email: string };

function issueAccessToken(user: AuthUser) {
  const options: SignOptions = {
    expiresIn: JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(
    {
      sub: user.userId,
      email: user.email,
    },
    JWT_SECRET,
    options,
  );
}

function hashRefreshToken(raw: string): string {
  return createHash('sha256')
    .update(REFRESH_TOKEN_PEPPER + raw)
    .digest('hex');
}

function hashPasswordResetToken(raw: string): string {
  return createHash('sha256')
    .update(PASSWORD_RESET_PEPPER + raw)
    .digest('hex');
}

function generateRefreshTokenRaw(): string {
  return randomBytes(48).toString('base64url');
}

async function issueRefreshToken(userId: string): Promise<string> {
  const raw = generateRefreshTokenRaw();
  const tokenHash = hashRefreshToken(raw);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  await insertRefreshToken({ userId, tokenHash, expiresAt });
  return raw;
}

async function issueTokenPair(
  user: AuthUser,
): Promise<{ accessToken: string; refreshToken: string }> {
  const accessToken = issueAccessToken(user);
  const refreshToken = await issueRefreshToken(user.userId);
  return { accessToken, refreshToken };
}

function isHttpsUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function requireAuth(
  req: http.IncomingMessage,
): { ok: true; user: AuthUser } | { ok: false; statusCode: number; message: string } {
  const token = getBearerToken(req);
  if (!token) return { ok: false, statusCode: 401, message: 'missing bearer token' };
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (typeof decoded === 'string') {
      return { ok: false, statusCode: 401, message: 'invalid token payload' };
    }
    const payload = decoded as JwtPayload & { email?: string };
    const userId = String(payload.sub ?? '');
    const email = String(payload.email ?? '');
    if (!userId || !email) {
      return { ok: false, statusCode: 401, message: 'invalid token payload' };
    }
    return { ok: true, user: { userId, email } };
  } catch {
    return { ok: false, statusCode: 401, message: 'invalid or expired token' };
  }
}

/** ADMIN_EMAILS only seeds the first admin(s); after that the database flag is the single source of truth. */
function isAdminEmail(email: string): boolean {
  const e = email.trim().toLowerCase();
  return ADMIN_EMAILS.length > 0 && ADMIN_EMAILS.includes(e);
}

async function requireAdmin(
  req: http.IncomingMessage,
): Promise<{ ok: true; user: AuthUser } | { ok: false; statusCode: number; message: string }> {
  const auth = requireAuth(req);
  if (!auth.ok) return auth;
  const user = await findUserByEmail(auth.user.email);
  if (!user?.isAdmin) {
    return { ok: false, statusCode: 403, message: 'admin access required' };
  }
  return auth;
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk: Buffer | string) => {
      size += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
      if (size > MAX_JSON_BODY_BYTES) {
        req.destroy();
        reject(new Error('payload_too_large'));
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      try {
        if (!raw.trim().length) return resolve({});
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

const BLOCKED_HOSTS = new Set(
  (process.env.BLOCKED_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
);

function isPrivateHost(h: string): boolean {
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.internal') ||
    h.endsWith('.local')
  )
    return true;
  if (h === '[::1]' || h.startsWith('[fc') || h.startsWith('[fd') || h.startsWith('[fe80'))
    return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

const blocklist = createBlocklist();

async function parseLongUrl(longUrl: string) {
  if (longUrl.length > 2048) throw new Error('too_long');
  const u = new URL(longUrl);
  const isWeb = u.protocol === 'http:' || u.protocol === 'https:';
  if (!isWeb) {
    // App deep link (myapp://item/42): allowed unless the scheme can run script or read local files.
    if (!isDeepLinkScheme(u.protocol)) throw new Error('invalid_scheme');
    return u.toString();
  }
  if (u.username || u.password) throw new Error('credentials_in_url');
  const host = u.hostname.toLowerCase();
  if (host.length === 0) throw new Error('invalid_host');
  if (process.env.NODE_ENV === 'production' && isPrivateHost(host)) throw new Error('private_host');
  if (BLOCKED_HOSTS.has(host) || [...BLOCKED_HOSTS].some((b) => host.endsWith(`.${b}`)))
    throw new Error('blocked_host');
  // Never let a short link point back at the shortener itself (redirect loops / chaining).
  try {
    const own = new URL(BASE_URL).hostname.toLowerCase();
    if (host === own && own !== 'localhost') throw new Error('self_redirect');
  } catch (e) {
    if (e instanceof Error && e.message === 'self_redirect') throw e;
  }
  const hit = blocklist.check(u.toString());
  if (hit) throw new Error('blocked_url');
  return u.toString();
}

type HealthStatus = 'pass' | 'fail';

async function checkDependency(name: string, fn: () => Promise<void>) {
  const start = Date.now();
  try {
    await fn();
    return { name, status: 'pass' as HealthStatus, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      name,
      status: 'fail' as HealthStatus,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkHttpReady(name: string, endpoint: string) {
  return checkDependency(name, async () => {
    const resp = await fetch(endpoint);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  });
}

async function getFullHealthReport() {
  const checks = await Promise.all([
    checkDependency('postgres', async () => {
      await pingDb();
    }),
    checkDependency('redis', async () => {
      await pingRedis();
    }),
    checkHttpReady('redirect-service', REDIRECT_READY_URL),
    checkHttpReady('analytics-service', ANALYTICS_READY_URL),
  ]);

  const overall = checks.every((c) => c.status === 'pass') ? 'pass' : 'fail';
  return {
    service: 'api-service',
    overall,
    checkedAt: new Date().toISOString(),
    checks,
  };
}

function healthPageHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Trimly Health</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 24px; background: #0f172a; color: #e2e8f0; }
    h1 { margin: 0 0 12px; font-size: 24px; }
    p { color: #94a3b8; }
    button { background: #2563eb; color: white; border: 0; padding: 10px 14px; border-radius: 8px; cursor: pointer; }
    button:disabled { opacity: .7; cursor: wait; }
    .meta { margin-top: 12px; color: #93c5fd; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; background: #111827; border-radius: 8px; overflow: hidden; }
    th, td { text-align: left; padding: 10px; border-bottom: 1px solid #1f2937; }
    th { background: #1e293b; }
    .pass { color: #22c55e; font-weight: 700; }
    .fail { color: #ef4444; font-weight: 700; }
    code { color: #93c5fd; }
  </style>
</head>
<body>
  <h1>Trimly Health Dashboard</h1>
  <p>Use this page to check DB, Redis, and all core services from one place.</p>
  <button id="runBtn">Run Health Check</button>
  <div id="summary" class="meta">No checks run yet.</div>
  <table id="results" style="display:none;">
    <thead>
      <tr><th>Component</th><th>Status</th><th>Latency (ms)</th><th>Error</th></tr>
    </thead>
    <tbody></tbody>
  </table>

  <script>
    const btn = document.getElementById('runBtn');
    const summary = document.getElementById('summary');
    const table = document.getElementById('results');
    const tbody = table.querySelector('tbody');

    async function run() {
      btn.disabled = true;
      summary.textContent = 'Checking...';
      tbody.innerHTML = '';
      try {
        const resp = await fetch('/api/v1/health');
        const data = await resp.json();
        const checks = Array.isArray(data.checks) ? data.checks : [];
        for (const c of checks) {
          const tr = document.createElement('tr');
          const statusClass = c.status === 'pass' ? 'pass' : 'fail';
          tr.innerHTML = '<td>' + c.name + '</td>' +
            '<td class="' + statusClass + '">' + c.status.toUpperCase() + '</td>' +
            '<td>' + (c.latencyMs ?? '-') + '</td>' +
            '<td><code>' + (c.error ?? '-') + '</code></td>';
          tbody.appendChild(tr);
        }
        table.style.display = '';
        summary.textContent = 'Overall: ' + String(data.overall).toUpperCase() + ' | Checked: ' + data.checkedAt;
      } catch (err) {
        summary.textContent = 'Health check failed to run: ' + (err?.message || String(err));
      } finally {
        btn.disabled = false;
      }
    }

    btn.addEventListener('click', run);
  </script>
</body>
</html>`;
}

function appPageHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Trimly App</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 24px; background: #0b1020; color: #e2e8f0; }
    h1 { margin: 0 0 14px; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 10px; padding: 14px; margin-bottom: 12px; max-width: 760px; }
    label { display: block; margin-bottom: 6px; color: #93c5fd; }
    input { width: 100%; padding: 9px; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #e2e8f0; margin-bottom: 10px; }
    button { background: #2563eb; color: #fff; border: 0; border-radius: 8px; padding: 8px 12px; cursor: pointer; }
    .row { display: flex; gap: 8px; align-items: center; }
    .muted { color: #94a3b8; }
    code { color: #93c5fd; }
  </style>
</head>
<body>
  <h1>Trimly Frontend</h1>
  <p class="muted">Create short URL, open redirect, fetch stats, and run health checks.</p>

  <div class="card">
    <label>Email</label>
    <input id="email" placeholder="you@example.com" />
    <label>Password</label>
    <input id="password" type="password" placeholder="at least 8 chars" />
    <div class="row">
      <button id="signupBtn">Sign Up</button>
      <button id="loginBtn">Login</button>
      <button id="meBtn">Who Am I</button>
    </div>
    <p id="authResult" class="muted"></p>
  </div>

  <div class="card">
    <label>Long URL</label>
    <input id="longUrl" value="https://example.com" />
    <label>Custom Alias (optional)</label>
    <input id="customAlias" placeholder="my-link" />
    <div class="row">
      <button id="shortenBtn">Create Short URL</button>
      <button id="openBtn">Open Redirect</button>
      <button id="statsBtn">Get Stats</button>
      <button id="healthBtn">Run Health</button>
    </div>
    <p id="result" class="muted"></p>
  </div>

  <script>
    let latestShortCode = "";
    const email = document.getElementById("email");
    const password = document.getElementById("password");
    const authResult = document.getElementById("authResult");
    const longUrl = document.getElementById("longUrl");
    const customAlias = document.getElementById("customAlias");
    const result = document.getElementById("result");
    let accessToken = localStorage.getItem("trimly_access_token") || "";

    function headers() {
      const h = { "content-type": "application/json" };
      if (accessToken) h["authorization"] = "Bearer " + accessToken;
      return h;
    }

    async function authCall(path) {
      const resp = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: email.value.trim(),
          password: password.value,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        authResult.textContent = "Auth failed: " + JSON.stringify(data);
        return;
      }
      accessToken = data.accessToken || "";
      if (accessToken) localStorage.setItem("trimly_access_token", accessToken);
      authResult.textContent = "Logged in as " + (data.user?.email || "unknown");
    }

    document.getElementById("signupBtn").addEventListener("click", async () => authCall("/api/v1/auth/signup"));
    document.getElementById("loginBtn").addEventListener("click", async () => authCall("/api/v1/auth/login"));
    document.getElementById("meBtn").addEventListener("click", async () => {
      const resp = await fetch("/api/v1/auth/me", { headers: headers() });
      const data = await resp.json().catch(() => ({}));
      authResult.textContent = "Me: " + JSON.stringify(data);
    });

    document.getElementById("shortenBtn").addEventListener("click", async () => {
      const body = { longUrl: longUrl.value.trim() };
      const alias = customAlias.value.trim();
      if (alias) body.customAlias = alias;
      const resp = await fetch("/api/v1/shorten", { method: "POST", headers: headers(), body: JSON.stringify(body) });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        result.textContent = "Create failed: " + JSON.stringify(data);
        return;
      }
      latestShortCode = data.shortCode;
      result.innerHTML = "Created: <code>" + data.shortCode + "</code> | URL: <code>" + data.shortUrl + "</code>";
    });

    document.getElementById("openBtn").addEventListener("click", () => {
      if (!latestShortCode) return (result.textContent = "Create a short link first.");
      window.open("/" + latestShortCode, "_blank");
    });

    document.getElementById("statsBtn").addEventListener("click", async () => {
      if (!latestShortCode) return (result.textContent = "Create a short link first.");
      const resp = await fetch("/api/v1/stats/" + latestShortCode, { headers: headers() });
      const data = await resp.json().catch(() => ({}));
      result.textContent = "Stats: " + JSON.stringify(data);
    });

    document.getElementById("healthBtn").addEventListener("click", async () => {
      const resp = await fetch("/api/v1/health");
      const data = await resp.json().catch(() => ({}));
      result.textContent = "Health: " + JSON.stringify(data);
    });
  </script>
</body>
</html>`;
}

await initDb();
await blocklist.refresh().catch(() => {});
blocklist.start();
for (const seed of new Set(
  [ADMIN_BOOTSTRAP_EMAIL.toLowerCase(), ...ADMIN_EMAILS].filter(Boolean),
)) {
  await setUserAdminByEmail(seed, true).catch((err) => {
    logger.warn('admin bootstrap failed', {
      err: err instanceof Error ? err.message : String(err),
    });
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, getCorsHeaders(req));
      res.end();
      return;
    }

    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendText(req, res, 200, 'ok');
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(req, res, 200, { status: 'ok', service: 'api-service' });
    }

    if (req.method === 'GET' && url.pathname === '/ready') {
      const checks: Record<string, boolean> = { postgres: false, redis: false };
      const errors: Record<string, string> = {};
      try {
        await pingDb();
        checks.postgres = true;
      } catch (e) {
        errors.postgres = e instanceof Error ? e.message : String(e);
      }
      try {
        await pingRedis();
        checks.redis = true;
      } catch (e) {
        errors.redis = e instanceof Error ? e.message : String(e);
      }
      const kafkaResult = await pingKafka();
      let kafkaOk = true;
      if (!kafkaResult.skipped) {
        checks.kafka = kafkaResult.ok;
        kafkaOk = kafkaResult.ok;
        if (!kafkaResult.ok && kafkaResult.error) {
          errors.kafka = kafkaResult.error;
        }
      }
      const ok = Boolean(checks.postgres && checks.redis && kafkaOk);
      return sendJson(req, res, ok ? 200 : 503, {
        status: ok ? 'ok' : 'fail',
        service: 'api-service',
        checks,
        ...(Object.keys(errors).length ? { errors } : {}),
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/public/cloudinary-upload-signature') {
      const ip = getClientIp(req);
      const rl = await rateLimitAllow(`rate:public_upload:${ip}`, 20, RATE_LIMIT_WINDOW_SEC);
      if (!rl.allowed) {
        return sendJson(req, res, 429, {
          error: {
            code: 'RATE_LIMIT',
            message: 'Too many upload signature requests. Try again later.',
          },
        });
      }
      if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
        return sendJson(req, res, 503, {
          error: { code: 'NOT_CONFIGURED', message: 'Cloudinary is not configured on the server' },
        });
      }
      cloudinary.config({
        cloud_name: CLOUDINARY_CLOUD_NAME,
        api_key: CLOUDINARY_API_KEY,
        api_secret: CLOUDINARY_API_SECRET,
      });
      const timestamp = Math.round(Date.now() / 1000);
      const paramsToSign = { timestamp, folder: CLOUDINARY_UPLOAD_FOLDER };
      const signature = cloudinary.utils.api_sign_request(paramsToSign, CLOUDINARY_API_SECRET);
      return sendJson(req, res, 200, {
        cloudName: CLOUDINARY_CLOUD_NAME,
        apiKey: CLOUDINARY_API_KEY,
        timestamp,
        signature,
        folder: CLOUDINARY_UPLOAD_FOLDER,
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/auth/signup') {
      const ip = getClientIp(req);
      const rl = await rateLimitAllow(
        `rate:auth:${ip}`,
        RATE_LIMIT_AUTH_PER_MIN,
        RATE_LIMIT_WINDOW_SEC,
      );
      if (!rl.allowed) {
        return sendJson(req, res, 429, {
          error: { code: 'RATE_LIMIT', message: 'Too many signup attempts. Try again later.' },
        });
      }
      const body = (await readJson(req)) as {
        email?: string;
        password?: string;
        displayName?: string;
        avatarUrl?: string | null;
      };
      const email = body.email?.trim().toLowerCase() ?? '';
      const password = body.password ?? '';
      const displayName = (body.displayName ?? '').trim();
      if (!email || !email.includes('@')) {
        return sendJson(req, res, 400, {
          error: { code: 'VALIDATION_ERROR', message: 'invalid email' },
        });
      }
      if (password.length < 8) {
        return sendJson(req, res, 400, {
          error: { code: 'VALIDATION_ERROR', message: 'password too short' },
        });
      }
      if (!displayName || displayName.length > DISPLAY_NAME_MAX) {
        return sendJson(req, res, 400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'displayName is required (max 120 characters)',
          },
        });
      }
      let avatarUrl: string | null = null;
      if (body.avatarUrl != null && String(body.avatarUrl).trim() !== '') {
        const au = String(body.avatarUrl).trim();
        if (!isHttpsUrl(au)) {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'avatarUrl must be an https URL' },
          });
        }
        avatarUrl = au;
      }
      const existing = await findUserByEmail(email);
      if (existing) {
        return sendJson(req, res, 409, {
          error: { code: 'CONFLICT', message: 'email already registered' },
        });
      }
      const passwordHash = await bcrypt.hash(password, 10);
      const user = await createUser({ email, passwordHash, displayName, avatarUrl });
      if (isAdminEmail(email) || email === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
        await setUserAdminByEmail(email, true).catch(() => {});
      }
      const tokens = await issueTokenPair({ userId: user.id, email: user.email });
      const profile = await findUserById(user.id);
      await publishNotification({
        type: 'welcome',
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
      });
      return sendJson(req, res, 201, {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        user: profile,
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/auth/login') {
      const ip = getClientIp(req);
      const rl = await rateLimitAllow(
        `rate:auth:${ip}`,
        RATE_LIMIT_AUTH_PER_MIN,
        RATE_LIMIT_WINDOW_SEC,
      );
      if (!rl.allowed) {
        return sendJson(req, res, 429, {
          error: { code: 'RATE_LIMIT', message: 'Too many login attempts. Try again later.' },
        });
      }
      const body = (await readJson(req)) as { email?: string; password?: string };
      const email = body.email?.trim().toLowerCase() ?? '';
      const password = body.password ?? '';
      const user = await findUserByEmail(email);
      if (!user) {
        return sendJson(req, res, 401, {
          error: { code: 'AUTH_ERROR', message: 'invalid credentials' },
        });
      }
      const ok = await bcrypt.compare(password, user.passwordHash);
      if (!ok) {
        return sendJson(req, res, 401, {
          error: { code: 'AUTH_ERROR', message: 'invalid credentials' },
        });
      }
      const tokens = await issueTokenPair({ userId: user.id, email: user.email });
      const profile = await findUserById(user.id);
      return sendJson(req, res, 200, {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        user: profile,
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/auth/refresh') {
      const body = (await readJson(req)) as { refreshToken?: string };
      const raw = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : '';
      if (!raw) {
        return sendJson(req, res, 400, {
          error: { code: 'VALIDATION_ERROR', message: 'refreshToken required' },
        });
      }
      const h = hashRefreshToken(raw);
      const row = await findValidRefreshToken(h);
      if (!row) {
        return sendJson(req, res, 401, {
          error: { code: 'AUTH_ERROR', message: 'invalid refresh token' },
        });
      }
      const profile = await findUserById(row.userId);
      if (!profile) {
        return sendJson(req, res, 401, {
          error: { code: 'AUTH_ERROR', message: 'user not found' },
        });
      }
      const accessToken = issueAccessToken({ userId: profile.id, email: profile.email });
      const newRefresh = await issueRefreshToken(profile.id);
      await revokeRefreshTokenByHash(h);
      return sendJson(req, res, 200, {
        accessToken,
        refreshToken: newRefresh,
        user: profile,
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/auth/forgot-password') {
      const ip = getClientIp(req);
      const rl = await rateLimitAllow(`rate:forgot:${ip}`, 10, RATE_LIMIT_WINDOW_SEC);
      if (!rl.allowed) {
        return sendJson(req, res, 429, {
          error: { code: 'RATE_LIMIT', message: 'Too many attempts. Try again later.' },
        });
      }
      const body = (await readJson(req)) as { email?: string };
      const email = body.email?.trim().toLowerCase() ?? '';
      if (!email.includes('@')) {
        return sendJson(req, res, 200, {
          ok: true,
          message: 'If an account exists for this email, we sent reset instructions.',
        });
      }
      const user = await findUserByEmail(email);
      if (user) {
        const raw = randomBytes(32).toString('base64url');
        const tokenHash = hashPasswordResetToken(raw);
        const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MIN * 60_000);
        await upsertPasswordResetToken({ userId: user.id, tokenHash, expiresAt });
        const resetUrl = `${WEB_APP_URL}/reset-password?token=${encodeURIComponent(raw)}`;
        await publishNotification({
          type: 'password_reset',
          userId: user.id,
          email: user.email,
          displayName: user.displayName,
          metadata: { resetUrl },
        });
      }
      return sendJson(req, res, 200, {
        ok: true,
        message: 'If an account exists for this email, we sent reset instructions.',
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/auth/reset-password') {
      const body = (await readJson(req)) as { token?: string; password?: string };
      const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
      const password = body.password ?? '';
      if (!rawToken || password.length < 8) {
        return sendJson(req, res, 400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'valid token and password (8+ chars) required',
          },
        });
      }
      const h = hashPasswordResetToken(rawToken);
      const userId = await takePasswordResetToken(h);
      if (!userId) {
        return sendJson(req, res, 400, {
          error: { code: 'INVALID_TOKEN', message: 'invalid or expired reset link' },
        });
      }
      const passwordHash = await bcrypt.hash(password, 10);
      await updateUserPasswordHash(userId, passwordHash);
      await revokeAllRefreshTokensForUser(userId);
      const profile = await findUserById(userId);
      if (profile) {
        await publishNotification({
          type: 'password_changed',
          userId,
          email: profile.email,
          displayName: profile.displayName,
          metadata: { reason: 'reset' },
        });
      }
      return sendJson(req, res, 200, {
        ok: true,
        message: 'Password updated. Sign in with your new password.',
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/auth/change-password') {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });
      const body = (await readJson(req)) as { currentPassword?: string; newPassword?: string };
      const currentPassword = body.currentPassword ?? '';
      const newPassword = body.newPassword ?? '';
      if (!currentPassword || newPassword.length < 8) {
        return sendJson(req, res, 400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'current password and new password (8+ chars) required',
          },
        });
      }
      const user = await findUserByEmail(auth.user.email);
      if (!user) {
        return sendJson(req, res, 401, {
          error: { code: 'AUTH_ERROR', message: 'user not found' },
        });
      }
      const pwdOk = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!pwdOk) {
        return sendJson(req, res, 401, {
          error: { code: 'AUTH_ERROR', message: 'current password is incorrect' },
        });
      }
      const passwordHash = await bcrypt.hash(newPassword, 10);
      await updateUserPasswordHash(user.id, passwordHash);
      await revokeAllRefreshTokensForUser(user.id);
      const profile = await findUserById(user.id);
      if (profile) {
        await publishNotification({
          type: 'password_changed',
          userId: user.id,
          email: profile.email,
          displayName: profile.displayName,
          metadata: { reason: 'change' },
        });
      }
      return sendJson(req, res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/auth/logout') {
      const body = (await readJson(req)) as { refreshToken?: string; allSessions?: boolean };
      if (body.allSessions === true) {
        const auth = requireAuth(req);
        if (!auth.ok) {
          return sendJson(req, res, auth.statusCode, {
            error: { code: 'AUTH_ERROR', message: auth.message },
          });
        }
        await revokeAllRefreshTokensForUser(auth.user.userId);
        return sendJson(req, res, 200, { ok: true });
      }
      const raw = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : '';
      if (!raw) {
        return sendJson(req, res, 400, {
          error: { code: 'VALIDATION_ERROR', message: 'refreshToken or allSessions required' },
        });
      }
      await revokeRefreshTokenByHash(hashRefreshToken(raw));
      return sendJson(req, res, 200, { ok: true });
    }

    if (req.method === 'PATCH' && url.pathname === '/api/v1/auth/me') {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });
      const body = (await readJson(req)) as { displayName?: string; avatarUrl?: string | null };
      const updates: { displayName?: string; avatarUrl?: string | null } = {};
      if (body.displayName !== undefined) {
        const dn = String(body.displayName).trim();
        if (!dn || dn.length > DISPLAY_NAME_MAX) {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'invalid displayName' },
          });
        }
        updates.displayName = dn;
      }
      if (body.avatarUrl !== undefined) {
        if (body.avatarUrl === null || body.avatarUrl === '') {
          updates.avatarUrl = null;
        } else if (isHttpsUrl(String(body.avatarUrl))) {
          updates.avatarUrl = String(body.avatarUrl).trim();
        } else {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'avatarUrl must be https' },
          });
        }
      }
      if (Object.keys(updates).length === 0) {
        const u = await findUserById(auth.user.userId);
        return sendJson(req, res, 200, { user: u });
      }
      const updated = await updateUserProfile(auth.user.userId, updates);
      return sendJson(req, res, 200, { user: updated });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/media/cloudinary-signature') {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });
      if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
        return sendJson(req, res, 503, {
          error: { code: 'NOT_CONFIGURED', message: 'Cloudinary is not configured on the server' },
        });
      }
      cloudinary.config({
        cloud_name: CLOUDINARY_CLOUD_NAME,
        api_key: CLOUDINARY_API_KEY,
        api_secret: CLOUDINARY_API_SECRET,
      });
      const timestamp = Math.round(Date.now() / 1000);
      const paramsToSign = { timestamp, folder: CLOUDINARY_UPLOAD_FOLDER };
      const signature = cloudinary.utils.api_sign_request(paramsToSign, CLOUDINARY_API_SECRET);
      return sendJson(req, res, 200, {
        cloudName: CLOUDINARY_CLOUD_NAME,
        apiKey: CLOUDINARY_API_KEY,
        timestamp,
        signature,
        folder: CLOUDINARY_UPLOAD_FOLDER,
      });
    }

    if (req.method === 'GET' && url.pathname === '/api/v1/auth/me') {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });
      const user = await findUserById(auth.user.userId);
      if (!user)
        return sendJson(req, res, 401, {
          error: { code: 'AUTH_ERROR', message: 'user not found' },
        });
      return sendJson(req, res, 200, { user });
    }

    if (req.method === 'GET' && url.pathname === '/api/v1/admin/me') {
      const admin = await requireAdmin(req);
      if (!admin.ok) {
        return sendJson(req, res, admin.statusCode, {
          error: { code: 'AUTH_ERROR', message: admin.message },
        });
      }
      const user = await findUserById(admin.user.userId);
      if (!user)
        return sendJson(req, res, 401, {
          error: { code: 'AUTH_ERROR', message: 'user not found' },
        });
      return sendJson(req, res, 200, { user, role: 'admin' });
    }

    if (url.pathname.startsWith('/api/v1/admin/') && url.pathname !== '/api/v1/admin/me') {
      const admin = await requireAdmin(req);
      if (!admin.ok) {
        return sendJson(req, res, admin.statusCode, {
          error: { code: 'AUTH_ERROR', message: admin.message },
        });
      }
      const num = (k: string, d: number) => {
        const v = Number(url.searchParams.get(k) ?? d);
        return Number.isFinite(v) ? v : d;
      };

      if (req.method === 'GET' && url.pathname === '/api/v1/admin/overview') {
        return sendJson(req, res, 200, await adminGetOverview());
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/admin/users') {
        return sendJson(
          req,
          res,
          200,
          await adminListUsers({
            search: url.searchParams.get('search') ?? '',
            limit: num('limit', 25),
            offset: num('offset', 0),
          }),
        );
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/admin/links') {
        return sendJson(
          req,
          res,
          200,
          await adminListLinks({
            search: url.searchParams.get('search') ?? '',
            status: url.searchParams.get('status') ?? '',
            limit: num('limit', 25),
            offset: num('offset', 0),
          }),
        );
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/admin/top-links') {
        return sendJson(req, res, 200, {
          items: await adminTopLinks(num('limit', 10), num('days', 30)),
        });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/admin/timeseries') {
        return sendJson(req, res, 200, { daily: await adminClicksTimeseries(num('days', 14)) });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/admin/blocklist') {
        return sendJson(req, res, 200, { items: await listBlockRules() });
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/admin/blocklist') {
        const b = (await readJson(req)) as {
          kind?: string;
          value?: string;
          regions?: string[] | string;
          reason?: string;
        };
        const kind = b.kind === 'url' ? 'url' : b.kind === 'domain' ? 'domain' : null;
        let value = String(b.value ?? '')
          .trim()
          .toLowerCase();
        if (kind === 'domain')
          value = value
            .replace(/^https?:\/\//, '')
            .replace(/\/.*$/, '')
            .replace(/^www\./, '');
        if (!kind || value.length < 3 || value.length > 2048) {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'kind (domain|url) and value required' },
          });
        }
        const regionList = (
          Array.isArray(b.regions) ? b.regions : String(b.regions ?? '').split(',')
        )
          .map((r) => String(r).trim().toUpperCase())
          .filter(Boolean);
        if (regionList.some((r) => !/^[A-Z]{2}$/.test(r))) {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'regions must be 2-letter country codes' },
          });
        }
        const rule = await addBlockRule({
          kind,
          value,
          regions: regionList.length ? regionList : null,
          reason: String(b.reason ?? '').slice(0, 300),
          createdBy: admin.user.email,
        });
        await blocklist.refresh().catch(() => {});
        await adminWriteAudit(admin.user.email, 'blocklist.add', `${kind}:${value}`);
        return sendJson(req, res, 201, rule);
      }
      const blockDel = /^\/api\/v1\/admin\/blocklist\/(\d{1,18})\/remove$/.exec(url.pathname);
      if (req.method === 'POST' && blockDel) {
        const removed = await removeBlockRule(blockDel[1]!);
        if (!removed) {
          return sendJson(req, res, 404, {
            error: { code: 'NOT_FOUND', message: 'rule not found' },
          });
        }
        await blocklist.refresh().catch(() => {});
        await adminWriteAudit(
          admin.user.email,
          'blocklist.remove',
          `${removed.kind}:${removed.value}`,
        );
        return sendJson(req, res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/admin/audit') {
        return sendJson(req, res, 200, { items: await adminListAudit(num('limit', 50)) });
      }

      // PATCH /api/v1/admin/links/:code  { status: "active" | "disabled" | "deleted" }
      const linkMatch = /^\/api\/v1\/admin\/links\/([A-Za-z0-9_-]{1,32})$/.exec(url.pathname);
      if (req.method === 'PATCH' && linkMatch) {
        const code = linkMatch[1]!;
        const body = (await readJson(req)) as { status?: string };
        if (!body.status || !['active', 'disabled', 'deleted'].includes(body.status)) {
          return sendJson(req, res, 400, {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'status must be active, disabled or deleted',
            },
          });
        }
        const ok = await adminSetLinkStatus(code, body.status as 'active' | 'disabled' | 'deleted');
        if (!ok) {
          return sendJson(req, res, 404, {
            error: { code: 'NOT_FOUND', message: 'link not found' },
          });
        }
        // Any status change invalidates the cache; the redirect service re-validates against Postgres.
        await delKey(`url:${code}`).catch(() => {});
        await adminWriteAudit(admin.user.email, `link.${body.status}`, code);
        return sendJson(req, res, 200, { ok: true, shortCode: code, status: body.status });
      }

      // PATCH /api/v1/admin/users/:id  { isAdmin: boolean }
      const userMatch = /^\/api\/v1\/admin\/users\/(\d{1,18})$/.exec(url.pathname);
      if (req.method === 'PATCH' && userMatch) {
        const id = userMatch[1]!;
        const body = (await readJson(req)) as { isAdmin?: boolean };
        if (typeof body.isAdmin !== 'boolean') {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'isAdmin (boolean) required' },
          });
        }
        if (id === admin.user.userId && body.isAdmin === false) {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'you cannot remove your own admin access' },
          });
        }
        const target = await adminSetUserAdmin(id, body.isAdmin);
        if (!target) {
          return sendJson(req, res, 404, {
            error: { code: 'NOT_FOUND', message: 'user not found' },
          });
        }
        await adminWriteAudit(
          admin.user.email,
          body.isAdmin ? 'user.promote' : 'user.demote',
          target.email,
        );
        return sendJson(req, res, 200, { ok: true });
      }
      return sendJson(req, res, 404, {
        error: { code: 'NOT_FOUND', message: 'unknown admin route' },
      });
    }

    if (req.method === 'GET' && url.pathname === '/api/v1/links') {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });
      const limit = Number(url.searchParams.get('limit') ?? '20');
      const offset = Number(url.searchParams.get('offset') ?? '0');
      const search = url.searchParams.get('search') ?? '';
      const data = await listLinksForUser({
        userId: auth.user.userId,
        limit: Number.isNaN(limit) ? 20 : limit,
        offset: Number.isNaN(offset) ? 0 : offset,
        search,
        sort: url.searchParams.get('sort') === 'clicks' ? 'clicks' : 'recent',
      });
      return sendJson(req, res, 200, data);
    }

    if (req.method === 'GET' && url.pathname === '/api/v1/dashboard/summary') {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });
      const summary = await getDashboardSummaryForUser(auth.user.userId);
      return sendJson(req, res, 200, summary);
    }

    if (req.method === 'GET' && url.pathname === '/api/v1/analytics/timeseries') {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });
      const daysParam = Number(url.searchParams.get('days') ?? '30');
      const daily = await getClicksTimeseriesForUser({
        userId: auth.user.userId,
        days: Number.isNaN(daysParam) ? 30 : daysParam,
      });
      return sendJson(req, res, 200, { daily });
    }

    if (req.method === 'GET' && url.pathname === '/readyz') {
      // Fast readiness for Docker (DB + Redis only). Use GET /ready for full dependency JSON.
      try {
        await pingDb();
        await pingRedis();
        return sendText(req, res, 200, 'ready');
      } catch {
        return sendText(req, res, 503, 'not ready');
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/v1/health') {
      const report = await getFullHealthReport();
      const statusCode = report.overall === 'pass' ? 200 : 503;
      return sendJson(req, res, statusCode, report);
    }

    if (req.method === 'GET' && url.pathname === '/health-ui') {
      return sendHtml(req, res, 200, healthPageHtml());
    }

    if (req.method === 'GET' && url.pathname === '/app') {
      return sendHtml(req, res, 200, appPageHtml());
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/shorten') {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });

      const shortenRl = await rateLimitAllow(
        `rate:shorten:${auth.user.userId}`,
        RATE_LIMIT_SHORTEN_PER_MIN,
        RATE_LIMIT_WINDOW_SEC,
      );
      if (!shortenRl.allowed) {
        return sendJson(req, res, 429, {
          error: { code: 'RATE_LIMIT', message: 'Too many links created. Try again later.' },
        });
      }

      const body = (await readJson(req)) as {
        longUrl?: string;
        customAlias?: string;
        expiresAt?: string;
      };

      if (!body.longUrl) return sendText(req, res, 400, 'missing longUrl');

      let longUrl: string;
      try {
        longUrl = await parseLongUrl(body.longUrl);
      } catch {
        return sendJson(req, res, 400, {
          error: { code: 'VALIDATION_ERROR', message: 'invalid longUrl' },
        });
      }

      let shortCode: string;
      if (body.customAlias) {
        const alias = body.customAlias.trim();
        if (!SHORTCODE_RE.test(alias)) {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'invalid customAlias' },
          });
        }
        const normalizedAlias = alias.toLowerCase();
        if (RESERVED_ALIASES.has(normalizedAlias)) {
          return sendJson(req, res, 400, {
            error: { code: 'VALIDATION_ERROR', message: 'customAlias is reserved' },
          });
        }
        shortCode = normalizedAlias;
      } else {
        shortCode = await getNewShortCode();
      }

      const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
      if (expiresAt && Number.isNaN(expiresAt.getTime())) {
        return sendJson(req, res, 400, {
          error: { code: 'VALIDATION_ERROR', message: 'invalid expiresAt' },
        });
      }
      if (expiresAt && expiresAt.getTime() <= Date.now()) {
        return sendJson(req, res, 400, {
          error: { code: 'VALIDATION_ERROR', message: 'expiresAt must be in the future' },
        });
      }

      // A generated code is unique by construction; the only possible clash is with a
      // user-chosen alias that happens to look identical, so retry with the next counter.
      for (let attempt = 0; ; attempt++) {
        try {
          await insertUrlMapping({
            shortCode,
            longUrl,
            expiresAt: expiresAt ? expiresAt : null,
            userId: auth.user.userId,
          });
          break;
        } catch (e: unknown) {
          const code =
            typeof e === 'object' && e !== null && 'code' in e
              ? String((e as { code: unknown }).code)
              : '';
          if (code !== '23505') throw e;
          if (body.customAlias || attempt >= 4) {
            return sendJson(req, res, 409, {
              error: { code: 'CONFLICT', message: 'customAlias/shortCode already exists' },
            });
          }
          shortCode = await getNewShortCode();
        }
      }

      // Cache warm: TTL aligned to expiresAt if present.
      const ttlSeconds =
        expiresAt && expiresAt.getTime() > Date.now()
          ? Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000))
          : null;
      await setString(`url:${shortCode}`, longUrl, ttlSeconds).catch(() => {
        // Cache warm is best-effort; DB remains source of truth.
      });

      const shortUrl = `${BASE_URL.replace(/\/+$/, '')}/${shortCode}`;
      return sendJson(req, res, 201, {
        shortUrl,
        shortCode,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/api/v1/stats/')) {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });

      const shortCode = url.pathname.replace('/api/v1/stats/', '');
      if (!shortCode) return sendText(req, res, 400, 'missing shortCode');
      const stats = await getClickStatsForUser(shortCode, auth.user.userId);
      if (!stats) return sendText(req, res, 404, 'not found');
      return sendJson(req, res, 200, stats);
    }

    if (req.method === 'DELETE' && url.pathname.startsWith('/api/v1/')) {
      const auth = requireAuth(req);
      if (!auth.ok)
        return sendJson(req, res, auth.statusCode, {
          error: { code: 'AUTH_ERROR', message: auth.message },
        });

      const shortCode = url.pathname.replace('/api/v1/', '');
      if (!shortCode || !SHORTCODE_RE.test(shortCode))
        return sendText(req, res, 400, 'invalid shortCode');
      const updated = await disableUrlMappingForUser(shortCode, auth.user.userId);
      if (!updated) return sendText(req, res, 404, 'not found');
      await delKey(`url:${shortCode}`).catch(() => {});
      res.writeHead(204, getCorsHeaders(req));
      res.end();
      return;
    }

    return sendText(req, res, 404, 'not found');
  } catch (err) {
    if (err instanceof SyntaxError) {
      return sendJson(req, res, 400, {
        error: { code: 'VALIDATION_ERROR', message: 'invalid JSON body' },
      });
    }
    if (err instanceof Error && err.message === 'payload_too_large') {
      return sendJson(req, res, 413, {
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'body exceeds 1 MiB' },
      });
    }
    logger.error('api-service request error', { err: logger.serializeError(err) });
    return sendText(req, res, 500, 'internal error');
  }
});

// Must exceed nginx upstream keepalive idle time, or nginx reuses sockets Node just closed (502/reset).
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(PORT, () => {
  logger.info('api-service listening', { port: PORT });
});
