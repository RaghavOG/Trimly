// Usage: node scripts/load-redirect.js [baseUrl] [concurrency] [seconds]
const base = process.argv[2] || 'http://localhost:8080';
const conc = Number(process.argv[3] || 50),
  secs = Number(process.argv[4] || 10);
(async () => {
  const login = await (
    await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: process.env.TEST_USER_EMAIL || 'dev@example.com',
        password: process.env.TEST_USER_PASSWORD || 'devpassword123',
      }),
    })
  ).json();
  const r = await (
    await fetch(`${base}/api/v1/shorten`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${login.accessToken}` },
      body: JSON.stringify({ longUrl: 'https://example.com/load' }),
    })
  ).json();
  const url = `${base}/${r.shortCode}`;
  const lat = [];
  let errs = 0,
    limited = 0;
  const end = Date.now() + secs * 1000;
  await Promise.all(
    Array.from({ length: conc }, async () => {
      while (Date.now() < end) {
        const t = performance.now();
        try {
          const x = await fetch(url, {
            redirect: 'manual',
            headers: {
              'x-forwarded-for': `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
            },
          });
          if (x.status === 429) limited++;
          else if (x.status !== 302) errs++;
        } catch {
          errs++;
        }
        lat.push(performance.now() - t);
      }
    }),
  );
  lat.sort((a, b) => a - b);
  const q = (p) => lat[Math.floor(lat.length * p)].toFixed(1);
  console.log(
    `${lat.length} req in ${secs}s = ${(lat.length / secs).toFixed(0)} rps | p50 ${q(0.5)}ms p95 ${q(0.95)}ms p99 ${q(0.99)}ms | errors ${errs} | 429s ${limited}`,
  );
})();
