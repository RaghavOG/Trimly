import { encodeBase62, decodeBase62 } from '@trimly/base62';

/**
 * Collision-free, DB-check-free short codes.
 *
 *   counter (unique by construction)  ->  Feistel permutation (bijection, looks random)
 *                                     ->  cycle-walk into [0, 62^7)  ->  7-char Base62
 *
 * Uniqueness proof: counter -> permute is 1-to-1, so distinct counters always yield
 * distinct codes. No SELECT-before-INSERT is needed; the PK is only a safety net.
 */

export const CODE_LENGTH = 7;
export const KEYSPACE = 62n ** BigInt(CODE_LENGTH); // 3,521,614,606,208
const HALF_BITS = 21;
const HALF_MASK = (1 << HALF_BITS) - 1;
const ROUNDS = 6;

function roundFn(x: number, key: number): number {
  let h = (x ^ key) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return h & HALF_MASK;
}

function roundKeys(secret: number): number[] {
  const keys: number[] = [];
  let s = secret >>> 0;
  for (let i = 0; i < ROUNDS; i++) {
    s = (Math.imul(s ^ (s >>> 16), 0x45d9f3b) + i + 1) >>> 0;
    keys.push(s);
  }
  return keys;
}

/** Bijection on [0, 2^42). */
function permute42(value: bigint, keys: number[]): bigint {
  let l = Number((value >> BigInt(HALF_BITS)) & BigInt(HALF_MASK));
  let r = Number(value & BigInt(HALF_MASK));
  for (const k of keys) {
    const next = (l ^ roundFn(r, k)) & HALF_MASK;
    l = r;
    r = next;
  }
  return (BigInt(l) << BigInt(HALF_BITS)) | BigInt(r);
}

function unpermute42(value: bigint, keys: number[]): bigint {
  let l = Number((value >> BigInt(HALF_BITS)) & BigInt(HALF_MASK));
  let r = Number(value & BigInt(HALF_MASK));
  for (let i = keys.length - 1; i >= 0; i--) {
    const prev = (r ^ roundFn(l, keys[i]!)) & HALF_MASK;
    r = l;
    l = prev;
  }
  return (BigInt(l) << BigInt(HALF_BITS)) | BigInt(r);
}

export function createCodec(secret: number) {
  const keys = roundKeys(secret);
  return {
    /** counter in [0, 62^7) -> permuted value in [0, 62^7) (before Base62). */
    permute(counter: bigint): bigint {
      if (counter < 0n || counter >= KEYSPACE) throw new Error('counter out of keyspace');
      let v = permute42(counter, keys);
      while (v >= KEYSPACE) v = permute42(v, keys); // cycle-walking keeps it a bijection
      return v;
    },
    /** counter in [0, 62^7) -> 7-char code. */
    encode(counter: bigint): string {
      return encodeBase62(this.permute(counter)).padStart(CODE_LENGTH, '0');
    },
    decode(code: string): bigint {
      let v = decodeBase62(code);
      v = unpermute42(v, keys);
      while (v >= KEYSPACE) v = unpermute42(v, keys);
      return v;
    },
  };
}

export type LeaseFn = (size: number) => Promise<{ start: bigint; end: bigint }>;

/**
 * Hands out counters from an in-memory block; hits the lease source (one atomic
 * `UPDATE ... RETURNING` or Redis INCRBY) once per `blockSize` codes. A crash only
 * wastes the unused remainder of the block - never reuses it.
 */
export function createRangeAllocator(lease: LeaseFn, blockSize = 100_000) {
  let next = 0n;
  let end = 0n;
  let pending: Promise<void> | null = null;

  async function refill() {
    const r = await lease(blockSize);
    if (r.end <= r.start) throw new Error('invalid lease');
    next = r.start;
    end = r.end;
  }

  return {
    async nextCounter(): Promise<bigint> {
      while (next >= end) {
        pending ??= refill().finally(() => {
          pending = null;
        });
        await pending;
      }
      return next++;
    },
  };
}
