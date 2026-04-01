import http from "node:http";
import { URL } from "node:url";
import { logger } from "@trimly/logger";
import { initDb, insertUrlMapping, disableUrlMapping, pingDb } from "@trimly/db";
import { setString, delKey, pingRedis } from "@trimly/cache";

const PORT = Number(process.env.PORT ?? "3001");
const ID_SERVICE_URL = process.env.ID_SERVICE_URL ?? "http://id-service:3003/internal/id";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:80";
const REDIRECT_READY_URL = process.env.REDIRECT_READY_URL ?? "http://redirect-service:3002/readyz";
const ANALYTICS_READY_URL = process.env.ANALYTICS_READY_URL ?? "http://analytics-service:3004/readyz";
const ID_READY_URL = process.env.ID_READY_URL ?? "http://id-service:3003/readyz";
const AUTH_ENABLED = (process.env.AUTH_ENABLED ?? "false").toLowerCase() === "true";
const API_KEYS = new Set(
  (process.env.API_KEYS ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
);

const SHORTCODE_RE = /^[A-Za-z0-9_-]{1,32}$/;

function sendJson(res: http.ServerResponse, statusCode: number, obj: unknown) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res: http.ServerResponse, statusCode: number, text: string) {
  res.writeHead(statusCode, { "content-type": "text/plain; charset=utf-8" });
  res.end(text);
}

function sendHtml(res: http.ServerResponse, statusCode: number, html: string) {
  res.writeHead(statusCode, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}

function getApiKeyFromRequest(req: http.IncomingMessage): string | null {
  const rawHeader = req.headers["x-api-key"];
  if (typeof rawHeader === "string" && rawHeader.trim()) return rawHeader.trim();

  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    const token = auth.slice("Bearer ".length).trim();
    if (token) return token;
  }
  return null;
}

function requireAuth(req: http.IncomingMessage): { ok: true } | { ok: false; statusCode: number; message: string } {
  if (!AUTH_ENABLED) return { ok: true };
  if (API_KEYS.size === 0) {
    return { ok: false, statusCode: 500, message: "AUTH_ENABLED=true but API_KEYS is empty" };
  }
  const key = getApiKeyFromRequest(req);
  if (!key) return { ok: false, statusCode: 401, message: "missing api key" };
  if (!API_KEYS.has(key)) return { ok: false, statusCode: 403, message: "invalid api key" };
  return { ok: true };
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
  const resp = await fetch(ID_SERVICE_URL);
  if (!resp.ok) throw new Error(`id_service_error_${resp.status}`);
  const data = (await resp.json()) as { shortCode: string };
  if (!data.shortCode) throw new Error("missing shortCode");
  return data.shortCode;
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
    <label>API Key (x-api-key)</label>
    <input id="apiKey" placeholder="dev-secret-key" />
    <div class="muted">If auth is disabled, this can be empty.</div>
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
    const apiKey = document.getElementById("apiKey");
    const longUrl = document.getElementById("longUrl");
    const customAlias = document.getElementById("customAlias");
    const result = document.getElementById("result");

    function headers() {
      const h = { "content-type": "application/json" };
      const key = apiKey.value.trim();
      if (key) h["x-api-key"] = key;
      return h;
    }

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

    if (req.method === "GET" && url.pathname === "/healthz") {
      return sendText(res, 200, "ok");
    }

    if (req.method === "GET" && url.pathname === "/readyz") {
      // Readiness: verify DB + Redis are reachable.
      await pingDb();
      await pingRedis();
      return sendText(res, 200, "ready");
    }

    if (req.method === "GET" && url.pathname === "/api/v1/health") {
      const report = await getFullHealthReport();
      const statusCode = report.overall === "pass" ? 200 : 503;
      return sendJson(res, statusCode, report);
    }

    if (req.method === "GET" && url.pathname === "/health") {
      return sendHtml(res, 200, healthPageHtml());
    }

    if (req.method === "GET" && url.pathname === "/app") {
      return sendHtml(res, 200, appPageHtml());
    }

    if (req.method === "POST" && url.pathname === "/api/v1/shorten") {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });

      const body = (await readJson(req)) as {
        longUrl?: string;
        customAlias?: string;
        expiresAt?: string;
      };

      if (!body.longUrl) return sendText(res, 400, "missing longUrl");

      let longUrl: string;
      try {
        longUrl = await parseLongUrl(body.longUrl);
      } catch {
        return sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "invalid longUrl" } });
      }

      let shortCode: string;
      if (body.customAlias) {
        const alias = body.customAlias.trim();
        if (!SHORTCODE_RE.test(alias)) {
          return sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "invalid customAlias" } });
        }
        shortCode = alias.toLowerCase();
      } else {
        shortCode = await getNewShortCode();
      }

      const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
      if (expiresAt && Number.isNaN(expiresAt.getTime())) {
        return sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "invalid expiresAt" } });
      }

      try {
        await insertUrlMapping({
          shortCode,
          longUrl,
          expiresAt: expiresAt ? expiresAt : null,
        });
      } catch (e: any) {
        // Postgres unique violation
        if (e?.code === "23505") {
          return sendJson(res, 409, { error: { code: "CONFLICT", message: "customAlias/shortCode already exists" } });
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
      return sendJson(res, 201, {
        shortUrl,
        shortCode,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      });
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/v1/stats/")) {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });

      const shortCode = url.pathname.replace("/api/v1/stats/", "");
      if (!shortCode) return sendText(res, 400, "missing shortCode");
      // Smoke: stats are served directly from Redis via analytics-service.
      // We avoid adding another service dependency here; for now just show 0 if not present.
      const cachedClicks = await fetch(`${process.env.ANALYTICS_URL ?? "http://analytics-service:3004"}/internal/stats/${shortCode}`).then((r) => r.json()).catch(() => null);
      const clicks = cachedClicks?.clicks ? Number(cachedClicks.clicks) : 0;
      return sendJson(res, 200, { shortCode, clicks });
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/v1/")) {
      const auth = requireAuth(req);
      if (!auth.ok) return sendJson(res, auth.statusCode, { error: { code: "AUTH_ERROR", message: auth.message } });

      const shortCode = url.pathname.replace("/api/v1/", "");
      if (!shortCode || !SHORTCODE_RE.test(shortCode)) return sendText(res, 400, "invalid shortCode");
      await disableUrlMapping(shortCode);
      await delKey(`url:${shortCode}`).catch(() => {});
      res.writeHead(204);
      res.end();
      return;
    }

    return sendText(res, 404, "not found");
  } catch (err) {
    logger.error("api-service request error", { err: logger.serializeError(err) });
    return sendText(res, 500, "internal error");
  }
});

server.listen(PORT, () => {
  logger.info("api-service listening", { port: PORT });
});

