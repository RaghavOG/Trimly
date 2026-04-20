import http from "node:http";
import { logger } from "@trimly/logger";
import { getString, setString, pingRedis, rateLimitAllow } from "@trimly/cache";
import { initDb, getUrlMappingForRedirect, pingDb } from "@trimly/db";
import { publishClick } from "@trimly/queue";
import { pingKafka } from "@trimly/queue/health";

const PORT = Number(process.env.PORT ?? "3002");
const REDIRECT_RATE_LIMIT_PER_MIN = Number(process.env.REDIRECT_RATE_LIMIT_PER_MIN ?? "300");

const SHORTCODE_RE = /^[A-Za-z0-9_-]{1,32}$/;

function getClientIp(req: http.IncomingMessage): string {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length) {
    return xf.split(",")[0]?.trim() || "unknown";
  }
  return req.socket.remoteAddress ?? "unknown";
}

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

async function redirectLookup(shortCode: string): Promise<{ longUrl: string; expiresAt: Date | null }> {
  const cacheKey = `url:${shortCode}`;
  try {
    const cached = await getString(cacheKey);
    if (cached) return { longUrl: cached, expiresAt: null };
  } catch {
    // Ignore cache failures; fall back to DB for correctness.
  }

  const row = await getUrlMappingForRedirect(shortCode);
  if (!row) throw new Error("not found");

  // Correctness gate
  const now = Date.now();
  const expiresAtMs = row.expiresAt ? row.expiresAt.getTime() : null;
  const isActive = row.status === "active";
  const isExpired = expiresAtMs !== null ? expiresAtMs <= now : false;
  if (!isActive || isExpired) {
    const err = new Error("inactive_or_expired") as Error & { code?: "expired" | "inactive" };
    err.code = isExpired ? "expired" : "inactive";
    throw err;
  }

  // Best-effort cache warm. TTL is derived from expiry if present.
  const ttlSeconds = row.expiresAt
    ? Math.max(1, Math.ceil((row.expiresAt.getTime() - now) / 1000))
    : null;
  try {
    await setString(cacheKey, row.longUrl, ttlSeconds);
  } catch {
    // Ignore cache warm failures
  }

  return { longUrl: row.longUrl, expiresAt: row.expiresAt };
}

// Initialize DB schema on boot (smoke test convenience).
await initDb();

const server = http.createServer(async (req, res) => {
  try {
    if (!req.url) return sendText(res, 400, "bad request");

    const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);

    if (req.method === "GET" && url.pathname === "/healthz") {
      return sendText(res, 200, "ok");
    }

    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, { status: "ok", service: "redirect-service" });
    }

    if (req.method === "GET" && url.pathname === "/ready") {
      try {
        await pingDb();
        await pingRedis();
        const kafka = await pingKafka();
        if (!kafka.skipped && !kafka.ok) {
          return sendJson(res, 503, {
            status: "fail",
            service: "redirect-service",
            checks: { postgres: true, redis: true, kafka: false },
            error: kafka.error ?? "kafka not reachable",
          });
        }
        return sendJson(res, 200, {
          status: "ok",
          service: "redirect-service",
          checks: { postgres: true, redis: true, ...(kafka.skipped ? {} : { kafka: true }) },
        });
      } catch (err) {
        return sendJson(res, 503, {
          status: "fail",
          service: "redirect-service",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (req.method === "GET" && url.pathname === "/readyz") {
      await pingDb();
      await pingRedis();
      return sendText(res, 200, "ready");
    }

    if (req.method !== "GET") {
      return sendText(res, 405, "method not allowed");
    }

    const shortCode = url.pathname.replace(/^\/+/, "");
    if (!shortCode || !SHORTCODE_RE.test(shortCode)) {
      return sendText(res, 400, "invalid shortCode");
    }

    try {
      const rl = await rateLimitAllow(
        `rate:redirect:${getClientIp(req)}`,
        REDIRECT_RATE_LIMIT_PER_MIN,
        60
      );
      if (!rl.allowed) {
        return sendText(res, 429, "rate limit exceeded");
      }
    } catch {
      // Redis down: fail open so redirects still work from DB.
    }

    const { longUrl } = await redirectLookup(shortCode);

    // Fire-and-forget analytics publishing.
    publishClick({ shortCode, occurredAt: new Date().toISOString() }).catch(() => {});

    res.writeHead(302, {
      location: longUrl,
      // Redirect correctness relies on backend checks; avoid overly aggressive caching for smoke.
      "cache-control": "no-store",
    });
    res.end();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : "";
    if (message === "not found") return sendText(res, 404, "not found");
    if (code === "expired") return sendText(res, 410, "gone");
    if (code === "inactive") return sendText(res, 404, "not found");
    logger.error("redirect-service error", { err: logger.serializeError(err) });
    return sendText(res, 500, "internal error");
  }
});

server.listen(PORT, () => {
  logger.info("redirect-service listening", { port: PORT });
});

