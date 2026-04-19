import { Kafka } from "kafkajs";

function getKafkaBrokers() {
  const brokers = process.env.KAFKA_BROKERS;
  if (!brokers) return null;
  return brokers
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Returns true if brokers respond; false if Kafka is optional and not configured. */
export async function pingKafka(): Promise<{ ok: boolean; skipped: boolean; error?: string }> {
  const brokers = getKafkaBrokers();
  if (!brokers?.length) {
    return { ok: true, skipped: true };
  }
  const kafka = new Kafka({
    clientId: "trimly-kafka-ping",
    brokers,
  });
  const admin = kafka.admin();
  try {
    await admin.connect();
    await admin.fetchTopicMetadata({ topics: [] });
    await admin.disconnect();
    return { ok: true, skipped: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      await admin.disconnect();
    } catch {
      /* ignore */
    }
    return { ok: false, skipped: false, error: message };
  }
}
