import http from "node:http";
import { URL } from "node:url";
import { logger } from "@trimly/logger";
import { initDb, insertUrlMapping, disableUrlMapping, pingDb } from "@trimly/db";
import { setString, delKey, pingRedis } from "@trimly/cache";

const PORT = Number(process.env.PORT ?? "3001");
const ID_SERVICE_URL = process.env.ID_SERVICE_URL ?? "http://id-service:3003/internal/id";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:80";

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

    if (req.method === "POST" && url.pathname === "/api/v1/shorten") {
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
      await setString(`url:${shortCode}`, longUrl, ttlSeconds);

      const shortUrl = `${BASE_URL.replace(/\/+$/, "")}/${shortCode}`;
      return sendJson(res, 201, {
        shortUrl,
        shortCode,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      });
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/v1/stats/")) {
      const shortCode = url.pathname.replace("/api/v1/stats/", "");
      if (!shortCode) return sendText(res, 400, "missing shortCode");
      // Smoke: stats are served directly from Redis via analytics-service.
      // We avoid adding another service dependency here; for now just show 0 if not present.
      const cachedClicks = await fetch(`${process.env.ANALYTICS_URL ?? "http://analytics-service:3004"}/internal/stats/${shortCode}`).then((r) => r.json()).catch(() => null);
      const clicks = cachedClicks?.clicks ? Number(cachedClicks.clicks) : 0;
      return sendJson(res, 200, { shortCode, clicks });
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/v1/")) {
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

