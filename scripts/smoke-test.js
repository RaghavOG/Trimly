async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const baseUrl = process.env.BASE_URL || 'http://localhost:8080';
  const email = process.env.TEST_USER_EMAIL || 'dev@example.com';
  const password = process.env.TEST_USER_PASSWORD || 'devpassword123';

  console.log('0) Login/Signup...');
  let accessToken;
  let loginResp = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!loginResp.ok) {
    const signupResp = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, displayName: 'Smoke Test User' }),
    });
    if (!signupResp.ok) throw new Error(`auth failed: HTTP ${signupResp.status}`);
    const signup = await signupResp.json();
    accessToken = signup.accessToken;
  } else {
    const login = await loginResp.json();
    accessToken = login.accessToken;
  }
  if (!accessToken) throw new Error('auth failed: missing access token');

  console.log('1) Creating short URL...');
  const createResp = await fetch(`${baseUrl}/api/v1/shorten`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ longUrl: 'https://example.com' }),
  });
  if (!createResp.ok) throw new Error(`create failed: HTTP ${createResp.status}`);
  const create = await createResp.json();
  const shortCode = create.shortCode;
  const shortUrl = create.shortUrl;
  console.log(`   shortCode=${shortCode}`);
  console.log(`   shortUrl=${shortUrl}`);

  console.log('2) Hitting redirect endpoint (expect 302)...');
  const redirectResp = await fetch(`${baseUrl}/${shortCode}`, { redirect: 'manual' });
  const statusCode = redirectResp.status;
  const location = redirectResp.headers.get('location');
  console.log(`   statusCode=${statusCode}`);
  console.log(`   Location=${location}`);
  if (statusCode !== 302) throw new Error(`expected 302, got ${statusCode}`);

  console.log('3) Fetching stats (click counter)...');
  let clicks = 0;
  for (let i = 0; i < 6; i += 1) {
    // Kafka is async; give the consumer a moment.
    // eslint-disable-next-line no-await-in-loop
    await sleep(2000);
    // eslint-disable-next-line no-await-in-loop
    const statsResp = await fetch(`${baseUrl}/api/v1/stats/${shortCode}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    // eslint-disable-next-line no-await-in-loop
    const stats = await statsResp.json();
    clicks = Number(stats.clicks ?? 0);
    if (clicks >= 1) break;
  }
  if (clicks < 1) throw new Error(`Expected clicks >= 1, got ${clicks}`);
  console.log(`   clicks=${clicks}`);

  console.log('Smoke test complete.');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
