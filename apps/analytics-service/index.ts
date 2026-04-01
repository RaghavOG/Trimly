import http from "node:http";
import { logger } from "@trimly/logger";
import { incrClicks, getString, pingRedis } from "@trimly/cache";

const PORT = Number(process.env.PORT ?? "3004");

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

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (req.method === "GET" && url.pathname === "/healthz") {
      return sendText(res, 200, "ok");
    }

    if (req.method === "GET" && url.pathname === "/readyz") {
      await pingRedis();
      return sendText(res, 200, "ready");
    }

    // Internal endpoint used by redirect service (smoke-test "queue").
    if (req.method === "POST" && url.pathname === "/internal/click") {
      const body = (await readJson(req)) as {
        shortCode?: string;
        occurredAt?: string;
      };
      const shortCode = body.shortCode;
      if (!shortCode) return sendText(res, 400, "missing shortCode");

      await incrClicks(`clicks:${shortCode}`, 1);
      return sendJson(res, 202, { ok: true });
    }

    if (req.method === "GET" && url.pathname.startsWith("/internal/stats/")) {
      const shortCode = url.pathname.replace("/internal/stats/", "");
      const val = await getString(`clicks:${shortCode}`);
      const clicks = val ? Number(val) : 0;
      return sendJson(res, 200, { shortCode, clicks });
    }

    return sendText(res, 404, "not found");
  } catch (err) {
    logger.error("analytics-service request error", { err: logger.serializeError(err) });
    return sendText(res, 500, "internal error");
  }
});

server.listen(PORT, () => {
  logger.info("analytics-service listening", { port: PORT });
});

