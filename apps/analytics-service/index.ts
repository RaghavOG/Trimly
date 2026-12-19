import http from 'node:http';
import { logger } from '@trimly/logger';
import { pingRedis } from '@trimly/cache';
import { Kafka, type Consumer } from 'kafkajs';
import {
  initDb,
  pingDb,
  recordClickEvent,
  recordClickBatch,
  getClickStats,
  type ClickRecord,
} from '@trimly/db';

const PORT = Number(process.env.PORT ?? '3004');
const KAFKA_BROKERS = (process.env.KAFKA_BROKERS ?? 'kafka:9092')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);
const KAFKA_ANALYTICS_TOPIC = process.env.KAFKA_ANALYTICS_TOPIC ?? 'trimly.analytics.clicks';
const KAFKA_CONSUMER_GROUP = process.env.KAFKA_CONSUMER_GROUP ?? 'trimly-analytics-group';

let kafkaConsumerReady = false;
let consumer: Consumer | null = null;
const kafka = new Kafka({
  clientId: 'trimly-analytics-consumer',
  brokers: KAFKA_BROKERS,
});

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return await Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error('timeout')), timeoutMs);
    }),
  ]);
}

async function sleep(ms: number) {
  await new Promise<void>((r) => setTimeout(r, ms));
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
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

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendText(res, 200, 'ok');
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { status: 'ok', service: 'analytics-service' });
    }

    if (req.method === 'GET' && url.pathname === '/ready') {
      try {
        await pingRedis();
        await pingDb();
        if (!kafkaConsumerReady) {
          return sendJson(res, 503, {
            status: 'fail',
            service: 'analytics-service',
            checks: { redis: true, postgres: true, kafka_consumer: false },
          });
        }
        const admin = kafka.admin();
        await withTimeout(admin.connect(), 3000);
        await withTimeout(admin.fetchTopicMetadata({ topics: [KAFKA_ANALYTICS_TOPIC] }), 3000);
        await withTimeout(admin.disconnect(), 3000);
        return sendJson(res, 200, {
          status: 'ok',
          service: 'analytics-service',
          checks: { redis: true, postgres: true, kafka: true, consumer: true },
        });
      } catch (err) {
        return sendJson(res, 503, {
          status: 'fail',
          service: 'analytics-service',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (req.method === 'GET' && url.pathname === '/readyz') {
      await pingRedis();
      await pingDb();
      if (!kafkaConsumerReady) {
        return sendText(res, 503, 'kafka consumer not ready');
      }
      // Validate broker is reachable even after startup.
      try {
        const admin = kafka.admin();
        await withTimeout(admin.connect(), 3000);
        await withTimeout(admin.fetchTopicMetadata({ topics: [KAFKA_ANALYTICS_TOPIC] }), 3000);
        await withTimeout(admin.disconnect(), 3000);
      } catch {
        return sendText(res, 503, 'kafka not reachable');
      }
      return sendText(res, 200, 'ready');
    }

    // Keep internal fallback endpoint for debugging/manual checks.
    if (req.method === 'POST' && url.pathname === '/internal/click') {
      const body = (await readJson(req)) as {
        shortCode?: string;
        occurredAt?: string;
      };
      const shortCode = body.shortCode;
      if (!shortCode) return sendText(res, 400, 'missing shortCode');

      await recordClickEvent({
        eventId: `manual-${shortCode}-${Date.now()}`,
        shortCode,
        occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
      });
      return sendJson(res, 202, { ok: true });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/internal/stats/')) {
      const shortCode = url.pathname.replace('/internal/stats/', '');
      const stats = await getClickStats(shortCode);
      return sendJson(res, 200, { shortCode, clicks: stats.clicks });
    }

    return sendText(res, 404, 'not found');
  } catch (err) {
    logger.error('analytics-service request error', { err: logger.serializeError(err) });
    return sendText(res, 500, 'internal error');
  }
});

async function startKafkaConsumer() {
  consumer = kafka.consumer({ groupId: KAFKA_CONSUMER_GROUP });

  await consumer.connect();
  await consumer.subscribe({ topic: KAFKA_ANALYTICS_TOPIC, fromBeginning: false });
  void consumer.run({
    eachBatchAutoResolve: false,
    eachBatch: async ({ batch, resolveOffset, heartbeat, isRunning, isStale }) => {
      const clicks: ClickRecord[] = [];
      for (const message of batch.messages) {
        const value = message.value?.toString('utf-8');
        if (!value) continue;
        try {
          const parsed = JSON.parse(value) as {
            eventId?: string;
            shortCode?: string;
            occurredAt?: string;
          };
          if (!parsed.shortCode) continue;
          const eventId =
            typeof parsed.eventId === 'string' && parsed.eventId.trim()
              ? parsed.eventId.trim()
              : `${KAFKA_ANALYTICS_TOPIC}-${batch.partition}-${message.offset}`;
          const when = parsed.occurredAt ? new Date(parsed.occurredAt) : new Date();
          clicks.push({
            eventId,
            shortCode: parsed.shortCode,
            occurredAt: Number.isNaN(when.getTime()) ? new Date() : when,
          });
        } catch (err) {
          logger.warn('analytics-service skipping malformed click event JSON', {
            partition: batch.partition,
            offset: message.offset,
            err: logger.serializeError(err),
          });
        }
      }
      if (!isRunning() || isStale()) return;
      // DB errors throw => offsets stay unresolved => KafkaJS retries the whole batch (safe: idempotent).
      await recordClickBatch(clicks);
      const last = batch.messages[batch.messages.length - 1];
      if (last) resolveOffset(last.offset);
      await heartbeat();
    },
  });

  kafkaConsumerReady = true;
  logger.info('analytics-service kafka consumer started', {
    brokers: KAFKA_BROKERS.join(','),
    topic: KAFKA_ANALYTICS_TOPIC,
    groupId: KAFKA_CONSUMER_GROUP,
  });
}

const KAFKA_START_MAX_ATTEMPTS = 30;
const KAFKA_RETRY_DELAY_MS = 2000;

async function startKafkaConsumerWithRetry() {
  for (let attempt = 1; attempt <= KAFKA_START_MAX_ATTEMPTS; attempt++) {
    try {
      await startKafkaConsumer();
      return;
    } catch (err) {
      logger.warn('analytics-service kafka startup attempt failed', {
        attempt,
        maxAttempts: KAFKA_START_MAX_ATTEMPTS,
        err: logger.serializeError(err),
      });
      kafkaConsumerReady = false;
      if (consumer) {
        try {
          await consumer.disconnect();
        } catch {
          /* ignore */
        }
        consumer = null;
      }
      if (attempt === KAFKA_START_MAX_ATTEMPTS) {
        logger.error('analytics-service kafka consumer failed after retries', {
          err: logger.serializeError(err),
        });
        throw err;
      }
      await sleep(KAFKA_RETRY_DELAY_MS);
    }
  }
}

server.listen(PORT, async () => {
  logger.info('analytics-service listening', { port: PORT });
  try {
    await initDb();
    await startKafkaConsumerWithRetry();
  } catch (err) {
    logger.error('analytics-service failed to start kafka consumer', {
      err: logger.serializeError(err),
    });
  }
});
