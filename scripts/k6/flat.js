import http from 'k6/http';
const BASE = __ENV.BASE || 'http://localhost:8080';
const RATE = Number(__ENV.RATE || 1000);
export const options = {
  scenarios: {
    r: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: __ENV.DUR || '30s',
      preAllocatedVUs: 300,
      maxVUs: 1500,
    },
  },
  thresholds: { http_req_failed: ['rate<0.001'], http_req_duration: ['p(95)<100', 'p(99)<250'] },
};
export function setup() {
  const r = http.post(
    `${BASE}/api/v1/auth/signup`,
    JSON.stringify({
      email: `f-${Date.now()}@example.com`,
      password: 'k6-password-1',
      displayName: 'k',
    }),
    { headers: { 'content-type': 'application/json' } },
  );
  const s = http.post(
    `${BASE}/api/v1/shorten`,
    JSON.stringify({ longUrl: 'https://example.com/flat' }),
    {
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${r.json('accessToken')}`,
      },
    },
  );
  return s.json('shortCode');
}
export default function (code) {
  http.get(`${BASE}/${code}`, { redirects: 0 });
}
