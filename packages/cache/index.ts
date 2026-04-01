import { createClient, type RedisClientType } from "redis";

let client: RedisClientType | null = null;

function getRedisUrl() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("Missing REDIS_URL");
  return url;
}

export async function getRedisClient(): Promise<RedisClientType> {
  if (client && (client as any).isOpen) return client;

  const nextClient = createClient({
    url: getRedisUrl(),
    socket: {
      connectTimeout: 1000,
      reconnectStrategy: () => false,
    },
  });
  nextClient.on("error", () => {
    // errors are surfaced via commands; keep process alive in smoke test
  });
  try {
    await nextClient.connect();
    client = nextClient;
    return client;
  } catch (err) {
    client = null;
    throw err;
  }
}

export async function getString(key: string): Promise<string | null> {
  const c = await getRedisClient();
  return c.get(key);
}

export async function setString(key: string, value: string, ttlSeconds: number | null) {
  const c = await getRedisClient();
  if (ttlSeconds && ttlSeconds > 0) {
    await c.set(key, value, { EX: ttlSeconds });
  } else {
    await c.set(key, value);
  }
}

export async function delKey(key: string) {
  const c = await getRedisClient();
  await c.del(key);
}

export async function incrClicks(key: string, by = 1) {
  const c = await getRedisClient();
  return c.incrBy(key, by);
}

export async function pingRedis(): Promise<boolean> {
  const c = await getRedisClient();
  const pong = await c.ping();
  return pong === "PONG";
}

