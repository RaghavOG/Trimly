export type ClickEvent = {
  shortCode: string;
  occurredAt: string; // ISO
  // Keep payload minimal for smoke test.
};

function analyticsBaseUrl() {
  const base = process.env.ANALYTICS_URL;
  if (!base) throw new Error("Missing ANALYTICS_URL");
  return base.replace(/\/+$/, "");
}

export async function publishClick(event: ClickEvent): Promise<void> {
  // Smoke-test queue implementation: call analytics-service directly.
  // In production this would be Kafka/RabbitMQ publishing.
  const url = `${analyticsBaseUrl()}/internal/click`;
  await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(event),
  }).catch(() => {
    // Never block redirect correctness in the smoke test.
  });
}

