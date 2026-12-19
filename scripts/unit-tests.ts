import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSnowflakeGenerator } from '../packages/snowflakes/index.ts';
import { encodeBase62, decodeBase62 } from '../packages/base62/index.ts';

describe('Base62 codec', () => {
  it('encodes and decodes 0n', () => {
    assert.equal(encodeBase62(0n), '0');
    assert.equal(decodeBase62('0'), 0n);
  });

  it('round-trips small, medium, and 64-bit integers', () => {
    const samples = [
      1n,
      61n,
      62n,
      3843n,
      123456789n,
      (1n << 41n) - 1n,
      (1n << 63n) - 1n, // max signed 64-bit int
    ];
    for (const val of samples) {
      const enc = encodeBase62(val);
      assert.match(enc, /^[0-9a-zA-Z]+$/);
      assert.equal(decodeBase62(enc), val);
    }
  });

  it('encodes max signed 64-bit integer in <= 11 chars', () => {
    const maxSigned64 = (1n << 63n) - 1n;
    const enc = encodeBase62(maxSigned64);
    assert.ok(enc.length <= 11, `expected <= 11 chars, got ${enc.length} (${enc})`);
  });

  it('rejects negative integers', () => {
    assert.throws(() => encodeBase62(-1n), /non-negative/);
  });

  it('rejects empty strings and invalid characters', () => {
    assert.throws(() => decodeBase62(''), /Empty/);
    assert.throws(() => decodeBase62('   '), /Empty/);
    assert.throws(() => decodeBase62('abc!123'), /Invalid base62 character/);
    assert.throws(() => decodeBase62('abc-123'), /Invalid base62 character/);
  });
});

describe('Snowflake generator', () => {
  it('validates machineId range and integrality', () => {
    assert.throws(() => createSnowflakeGenerator({ machineId: -1 }), /out of range/);
    assert.throws(() => createSnowflakeGenerator({ machineId: 1024 }), /out of range/);
    assert.throws(() => createSnowflakeGenerator({ machineId: 1.5 }), /integer/);
    assert.throws(() => createSnowflakeGenerator({ machineId: Number.NaN }), /integer/);
    assert.doesNotThrow(() => createSnowflakeGenerator({ machineId: 0 }));
    assert.doesNotThrow(() => createSnowflakeGenerator({ machineId: 1023 }));
  });

  it('generates strictly increasing unique IDs across sequence overflows', () => {
    const gen = createSnowflakeGenerator({ machineId: 1 });
    const count = 20_000; // > 4096 forces multiple ms rollovers
    const seen = new Set<bigint>();
    let prev = -1n;

    for (let i = 0; i < count; i++) {
      const id = gen.nextId();
      assert.ok(id > prev, `ID must strictly increase: ${id} <= ${prev}`);
      assert.ok(!seen.has(id), `Duplicate ID detected: ${id}`);
      seen.add(id);
      prev = id;
    }
    assert.equal(seen.size, count);
  });

  it('isolates distinct machineIds with zero collisions', () => {
    const idServiceGen = createSnowflakeGenerator({ machineId: 1 });
    const apiFallbackGen = createSnowflakeGenerator({ machineId: 42 });
    const seen = new Set<string>();
    const perNode = 5_000;

    for (let i = 0; i < perNode; i++) {
      const a = encodeBase62(idServiceGen.nextId());
      const b = encodeBase62(apiFallbackGen.nextId());
      assert.ok(!seen.has(a), `Collision on id-service code: ${a}`);
      assert.ok(!seen.has(b), `Collision on api-fallback code: ${b}`);
      seen.add(a);
      seen.add(b);
    }
    assert.equal(seen.size, perNode * 2);
  });

  it('packs machineId in bits 12..21', () => {
    const machineId = 42;
    const gen = createSnowflakeGenerator({ machineId });
    const id = gen.nextId();
    const extractedMachine = Number((id >> 12n) & 0x3ffn);
    assert.equal(extractedMachine, machineId);
  });

  it('throws when system clock moves backwards before epoch', () => {
    const futureEpoch = Date.now() + 60_000;
    const gen = createSnowflakeGenerator({ machineId: 1, epochMs: futureEpoch });
    assert.throws(() => gen.nextId(), /backwards before epoch/);
  });

  it('throws when system clock moves backwards relative to lastTs', () => {
    const realNow = Date.now;
    let fakeTime = 1_750_000_000_000;
    Date.now = () => fakeTime;
    try {
      const gen = createSnowflakeGenerator({ machineId: 7 });
      const first = gen.nextId();
      assert.ok(first > 0n);

      fakeTime -= 5; // simulate 5ms NTP backward jump
      assert.throws(() => gen.nextId(), /moved backwards/);
    } finally {
      Date.now = realNow;
    }
  });
});
