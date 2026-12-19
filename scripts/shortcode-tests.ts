import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCodec,
  createRangeAllocator,
  KEYSPACE,
  CODE_LENGTH,
} from '../packages/shortcode/index.ts';

describe('shortcode codec', () => {
  const codec = createCodec(0xc0ffee);

  it('always yields fixed-length base62 codes', () => {
    for (let i = 0n; i < 5000n; i++)
      assert.match(codec.encode(i), new RegExp(`^[0-9a-zA-Z]{${CODE_LENGTH}}$`));
  });

  it('is collision-free over 1,000,000 sequential counters', () => {
    const seen = new Set<string>();
    for (let i = 0n; i < 1_000_000n; i++) seen.add(codec.encode(i));
    assert.equal(seen.size, 1_000_000);
  });

  it('is collision-free at the top edge of the keyspace', () => {
    const seen = new Set<string>();
    for (let i = KEYSPACE - 200_000n; i < KEYSPACE; i++) seen.add(codec.encode(i));
    assert.equal(seen.size, 200_000);
  });

  it('round-trips encode/decode', () => {
    for (const c of [0n, 1n, 12345n, 999_999_999n, KEYSPACE - 1n])
      assert.equal(codec.decode(codec.encode(c)), c);
  });

  it('rejects out-of-range counters', () => {
    assert.throws(() => codec.encode(KEYSPACE));
    assert.throws(() => codec.encode(-1n));
  });

  it('sequential counters do not look sequential (unguessable-ish)', () => {
    const a = codec.encode(1n),
      b = codec.encode(2n);
    let same = 0;
    for (let i = 0; i < CODE_LENGTH; i++) if (a[i] === b[i]) same++;
    assert.ok(same < CODE_LENGTH - 2);
  });

  it('different secrets give different mappings', () => {
    assert.notEqual(createCodec(1).encode(5n), createCodec(2).encode(5n));
  });
});

describe('range allocator', () => {
  it('leases once per block and never repeats a counter', async () => {
    let calls = 0,
      cursor = 0n;
    const alloc = createRangeAllocator(async (n) => {
      calls++;
      const start = cursor;
      cursor += BigInt(n);
      return { start, end: cursor };
    }, 1000);
    const seen = new Set<bigint>();
    for (let i = 0; i < 10_500; i++) seen.add(await alloc.nextCounter());
    assert.equal(seen.size, 10_500);
    assert.equal(calls, 11);
  });

  it('concurrent callers across two nodes never collide', async () => {
    let cursor = 0n;
    const lease = async (n: number) => {
      await new Promise((r) => setTimeout(r, 1));
      const start = cursor;
      cursor += BigInt(n);
      return { start, end: cursor };
    };
    const nodes = [createRangeAllocator(lease, 500), createRangeAllocator(lease, 500)];
    const codec = createCodec(7);
    const jobs = Array.from({ length: 6000 }, (_, i) => nodes[i % 2]!.nextCounter());
    const codes = (await Promise.all(jobs)).map((c) => codec.encode(c));
    assert.equal(new Set(codes).size, 6000);
  });
});
