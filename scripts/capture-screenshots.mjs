// Captures README screenshots with headless Chrome (no extra dependencies, uses the DevTools protocol).
//   node scripts/capture-screenshots.mjs            -> public pages only
//   SHOT_EMAIL=... SHOT_PASSWORD=... node scripts/capture-screenshots.mjs   -> also dashboard + admin pages
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const WEB = process.env.WEB_URL ?? 'http://localhost:3100';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3006';
const API = process.env.API_URL ?? 'http://localhost:8080';
const OUT = process.env.OUT_DIR ?? 'docs/images';
const CHROME =
  process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
mkdirSync(OUT, { recursive: true });

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'trimly-shot-'))}`,
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('Chrome did not start');
}

const ws = new WebSocket(await connect());
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg);
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const myId = ++id;
    pending.set(myId, resolve);
    ws.send(JSON.stringify({ id: myId, method, params }));
  });

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1440,
  height: 900,
  deviceScaleFactor: 1,
  mobile: false,
});
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

async function go(url, wait = 2500) {
  await send('Page.navigate', { url });
  await sleep(wait);
}
async function prepare() {
  // Trigger scroll-based animations and hide the Next.js dev badge.
  await send('Runtime.evaluate', {
    expression: `(async () => {
      const st = document.createElement('style');
      st.textContent = 'nextjs-portal{display:none!important}';
      document.head.appendChild(st);
      const h = document.documentElement.scrollHeight;
      for (let y = 0; y < h; y += 400) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); }
      window.scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 600));
    })()`,
    awaitPromise: true,
  });
}
async function shot(name, { full = false } = {}) {
  await prepare();
  let clip;
  if (full) {
    const { result } = await send('Page.getLayoutMetrics');
    const s = result.cssContentSize;
    clip = { x: 0, y: 0, width: s.width, height: Math.min(s.height, 3200), scale: 1 };
  }
  const { result } = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: full,
    ...(clip ? { clip } : {}),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(result.data, 'base64'));
  console.log('saved', name);
}
async function setStorage(origin, entries) {
  await go(origin, 800);
  for (const [k, v] of Object.entries(entries)) {
    await send('Runtime.evaluate', {
      expression: `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)})`,
    });
  }
}

try {
  await go(WEB, 3500);
  await shot('home', { full: true });

  const email = process.env.SHOT_EMAIL;
  const password = process.env.SHOT_PASSWORD;
  if (email && password) {
    const res = await fetch(`${API}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) throw new Error(`login failed (${res.status})`);
    const t = await res.json();

    await setStorage(WEB, {
      trimly_access_token: t.accessToken,
      trimly_refresh_token: t.refreshToken,
    });
    for (const [name, p] of [
      ['dashboard', '/dashboard'],
      ['create-link', '/dashboard/create'],
      ['my-links', '/dashboard/links'],
      ['link-analytics', '/dashboard/analytics'],
    ]) {
      await go(`${WEB}${p}`, 8000);
      await shot(name, { full: true });
    }

    await setStorage(ADMIN, {
      trimly_admin_access_token: t.accessToken,
      trimly_admin_refresh_token: t.refreshToken,
    });
    for (const tab of ['overview', 'links', 'users', 'blocklist', 'system']) {
      await send('Runtime.evaluate', {
        expression: `localStorage.setItem('trimly_admin_tab', '${tab}')`,
      });
      await go(`${ADMIN}/admin`, 3500);
      await shot(`admin-${tab}`);
    }
  } else {
    console.log('Set SHOT_EMAIL and SHOT_PASSWORD to also capture dashboard and admin pages.');
  }
} finally {
  ws.close();
  chrome.kill();
}
