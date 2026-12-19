import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TtlLru, createSingleflight } from '../packages/cache/l1.ts';

describe('TtlLru', () => {
  it('expires entries by TTL', () => {
    let t = 0;
    const c = new TtlLru<string>(10, () => t);
    c.set('a', '1', 100);
    assert.equal(c.get('a'), '1');
    t = 100;
    assert.equal(c.get('a'), undefined);
    assert.equal(c.size, 0);
  });
  it('evicts least-recently-used when full', () => {
    const c = new TtlLru<number>(2, () => 0);
    c.set('a', 1, 1000);
    c.set('b', 2, 1000);
    c.get('a'); // a is now most recent
    c.set('c', 3, 1000);
    assert.equal(c.get('b'), undefined);
    assert.equal(c.get('a'), 1);
    assert.equal(c.get('c'), 3);
  });
  it('never exceeds max size under churn', () => {
    const c = new TtlLru<number>(1000, () => 0);
    for (let i = 0; i < 100_000; i++) c.set(`k${i}`, i, 1000);
    assert.equal(c.size, 1000);
  });
  it('ignores non-positive TTL', () => {
    const c = new TtlLru<number>(5, () => 0);
    c.set('a', 1, 0);
    assert.equal(c.get('a'), undefined);
  });
});

describe('singleflight', () => {
  it('runs the loader once for 1000 concurrent callers', async () => {
    const sf = createSingleflight<number>();
    let calls = 0;
    const load = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
      return 42;
    };
    const res = await Promise.all(Array.from({ length: 1000 }, () => sf('k', load)));
    assert.equal(calls, 1);
    assert.ok(res.every((x) => x === 42));
  });
  it('allows a new load after completion and after failure', async () => {
    const sf = createSingleflight<number>();
    await assert.rejects(
      sf('k', async () => {
        throw new Error('x');
      }),
    );
    assert.equal(await sf('k', async () => 7), 7);
  });
});
