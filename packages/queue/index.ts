import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Kafka, type Producer } from 'kafkajs';

export type ClickEvent = {
  eventId?: string;
  shortCode: string;
  occurredAt: string; // ISO
};

function getKafkaBrokers() {
  const brokers = process.env.KAFKA_BROKERS;
  if (!brokers) throw new Error('Missing KAFKA_BROKERS');
  return brokers
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function getAnalyticsTopic() {
  return process.env.KAFKA_ANALYTICS_TOPIC ?? 'trimly.analytics.clicks';
}

function getDlqTopic() {
  return process.env.KAFKA_ANALYTICS_DLQ_TOPIC ?? 'trimly.analytics.dlq';
}

let producer: Producer | null = null;
let producerReady = false;

async function getProducer() {
  if (producer) return producer;
  const kafka = new Kafka({
    clientId: 'trimly-redirect-producer',
    brokers: getKafkaBrokers(),
  });
  producer = kafka.producer({
    retry: {
      retries: 8,
      initialRetryTime: 100,
      maxRetryTime: 30_000,
    },
  });
  return producer;
}

async function ensureProducerConnected() {
  if (producerReady) return;
  const p = await getProducer();
  await p.connect();
  producerReady = true;
}

type Buffered = { key: string; value: string; event: ClickEvent };
const LINGER_MS = Number(process.env.KAFKA_CLICK_LINGER_MS ?? '20');
const MAX_BATCH = Number(process.env.KAFKA_CLICK_MAX_BATCH ?? '500');
const MAX_BUFFER = Number(process.env.KAFKA_CLICK_MAX_BUFFER ?? '50000');
let buffer: Buffered[] = [];
let timer: NodeJS.Timeout | null = null;
let flushing: Promise<void> = Promise.resolve();
/** Events handed to a flush that has not finished yet (counts against MAX_BUFFER so memory stays bounded). */
let inflight = 0;

/**
 * Click events are buffered and sent as ONE produce request per batch (default: every 20ms or 500 events).
 * Sending one request per redirect saturates both the redirect process and the broker.
 * Never blocks or fails a redirect: when the buffer is full (broker down) events are dropped and counted.
 */
let dropped = 0;
export function getDroppedClicks() {
  return dropped;
}

/**
 * Durable spill: when Kafka is unreachable (or the in-memory buffer is full) events are appended to a
 * JSONL file instead of being dropped, then replayed once the broker is back. eventId is preserved,
 * so the analytics consumer's idempotent insert makes replays safe.
 */
const SPILL_DIR = process.env.KAFKA_SPILL_DIR ?? path.join(os.tmpdir(), 'trimly-click-spill');
const SPILL_MAX_BYTES = Number(process.env.KAFKA_SPILL_MAX_BYTES ?? String(256 * 1024 * 1024));
const SPILL_REPLAY_MS = Number(process.env.KAFKA_SPILL_REPLAY_MS ?? '15000');
/** Set KAFKA_SPILL=off to disable disk spill entirely (events are then dropped and counted when Kafka is down and the buffer is full). */
const SPILL_ENABLED = (process.env.KAFKA_SPILL ?? 'on').toLowerCase() !== 'off';
let spilled = 0;
let spillBytes = 0;
let replayTimer: NodeJS.Timeout | null = null;
export function getSpilledClicks() {
  return spilled;
}

async function spill(events: ClickEvent[]) {
  if (events.length === 0) return;
  if (!SPILL_ENABLED) {
    dropped += events.length;
    return;
  }
  const data = events.map((e) => JSON.stringify(e)).join('\n') + '\n';
  if (spillBytes + data.length > SPILL_MAX_BYTES) {
    dropped += events.length;
    return;
  }
  try {
    await fsp.mkdir(SPILL_DIR, { recursive: true });
    await fsp.appendFile(path.join(SPILL_DIR, `clicks-${process.pid}.jsonl`), data);
    spillBytes += data.length;
    spilled += events.length;
    startReplay();
  } catch {
    dropped += events.length;
  }
}

function startReplay() {
  if (replayTimer || !SPILL_ENABLED) return;
  replayTimer = setInterval(() => void replaySpill(), SPILL_REPLAY_MS);
  replayTimer.unref?.();
}

async function replaySpill() {
  let files: string[];
  try {
    files = (await fsp.readdir(SPILL_DIR)).filter((f) => f.endsWith('.jsonl'));
  } catch {
    return;
  }
  // Recover files claimed by a worker that died mid-replay (older than 5 minutes).
  const dir = SPILL_DIR;
  for (const f of await fsp.readdir(dir).catch(() => [] as string[])) {
    if (!f.includes('.jsonl.replaying-')) continue;
    const st = await fsp.stat(path.join(dir, f)).catch(() => null);
    if (st && Date.now() - st.mtimeMs > 5 * 60_000) {
      await fsp
        .rename(path.join(dir, f), path.join(dir, f.replace(/\.replaying-.*$/, '')))
        .catch(() => {});
    }
  }
  for (const f of files) {
    // Claim the file atomically so two workers never replay the same one.
    const claimed = path.join(SPILL_DIR, `${f}.replaying-${process.pid}`);
    try {
      await fsp.rename(path.join(SPILL_DIR, f), claimed);
    } catch {
      continue;
    }
    try {
      const lines = (await fsp.readFile(claimed, 'utf8')).split('\n').filter(Boolean);
      await ensureProducerConnected();
      const p = await getProducer();
      for (let i = 0; i < lines.length; i += MAX_BATCH) {
        const chunk = lines.slice(i, i + MAX_BATCH);
        await p.send({
          topic: getAnalyticsTopic(),
          messages: chunk.map((l) => ({ key: (JSON.parse(l) as ClickEvent).shortCode, value: l })),
        });
      }
      await fsp.unlink(claimed);
      spillBytes = 0;
    } catch {
      producerReady = false;
      // Broker still down: put the file back for the next attempt.
      await fsp
        .rename(claimed, path.join(SPILL_DIR, `${f.replace(/\.replaying.*$/, '')}`))
        .catch(() => {});
      return;
    }
  }
}

async function flushBatch(batch: Buffered[]) {
  if (batch.length === 0) return;
  try {
    await ensureProducerConnected();
    const p = await getProducer();
    await p.send({
      topic: getAnalyticsTopic(),
      messages: batch.map((b) => ({ key: b.key, value: b.value })),
    });
  } catch (primaryErr) {
    const wasConnected = producerReady;
    producerReady = false;
    console.error(
      '[trimly/queue] click batch failed',
      batch.length,
      primaryErr instanceof Error ? primaryErr.message : primaryErr,
    );
    if (!wasConnected) {
      await spill(batch.map((b) => b.event));
      return;
    }
    try {
      const p = await getProducer();
      await p.send({
        topic: getDlqTopic(),
        messages: batch.map((b) => ({
          key: b.key,
          value: JSON.stringify({
            ...b.event,
            _failed: true,
            _error: primaryErr instanceof Error ? primaryErr.message : String(primaryErr),
            _failedAt: new Date().toISOString(),
          }),
        })),
      });
    } catch (dlqErr) {
      await spill(batch.map((b) => b.event));
      console.error('[trimly/queue] DLQ publish failed', dlqErr);
    }
  }
}

function scheduleFlush() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushNow();
  }, LINGER_MS);
  timer.unref?.();
}

function flushNow(): Promise<void> {
  const batch = buffer;
  buffer = [];
  inflight += batch.length;
  flushing = flushing
    .then(() => flushBatch(batch))
    .finally(() => {
      inflight -= batch.length;
    });
  return flushing;
}

/** Flush on shutdown so a rolling deploy does not lose the last few events. */
export async function flushClicks(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  await flushNow();
}

export function publishClick(event: ClickEvent): Promise<void> {
  startReplay();
  const normalizedEvent: ClickEvent = { ...event, eventId: event.eventId || randomUUID() };
  if (buffer.length + inflight >= MAX_BUFFER) {
    return spill([normalizedEvent]);
  }
  buffer.push({
    key: normalizedEvent.shortCode,
    value: JSON.stringify(normalizedEvent),
    event: normalizedEvent,
  });
  if (buffer.length >= MAX_BATCH) {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    void flushNow();
  } else {
    scheduleFlush();
  }
  return Promise.resolve();
}
