/** Tiny in-process LRU with per-entry TTL, for hot redirect keys (avoids the Redis hop). */
export class TtlLru<V> {
  private map = new Map<string, { v: V; exp: number }>();
  constructor(
    private readonly max: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.exp <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key); // refresh recency
    this.map.set(key, e);
    return e.v;
  }

  set(key: string, v: V, ttlMs: number): void {
    if (ttlMs <= 0) return;
    this.map.delete(key);
    this.map.set(key, { v, exp: this.now() + ttlMs });
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  get size(): number {
    return this.map.size;
  }
}

/** Coalesces concurrent calls for the same key into one in-flight promise (cache-stampede guard). */
export function createSingleflight<V>() {
  const inflight = new Map<string, Promise<V>>();
  return (key: string, fn: () => Promise<V>): Promise<V> => {
    const existing = inflight.get(key);
    if (existing) return existing;
    const p = fn().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
}
