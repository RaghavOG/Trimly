import http from "node:http";
import { URL } from "node:url";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { JwtPayload, SignOptions } from "jsonwebtoken";
import { logger } from "@trimly/logger";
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
} from "@trimly/db";
import { setString, delKey, pingRedis, rateLimitAllow } from "@trimly/cache";
import { createSnowflakeGenerator } from "@trimly/snowflakes";
import { encodeBase62 } from "@trimly/base62";

const PORT = Number(process.env.PORT ?? "3001");
const ID_SERVICE_URL = process.env.ID_SERVICE_URL ?? "http://id-service:3003/internal/id";
const ID_SERVICE_TIMEOUT_MS = Number(process.env.ID_SERVICE_TIMEOUT_MS ?? "3000");
/** Must differ from id-service `MACHINE_ID` when both run Snowflake locally (0..1023). */
const API_SNOWFLAKE_MACHINE_ID = Number(process.env.API_SNOWFLAKE_MACHINE_ID ?? "42");
const RATE_LIMIT_AUTH_PER_MIN = Number(process.env.RATE_LIMIT_AUTH_PER_MIN ?? "30");
const RATE_LIMIT_SHORTEN_PER_MIN = Number(process.env.RATE_LIMIT_SHORTEN_PER_MIN ?? "60");
const RATE_LIMIT_WINDOW_SEC = 60;
const BASE_URL = process.env.BASE_URL ?? "http://localhost:80";
const REDIRECT_READY_URL = process.env.REDIRECT_READY_URL ?? "http://redirect-service:3002/readyz";
const ANALYTICS_READY_URL = process.env.ANALYTICS_READY_URL ?? "http://analytics-service:3004/readyz";
const ID_READY_URL = process.env.ID_READY_URL ?? "http://id-service:3003/readyz";
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-insecure-jwt-secret";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? "1h";
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? "http://localhost:3000";

const SHORTCODE_RE = /^[A-Za-z0-9_-]{1,32}$/;

const localSnowflake = createSnowflakeGenerator({ machineId: API_SNOWFLAKE_MACHINE_ID });

function generateLocalShortCode(): string {
  const id = localSnowflake.nextId();
  return encodeBase62(id);
}

function getClientIp(req: http.IncomingMessage): string {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length) {
    return xf.split(",")[0]?.trim() || "unknown";
  }
  return req.socket.remoteAddress ?? "unknown";
}

function getCorsHeaders(req: http.IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  const allowedOrigin = origin === CORS_ORIGIN ? CORS_ORIGIN : CORS_ORIGIN;
  return {
    "access-control-allow-origin": allowedOrigin,
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "access-control-allow-credentials": "true",
    vary: "Origin",
  };
}

function sendJson(req: http.IncomingMessage, res: http.ServerResponse, statusCode: number, obj: unknown) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    ...getCorsHeaders(req),
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(req: http.IncomingMessage, res: http.ServerResponse, statusCode: number, text: string) {
  res.writeHead(statusCode, {
    ...getCorsHeaders(req),
    "content-type": "text/plain; charset=utf-8",
  });
  res.end(text);
}

function sendHtml(req: http.IncomingMessage, res: http.ServerResponse, statusCode: number, html: string) {
  res.writeHead(statusCode, {
    ...getCorsHeaders(req),
    "content-type": "text/html; charset=utf-8",
  });
  res.end(html);
}

function getBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    const token = auth.slice("Bearer ".length).trim();
    if (token) return token;
  }
  return null;
}

type AuthUser = { userId: string; email: string };

function issueAccessToken(user: AuthUser) {
  const options: SignOptions = {
    expiresIn: JWT_EXPIRES_IN as SignOptions["expiresIn"],
  };
  return jwt.sign(
    {
      sub: user.userId,
      email: user.email,
    },
    JWT_SECRET,
    options
  );
}

function requireAuth(req: http.IncomingMessage): { ok: true; user: AuthUser } | { ok: false; statusCode: number; message: string } {
  const token = getBearerToken(req);
  if (!token) return { ok: false, statusCode: 401, message: "missing bearer token" };
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (typeof decoded === "string") {
      return { ok: false, statusCode: 401, message: "invalid token payload" };
    }
    const payload = decoded as JwtPayload & { email?: string };
    const userId = String(payload.sub ?? "");
    const email = String(payload.email ?? "");
    if (!userId || !email) {
      return { ok: false, statusCode: 401, message: "invalid token payload" };
    }
    return { ok: true, user: { userId, email } };
  } catch {
    return { ok: false, statusCode: 401, message: "invalid or expired token" };
  }
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      try {
        if (!raw.trim().length) return resolve({});
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

async function parseLongUrl(longUrl: string) {
  const u = new URL(longUrl);
  if (!["http:", "https:"].includes(u.protocol)) {
    throw new Error("invalid_scheme");
  }
  if (u.hostname.length === 0) throw new Error("invalid_host");
  return u.toString();
}

async function getNewShortCode(): Promise<string> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), Math.max(200, ID_SERVICE_TIMEOUT_MS));
    const resp = await fetch(ID_SERVICE_URL, { signal: ctrl.signal });
    clearTimeout(t);
    if (!resp.ok) throw new Error(`id_service_error_${resp.status}`);
    const data = (await resp.json()) as { shortCode: string };
    if (!data.shortCode) throw new Error("missing shortCode");
    return data.shortCode;
  } catch (err) {
    logger.warn("id-service unavailable; using local Snowflake/Base62 fallback", {
      err: err instanceof Error ? err.message : String(err),
    });
    return generateLocalShortCode();
  }
}

