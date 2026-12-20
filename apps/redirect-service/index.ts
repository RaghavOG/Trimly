import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { logger } from '@trimly/logger';
import {
  getString,
  setString,
  pingRedis,
  rateLimitAllow,
  TtlLru,
  createSingleflight,
} from '@trimly/cache';
import {
  initDb,
  getUrlMappingForRedirect,
  pingDb,
  createBlocklist,
  isAllowedRedirectProtocol,
} from '@trimly/db';
import { publishClick, flushClicks } from '@trimly/queue';
import { pingKafka } from '@trimly/queue/health';

const PORT = Number(process.env.PORT ?? '3002');
const REDIRECT_RATE_LIMIT_PER_MIN = Number(process.env.REDIRECT_RATE_LIMIT_PER_MIN ?? '300');

const SHORTCODE_RE = /^[A-Za-z0-9_-]{1,32}$/;

function getClientIp(req: http.IncomingMessage): string {
  // nginx sets X-Real-IP to the real peer; the first X-Forwarded-For hop is client-controlled.
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real.length) return real.trim();
  return req.socket.remoteAddress ?? 'unknown';
}

function sendJson(res: http.ServerResponse, statusCode: number, obj: unknown) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res: http.ServerResponse, statusCode: number, text: string) {
  res.writeHead(statusCode, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(text);
}

const MISSING = '__MISSING__';
const L1_TTL_MS = Number(process.env.REDIRECT_L1_TTL_MS ?? '5000');
const L1_MAX = Number(process.env.REDIRECT_L1_MAX ?? '50000');
const NEG_TTL_SEC = Number(process.env.REDIRECT_NEG_TTL_SEC ?? '30');
/** value: long URL, or MISSING for a cached "no such code" (blocks scanner-driven DB hits). */
const l1 = new TtlLru<string>(L1_MAX);
const singleflight = createSingleflight<string>();

class NotFoundError extends Error {
  constructor() {
    super('not found');
  }
}

async function loadFromRedisOrDb(shortCode: string): Promise<string> {
  const cacheKey = `url:${shortCode}`;
  try {
    const cached = await getString(cacheKey);
    if (cached === MISSING) return MISSING;
    if (cached) return cached;
  } catch {
    // Ignore cache failures; fall back to DB for correctness.
  }

  const row = await getUrlMappingForRedirect(shortCode);
  if (!row) {
    await setString(cacheKey, MISSING, NEG_TTL_SEC).catch(() => {});
    return MISSING;
  }

  const now = Date.now();
  const expiresAtMs = row.expiresAt ? row.expiresAt.getTime() : null;
  const isExpired = expiresAtMs !== null && expiresAtMs <= now;
  if (row.status !== 'active' || isExpired) {
    const err = new Error('inactive_or_expired') as Error & { code?: 'expired' | 'inactive' };
    err.code = isExpired ? 'expired' : 'inactive';
    throw err;
  }

  // TTL never outlives the link's expiry; Postgres expires_at stays the source of truth.
  const ttlSeconds = row.expiresAt
    ? Math.max(1, Math.ceil((row.expiresAt.getTime() - now) / 1000))
    : null;
  await setString(cacheKey, row.longUrl, ttlSeconds).catch(() => {});
  return row.longUrl;
}

async function redirectLookup(shortCode: string): Promise<{ longUrl: string }> {
  let v = l1.get(shortCode);
  if (v === undefined) {
    v = await singleflight(shortCode, () => loadFromRedisOrDb(shortCode));
    l1.set(shortCode, v, v === MISSING ? Math.min(L1_TTL_MS, NEG_TTL_SEC * 1000) : L1_TTL_MS);
  }
  if (v === MISSING) throw new NotFoundError();
  return { longUrl: v };
}

// Initialize DB schema on boot (smoke test convenience).
await initDb();
const blocklist = createBlocklist();
await blocklist.refresh().catch(() => {});
blocklist.start();

const server = http.createServer(async (req, res) => {
  try {
    if (!req.url) return sendText(res, 400, 'bad request');

    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendText(res, 200, 'ok');
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { status: 'ok', service: 'redirect-service' });
    }

    if (req.method === 'GET' && url.pathname === '/ready') {
      try {
        await pingDb();
        await pingRedis();
        const kafka = await pingKafka();
        if (!kafka.skipped && !kafka.ok) {
          return sendJson(res, 503, {
            status: 'fail',
            service: 'redirect-service',
            checks: { postgres: true, redis: true, kafka: false },
            error: kafka.error ?? 'kafka not reachable',
          });
        }
        return sendJson(res, 200, {
          status: 'ok',
          service: 'redirect-service',
          checks: { postgres: true, redis: true, ...(kafka.skipped ? {} : { kafka: true }) },
        });
      } catch (err) {
        return sendJson(res, 503, {
          status: 'fail',
          service: 'redirect-service',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (req.method === 'GET' && url.pathname === '/readyz') {
      await pingDb();
      await pingRedis();
      return sendText(res, 200, 'ready');
    }

    if (req.method !== 'GET') {
      return sendText(res, 405, 'method not allowed');
    }

    const shortCode = url.pathname.replace(/^\/+/, '');
    if (!shortCode || !SHORTCODE_RE.test(shortCode)) {
      return sendText(res, 400, 'invalid shortCode');
    }

    try {
      const rl = await rateLimitAllow(
        `rate:redirect:${getClientIp(req)}`,
        REDIRECT_RATE_LIMIT_PER_MIN,
        60,
      );
      if (!rl.allowed) {
        return sendText(res, 429, 'rate limit exceeded');
      }
    } catch {
      // Redis down: fail open so redirects still work from DB.
    }

    const { longUrl } = await redirectLookup(shortCode);

    // Validate scheme before emitting Location header (defense in depth).
    try {
      const parsed = new URL(longUrl);
      if (!isAllowedRedirectProtocol(parsed.protocol)) {
        return sendText(res, 400, 'invalid redirect target');
      }
    } catch {
      return sendText(res, 400, 'invalid redirect target');
    }

    // Takedowns: global rules, or rules limited to the visitor's country (CDN-provided header).
    const country = String(req.headers['cf-ipcountry'] ?? req.headers['x-country-code'] ?? '');
    const blocked = blocklist.check(longUrl, country || undefined);
    if (blocked) {
      return sendText(res, 451, 'This link has been blocked.');
    }

    // Fire-and-forget analytics publishing with unique eventId for idempotency.
    publishClick({ eventId: randomUUID(), shortCode, occurredAt: new Date().toISOString() }).catch(
      () => {},
    );

    res.writeHead(302, {
      location: longUrl,
      // Redirect correctness relies on backend checks; avoid overly aggressive caching for smoke.
      'cache-control': 'no-store',
    });
    res.end();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (message === 'not found') return sendText(res, 404, 'not found');
    if (code === 'expired') return sendText(res, 410, 'gone');
    if (code === 'inactive') return sendText(res, 404, 'not found');
    logger.error('redirect-service error', { err: logger.serializeError(err) });
    return sendText(res, 500, 'internal error');
  }
});

// Must exceed nginx upstream keepalive idle time, or nginx reuses sockets Node just closed (502/reset).
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(PORT, () => {
  logger.info('redirect-service listening', { port: PORT });
});

// Graceful shutdown: stop accepting, let in-flight redirects finish (rolling deploys).
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    logger.info('redirect-service shutting down', { sig });
    server.close(() => {
      void flushClicks().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
