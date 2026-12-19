import { Kafka, type Producer } from 'kafkajs';

export type NotificationEvent = {
  type:
    | 'welcome'
    | 'link_expiry_warning'
    | 'link_milestone'
    | 'suspicious_traffic'
    | 'password_reset'
    | 'password_changed'
    | 'email_verification';
  userId: string;
  email: string;
  displayName?: string;
  metadata?: {
    resetUrl?: string;
    [key: string]: unknown;
  };
};

function getKafkaBrokers(): string[] | null {
  const brokers = process.env.KAFKA_BROKERS;
  if (!brokers) return null;
  const list = brokers
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return list.length ? list : null;
}

function getNotificationsTopic() {
  return process.env.KAFKA_NOTIFICATIONS_TOPIC ?? 'trimly.notifications';
}

let producer: Producer | null = null;
let producerReady = false;

async function getProducer() {
  if (producer) return producer;
  const kafka = new Kafka({
    clientId: 'trimly-notifications-producer',
    brokers: getKafkaBrokers() ?? [],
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

/** Fire-and-forget notification event for the notification-service consumer. No-op if KAFKA_BROKERS is unset. */
export async function publishNotification(event: NotificationEvent): Promise<void> {
  if (!getKafkaBrokers()) return;
  const topic = getNotificationsTopic();
  const payload = JSON.stringify({ ...event, emittedAt: new Date().toISOString() });
  const p = await getProducer();
  try {
    await ensureProducerConnected();
    await p.send({
      topic,
      messages: [{ key: event.userId, value: payload }],
    });
  } catch (err) {
    console.error('[trimly/queue] publishNotification failed', err);
  }
}