type HealthStatus = "pass" | "fail";

async function checkDependency(name: string, fn: () => Promise<void>) {
  const start = Date.now();
  try {
    await fn();
    return { name, status: "pass" as HealthStatus, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      name,
      status: "fail" as HealthStatus,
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
    checkDependency("postgres", async () => {
      await pingDb();
    }),
    checkDependency("redis", async () => {
      await pingRedis();
    }),
    checkHttpReady("id-service", ID_READY_URL),
    checkHttpReady("redirect-service", REDIRECT_READY_URL),
    checkHttpReady("analytics-service", ANALYTICS_READY_URL),
  ]);

  const overall = checks.every((c) => c.status === "pass") ? "pass" : "fail";
  return {
    service: "api-service",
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

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (req.method === "OPTIONS") {
      res.writeHead(204, getCorsHeaders(req));
      res.end();
      return;
    }

    if (req.method === "GET" && url.pathname === "/healthz") {
      return sendText(req, res, 200, "ok");
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/signup") {
      const ip = getClientIp(req);
      const rl = await rateLimitAllow(`rate:auth:${ip}`, RATE_LIMIT_AUTH_PER_MIN, RATE_LIMIT_WINDOW_SEC);
      if (!rl.allowed) {
        return sendJson(req, res, 429, {
          error: { code: "RATE_LIMIT", message: "Too many signup attempts. Try again later." },
        });
      }
      const body = (await readJson(req)) as { email?: string; password?: string };
      const email = body.email?.trim().toLowerCase() ?? "";
      const password = body.password ?? "";
      if (!email || !email.includes("@")) {
        return sendJson(req, res, 400, { error: { code: "VALIDATION_ERROR", message: "invalid email" } });
      }
      if (password.length < 8) {
        return sendJson(req, res, 400, { error: { code: "VALIDATION_ERROR", message: "password too short" } });
      }
      const existing = await findUserByEmail(email);
      if (existing) {
        return sendJson(req, res, 409, { error: { code: "CONFLICT", message: "email already registered" } });
      }
      const passwordHash = await bcrypt.hash(password, 10);
      const user = await createUser(email, passwordHash);
      const accessToken = issueAccessToken({ userId: user.id, email: user.email });
      return sendJson(req, res, 201, {
        accessToken,
        user: { id: user.id, email: user.email },
      });
    }

    if (req.method === "POST" && url.pathname === "/api/v1/auth/login") {
      const ip = getClientIp(req);
      const rl = await rateLimitAllow(`rate:auth:${ip}`, RATE_LIMIT_AUTH_PER_MIN, RATE_LIMIT_WINDOW_SEC);
      if (!rl.allowed) {
        return sendJson(req, res, 429, {
          error: { code: "RATE_LIMIT", message: "Too many login attempts. Try again later." },
        });
      }
      const body = (await readJson(req)) as { email?: string; password?: string };
      const email = body.email?.trim().toLowerCase() ?? "";
      const password = body.password ?? "";
      const user = await findUserByEmail(email);
      if (!user) {
        return sendJson(req, res, 401, { error: { code: "AUTH_ERROR", message: "invalid credentials" } });
      }
      const ok = await bcrypt.compare(password, user.passwordHash);
      if (!ok) {
        return sendJson(req, res, 401, { error: { code: "AUTH_ERROR", message: "invalid credentials" } });
      }
      const accessToken = issueAccessToken({ userId: user.id, email: user.email });
      return sendJson(req, res, 200, {
        accessToken,
        user: { id: user.id, email: user.email },
      });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/auth/me") {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(req, res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });
      const user = await findUserById(auth.user.userId);
      if (!user) return sendJson(req, res, 401, { error: { code: "AUTH_ERROR", message: "user not found" } });
      return sendJson(req, res, 200, { user });
    }

    if (req.method === "GET" && url.pathname === "/api/v1/links") {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(req, res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });
      const limit = Number(url.searchParams.get("limit") ?? "20");
      const offset = Number(url.searchParams.get("offset") ?? "0");
      const search = url.searchParams.get("search") ?? "";
      const data = await listLinksForUser({
        userId: auth.user.userId,
        limit: Number.isNaN(limit) ? 20 : limit,
        offset: Number.isNaN(offset) ? 0 : offset,
        search,
      });
      return sendJson(req, res, 200, data);
    }

    if (req.method === "GET" && url.pathname === "/api/v1/dashboard/summary") {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(req, res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });
      const summary = await getDashboardSummaryForUser(auth.user.userId);
      return sendJson(req, res, 200, summary);
    }

    if (req.method === "GET" && url.pathname === "/api/v1/analytics/timeseries") {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(req, res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });
      const daysParam = Number(url.searchParams.get("days") ?? "30");
      const daily = await getClicksTimeseriesForUser({
        userId: auth.user.userId,
        days: Number.isNaN(daysParam) ? 30 : daysParam,
      });
      return sendJson(req, res, 200, { daily });
    }

    if (req.method === "GET" && url.pathname === "/readyz") {
      // Readiness: verify DB + Redis are reachable.
      await pingDb();
      await pingRedis();
      return sendText(req, res, 200, "ready");
    }

    if (req.method === "GET" && url.pathname === "/api/v1/health") {
      const report = await getFullHealthReport();
      const statusCode = report.overall === "pass" ? 200 : 503;
      return sendJson(req, res, statusCode, report);
    }

    if (req.method === "GET" && url.pathname === "/health") {
      return sendHtml(req, res, 200, healthPageHtml());
    }

    if (req.method === "GET" && url.pathname === "/app") {
      return sendHtml(req, res, 200, appPageHtml());
    }

    if (req.method === "POST" && url.pathname === "/api/v1/shorten") {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(req, res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });

      const shortenRl = await rateLimitAllow(
        `rate:shorten:${auth.user.userId}`,
        RATE_LIMIT_SHORTEN_PER_MIN,
        RATE_LIMIT_WINDOW_SEC
      );
      if (!shortenRl.allowed) {
        return sendJson(req, res, 429, {
          error: { code: "RATE_LIMIT", message: "Too many links created. Try again later." },
        });
      }

      const body = (await readJson(req)) as {
        longUrl?: string;
        customAlias?: string;
        expiresAt?: string;
      };

      if (!body.longUrl) return sendText(req, res, 400, "missing longUrl");

      let longUrl: string;
      try {
        longUrl = await parseLongUrl(body.longUrl);
      } catch {
        return sendJson(req, res, 400, { error: { code: "VALIDATION_ERROR", message: "invalid longUrl" } });
      }

      let shortCode: string;
      if (body.customAlias) {
        const alias = body.customAlias.trim();
        if (!SHORTCODE_RE.test(alias)) {
          return sendJson(req, res, 400, { error: { code: "VALIDATION_ERROR", message: "invalid customAlias" } });
        }
        shortCode = alias.toLowerCase();
      } else {
        shortCode = await getNewShortCode();
      }

      const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
      if (expiresAt && Number.isNaN(expiresAt.getTime())) {
        return sendJson(req, res, 400, { error: { code: "VALIDATION_ERROR", message: "invalid expiresAt" } });
      }

      try {
        await insertUrlMapping({
          shortCode,
          longUrl,
          expiresAt: expiresAt ? expiresAt : null,
          userId: auth.user.userId,
        });
      } catch (e: unknown) {
        const code =
          typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
        if (code === "23505") {
          return sendJson(req, res, 409, { error: { code: "CONFLICT", message: "customAlias/shortCode already exists" } });
        }
        throw e;
      }

      // Cache warm: TTL aligned to expiresAt if present.
      const ttlSeconds =
        expiresAt && expiresAt.getTime() > Date.now()
          ? Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000))
          : null;
      await setString(`url:${shortCode}`, longUrl, ttlSeconds).catch(() => {
        // Cache warm is best-effort; DB remains source of truth.
      });

      const shortUrl = `${BASE_URL.replace(/\/+$/, "")}/${shortCode}`;
      return sendJson(req, res, 201, {
        shortUrl,
        shortCode,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      });
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/v1/stats/")) {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(req, res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });

      const shortCode = url.pathname.replace("/api/v1/stats/", "");
      if (!shortCode) return sendText(req, res, 400, "missing shortCode");
      const stats = await getClickStatsForUser(shortCode, auth.user.userId);
      if (!stats) return sendText(req, res, 404, "not found");
      return sendJson(req, res, 200, stats);
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/v1/")) {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(req, res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });

      const shortCode = url.pathname.replace("/api/v1/", "");
      if (!shortCode || !SHORTCODE_RE.test(shortCode)) return sendText(req, res, 400, "invalid shortCode");
      const updated = await disableUrlMappingForUser(shortCode, auth.user.userId);
      if (!updated) return sendText(req, res, 404, "not found");
      await delKey(`url:${shortCode}`).catch(() => {});
      res.writeHead(204, getCorsHeaders(req));
      res.end();
      return;
    }

    return sendText(req, res, 404, "not found");
  } catch (err) {
    logger.error("api-service request error", { err: logger.serializeError(err) });
    return sendText(req, res, 500, "internal error");
  }
});

server.listen(PORT, () => {
  logger.info("api-service listening", { port: PORT });
});

