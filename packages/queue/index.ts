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

let producer: Producer | null = null;
let producerReady = false;

async function getProducer() {
  if (producer) return producer;
  const kafka = new Kafka({
    clientId: "trimly-redirect-producer",
    brokers: getKafkaBrokers(),
  });
  producer = kafka.producer();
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
  } catch {
    // Never block redirect correctness.
  }
}


