import { createClient } from 'redis';

/** Matches `createClient()` return type so assignments stay compatible with redis generics. */
type AppRedisClient = ReturnType<typeof createClient>;

let client: AppRedisClient | null = null;

function getRedisUrl() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error('Missing REDIS_URL');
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
  nextClient.on('error', () => {
    // errors are surfaced via commands; keep process alive in smoke test
  });
  try {
    await nextClient.connect();
    client = nextClient as unknown as AppRedisClient;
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
  return pong === 'PONG';
}

/**
 * Atomic fixed-window rate limit using a Lua script (INCR + EXPIRE in one step).
 * Prevents keys without TTL if the process crashes between INCR and EXPIRE.
 */
const RATE_LIMIT_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
end
return current
`;

export async function rateLimitAllow(
  key: string,
  max: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; count: number }> {
  const c = await getRedisClient();
  const raw = await c.eval(RATE_LIMIT_LUA, {
    keys: [key],
    arguments: [String(Math.max(1, Math.floor(windowSeconds)))],
  });
  const count = typeof raw === 'bigint' ? Number(raw) : Number(raw);
  return { allowed: count <= max, count };
}

export * from './l1.js';
