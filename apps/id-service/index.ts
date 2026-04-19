import { createSnowflakeGenerator } from "@trimly/snowflakes";
import { encodeBase62 } from "@trimly/base62";
import { logger } from "@trimly/logger";

import http from "node:http";

const PORT = Number(process.env.PORT ?? "3003");

const machineId = Number(process.env.MACHINE_ID ?? "1");
const generator = createSnowflakeGenerator({ machineId });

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

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (req.method === "GET" && url.pathname === "/healthz") {
      return sendText(res, 200, "ok");
    }

    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, { status: "ok", service: "id-service" });
    }

    if (req.method === "GET" && url.pathname === "/ready") {
      return sendJson(res, 200, { status: "ok", service: "id-service", checks: { self: true } });
    }

    if (req.method === "GET" && url.pathname === "/readyz") {
      // id-service does not depend on external systems.
      return sendText(res, 200, "ready");
    }

    if (req.method === "GET" && url.pathname === "/internal/id") {
      const id = generator.nextId();
      const shortCode = encodeBase62(id);
      return sendJson(res, 200, { shortCode });
    }

    return sendText(res, 404, "not found");
  } catch (err) {
    logger.error("id-service request error", { err: logger.serializeError(err) });
    return sendText(res, 500, "internal error");
  }
});

server.listen(PORT, () => {
  logger.info("id-service listening", { port: PORT });
});

