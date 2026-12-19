// Runs against a live stack:  BASE_URL=http://localhost:8080 pnpm exec tsx --test scripts/integration-tests.ts
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const email = `it-${Date.now()}@example.com`;
let token = '';
const J = { 'content-type': 'application/json' };
const post = (path: string, body: unknown, h: Record<string, string> = {}) =>
  fetch(BASE + path, {
    method: 'POST',
    headers: { ...J, ...(token ? { authorization: `Bearer ${token}` } : {}), ...h },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const shorten = async (body: Record<string, unknown>) => {
  const r = await post('/api/v1/shorten', body);
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, string> };
};
const hit = (code: string, h: Record<string, string> = {}) =>
  fetch(`${BASE}/${code}`, { redirect: 'manual', headers: h });

before(async () => {
  const r = await post('/api/v1/auth/signup', {
    email,
    password: 'integration-pass-1',
    displayName: 'IT',
  });
  assert.equal(r.status, 201);
  token = ((await r.json()) as { accessToken: string }).accessToken;
});

describe('shorten', () => {
  it('returns 7-char base62 codes, all unique across 50 concurrent creates', async () => {
    const res = await Promise.all(
      Array.from({ length: 50 }, (_, i) => shorten({ longUrl: `https://example.com/p/${i}` })),
    );
    const codes = res.map((r) => r.json.shortCode!);
    assert.ok(res.every((r) => r.status === 201));
    assert.ok(
      codes.every((c) => /^[0-9a-zA-Z]{7}$/.test(c)),
      codes.find((c) => !/^[0-9a-zA-Z]{7}$/.test(c)),
    );
    assert.equal(new Set(codes).size, 50);
  });
  it('rejects non-http schemes, bad JSON (400) and reserved aliases', async () => {
    assert.equal((await shorten({ longUrl: 'javascript:alert(1)' })).status, 400);
    assert.equal((await shorten({ longUrl: 'ftp://x.com/a' })).status, 400);
    assert.equal((await post('/api/v1/shorten', '{bad')).status, 400);
    assert.equal((await shorten({ longUrl: 'https://a.com', customAlias: 'admin' })).status, 400);
  });
  it('custom alias: first wins, second gets 409', async () => {
    const alias = `al${Date.now().toString(36)}`;
    assert.equal((await shorten({ longUrl: 'https://a.com', customAlias: alias })).status, 201);
    assert.equal((await shorten({ longUrl: 'https://b.com', customAlias: alias })).status, 409);
  });
  it('concurrent same-alias race: exactly one 201', async () => {
    const alias = `race${Date.now().toString(36)}`;
    const r = await Promise.all(
      Array.from({ length: 10 }, () => shorten({ longUrl: 'https://a.com', customAlias: alias })),
    );
    assert.equal(r.filter((x) => x.status === 201).length, 1);
    assert.equal(r.filter((x) => x.status === 409).length, 9);
  });
  it('rejects expiry in the past', async () => {
    assert.equal(
      (
        await shorten({
          longUrl: 'https://a.com',
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        })
      ).status,
      400,
    );
  });
});

describe('redirect', () => {
  it('302s to the long URL', async () => {
    const { json } = await shorten({ longUrl: 'https://example.com/hello' });
    const r = await hit(json.shortCode!);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'https://example.com/hello');
  });
  it('404 for unknown, 400 for malformed code; unknown is negative-cached but still 404', async () => {
    assert.equal((await hit('zzzNoSuch')).status, 404);
    assert.equal((await hit('zzzNoSuch')).status, 404);
    assert.equal((await hit('bad$code')).status, 400);
  });
  it('a code that was 404 becomes live right after creation (negative cache is overwritten)', async () => {
    const alias = `late${Date.now().toString(36)}`;
    assert.equal((await hit(alias)).status, 404);
    await shorten({ longUrl: 'https://example.com/late', customAlias: alias });
    await new Promise((r) => setTimeout(r, 5500)); // L1 TTL is 5s
    assert.equal((await hit(alias)).status, 302);
  });
  it('deleted link stops redirecting within the L1 TTL', async () => {
    const { json } = await shorten({ longUrl: 'https://example.com/del' });
    assert.equal((await hit(json.shortCode!)).status, 302);
    const d = await fetch(`${BASE}/api/v1/${json.shortCode}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(d.status, 204);
    await new Promise((r) => setTimeout(r, 5500));
    assert.equal((await hit(json.shortCode!)).status, 404);
  });
  it('expired link returns 410', async () => {
    const { json } = await shorten({
      longUrl: 'https://example.com/exp',
      expiresAt: new Date(Date.now() + 2500).toISOString(),
    });
    assert.equal((await hit(json.shortCode!)).status, 302);
    await new Promise((r) => setTimeout(r, 8000));
    assert.ok([404, 410].includes((await hit(json.shortCode!)).status));
  });
});

describe('analytics', () => {
  it('counts every click exactly once (batched, idempotent)', async () => {
    const { json } = await shorten({ longUrl: 'https://example.com/count' });
    for (let i = 0; i < 25; i++) await hit(json.shortCode!, { 'x-real-ip': 'ignored' });
    let clicks = 0;
    for (let i = 0; i < 15 && clicks < 25; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const s = await fetch(`${BASE}/api/v1/stats/${json.shortCode}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      clicks = Number(((await s.json()) as { clicks: number }).clicks);
    }
    assert.equal(clicks, 25);
  });
});

describe('abuse', () => {
  it('cannot dodge the rate limiter by spoofing X-Forwarded-For', async () => {
    const { json } = await shorten({ longUrl: 'https://example.com/rl' });
    let limited = 0;
    for (let i = 0; i < 400; i++) {
      const r = await hit(json.shortCode!, { 'x-forwarded-for': `1.2.3.${i % 250}` });
      if (r.status === 429) limited++;
    }
    assert.ok(
      limited > 0,
      'expected some 429s: per-IP limit must not be bypassable via X-Forwarded-For',
    );
  });
});
