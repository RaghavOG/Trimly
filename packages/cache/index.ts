import { createClient } from "redis";

/** Matches `createClient()` return type so assignments stay compatible with redis generics. */
type AppRedisClient = ReturnType<typeof createClient>;

let client: AppRedisClient | null = null;

function getRedisUrl() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("Missing REDIS_URL");
  return url;
}

export async function getRedisClient(): Promise<AppRedisClient> {
  if (client?.isOpen) return client;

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
    return nextClient;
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

/**
 * Fixed-window rate limit using INCR + EXPIRE.
 * First request in the window sets TTL; subsequent requests increment until max is exceeded.
 */
export async function rateLimitAllow(
  key: string,
  max: number,
  windowSeconds: number
): Promise<{ allowed: boolean; count: number }> {
  const c = await getRedisClient();
  const raw = await c.incr(key);
  const count = typeof raw === "bigint" ? Number(raw) : raw;
  if (count === 1) {
    await c.expire(key, windowSeconds);
  }
  return { allowed: count <= max, count };
}

