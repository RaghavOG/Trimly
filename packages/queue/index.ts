import { Kafka, type Producer } from "kafkajs";

export type ClickEvent = {
  shortCode: string;
  occurredAt: string; // ISO
};

function getKafkaBrokers() {
  const brokers = process.env.KAFKA_BROKERS;
  if (!brokers) throw new Error("Missing KAFKA_BROKERS");
  return brokers
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

function getAnalyticsTopic() {
  return process.env.KAFKA_ANALYTICS_TOPIC ?? "trimly.analytics.clicks";
}

function getDlqTopic() {
  return process.env.KAFKA_ANALYTICS_DLQ_TOPIC ?? "trimly.analytics.dlq";
}

let producer: Producer | null = null;
let producerReady = false;

async function getProducer() {
  if (producer) return producer;
  const kafka = new Kafka({
    clientId: "trimly-redirect-producer",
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

export async function publishClick(event: ClickEvent): Promise<void> {
  const topic = getAnalyticsTopic();
  const payload = JSON.stringify(event);
  const p = await getProducer();
  try {
    await ensureProducerConnected();
    await p.send({
      topic,
      messages: [{ key: event.shortCode, value: payload }],
    });
  } catch (primaryErr) {
    // Never block redirect correctness — but record failure for ops (DLQ + log).
    console.error("[trimly/queue] publishClick failed", primaryErr);
    try {
      await p.send({
        topic: getDlqTopic(),
        messages: [
          {
            key: event.shortCode,
            value: JSON.stringify({
              ...event,
              _failed: true,
              _error: primaryErr instanceof Error ? primaryErr.message : String(primaryErr),
              _failedAt: new Date().toISOString(),
            }),
          },
        ],
      });
    } catch (dlqErr) {
      console.error("[trimly/queue] DLQ publish failed", dlqErr);
    }
  }
}
