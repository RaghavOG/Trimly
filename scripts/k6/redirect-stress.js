// docker run --rm -v "$PWD/scripts/k6:/k6" -e BASE=http://host.docker.internal:8080 grafana/k6 run /k6/redirect-stress.js
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE = __ENV.BASE || 'http://localhost:8080';
const N = Number(__ENV.LINKS || 1000);
const bad = new Counter('unexpected_status');

http.setResponseCallback(http.expectedStatuses(302, 404, 201));

export const options = {
  scenarios: {
    redirects: {
      executor: 'ramping-arrival-rate',
      exec: 'redirect',
      startRate: 500,
      timeUnit: '1s',
      preAllocatedVUs: 200,
      maxVUs: 1500,
      stages: [
        { target: 2000, duration: '20s' },
        { target: 5000, duration: '30s' },
        { target: 8000, duration: '30s' },
        { target: 8000, duration: '30s' },
        { target: 500, duration: '10s' },
      ],
    },
    creates: {
      executor: 'constant-arrival-rate',
      exec: 'create',
      rate: 50,
      timeUnit: '1s',
      duration: '120s',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  thresholds: {
    'http_req_duration{scenario:redirects}': ['p(95)<100', 'p(99)<250'],
    'http_req_failed{scenario:redirects}': ['rate<0.001'],
    unexpected_status: ['count==0'],
  },
};

export function setup() {
  const email = `k6-${Date.now()}@example.com`;
  const r = http.post(
    `${BASE}/api/v1/auth/signup`,
    JSON.stringify({ email, password: 'k6-password-1', displayName: 'k6' }),
    { headers: { 'content-type': 'application/json' } },
  );
  const token = r.json('accessToken');
  const codes = [];
  for (let i = 0; i < N; i++) {
    const s = http.post(
      `${BASE}/api/v1/shorten`,
      JSON.stringify({ longUrl: `https://example.com/k6/${i}` }),
      { headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` } },
    );
    codes.push(s.json('shortCode'));
  }
  return { token, codes };
}

// Zipf-ish: index = N * u^3 concentrates traffic on the first few links, like viral links.
const pick = (codes) => codes[Math.floor(codes.length * Math.pow(Math.random(), 3))];

export function redirect(d) {
  const scanner = Math.random() < 0.05;
  const code = scanner ? `zz${Math.floor(Math.random() * 1e6).toString(36)}` : pick(d.codes);
  const res = http.get(`${BASE}/${code}`, {
    redirects: 0,
    tags: { kind: scanner ? 'scanner' : 'hot' },
  });
  const want = scanner ? 404 : 302;
  if (res.status !== want) bad.add(1);
  check(res, { ok: (r) => r.status === want });
}

export function create(d) {
  const res = http.post(
    `${BASE}/api/v1/shorten`,
    JSON.stringify({ longUrl: `https://example.com/new/${Math.random()}` }),
    {
      headers: { 'content-type': 'application/json', authorization: `Bearer ${d.token}` },
      tags: { scenario: 'creates' },
    },
  );
  check(res, { created: (r) => r.status === 201 });
}
