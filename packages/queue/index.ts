import { randomUUID } from 'node:crypto';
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

/**
 * Click events are buffered and sent as ONE produce request per batch (default: every 20ms or 500 events).
 * Sending one request per redirect saturates both the redirect process and the broker.
 * Never blocks or fails a redirect: when the buffer is full (broker down) events are dropped and counted.
 */
let dropped = 0;
export function getDroppedClicks() {
  return dropped;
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
      dropped += batch.length;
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
      dropped += batch.length;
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
  flushing = flushing.then(() => flushBatch(batch));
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
  const normalizedEvent: ClickEvent = { ...event, eventId: event.eventId || randomUUID() };
  if (buffer.length >= MAX_BUFFER) {
    dropped++;
    return Promise.resolve();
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
