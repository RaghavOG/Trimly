// Stress test: uniqueness + distribution of the short-code generator at billion..trillion offsets.
import { createCodec, createRangeAllocator, KEYSPACE } from '../packages/shortcode/index.ts';

const codec = createCodec(0xbadc0de);
const WINDOW = 5_000_000;
const offsets: Array<[string, bigint]> = [
  ['0', 0n],
  ['1 billion', 1_000_000_000n],
  ['100 billion', 100_000_000_000n],
  ['1 trillion', 1_000_000_000_000n],
  ['3 trillion', 3_000_000_000_000n],
  ['keyspace end', KEYSPACE - BigInt(WINDOW)],
];
let failures = 0;
const fail = (m: string) => {
  failures++;
  console.error('FAIL', m);
};

for (const [name, off] of offsets) {
  const vals = new Float64Array(WINDOW);
  const t = performance.now();
  for (let i = 0; i < WINDOW; i++) vals[i] = Number(codec.permute(off + BigInt(i)));
  const secs = (performance.now() - t) / 1000;
  const sorted = vals.slice().sort();
  let dup = 0;
  for (let i = 1; i < WINDOW; i++) if (sorted[i] === sorted[i - 1]) dup++;
  // distribution: first character should be ~uniform over 62 buckets (chi-square, 61 dof, threshold 110 ~ p=1e-5)
  const buckets = new Array(62).fill(0);
  for (let i = 0; i < WINDOW; i++) buckets[Math.floor(vals[i]! / (Number(KEYSPACE) / 62))]++;
  const exp = WINDOW / 62;
  const chi = buckets.reduce((s, o) => s + (o - exp) ** 2 / exp, 0);
  const ok = dup === 0 && chi < 110;
  if (!ok) fail(`${name}: dup=${dup} chi2=${chi.toFixed(1)}`);
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} @${name.padEnd(13)} ${WINDOW.toLocaleString()} codes  dups=${dup}  chi2=${chi.toFixed(1)}  ${(WINDOW / secs / 1e6).toFixed(2)} M/s`,
  );
}

// Round-trip 5M random counters over the whole keyspace.
let bad = 0;
for (let i = 0; i < 5_000_000; i++) {
  const c = BigInt(Math.floor(Math.random() * Number(KEYSPACE)));
  if (codec.decode(codec.encode(c)) !== c) bad++;
}
if (bad) fail(`round-trip mismatches: ${bad}`);
console.log(
  `${bad ? 'FAIL' : 'ok  '} round-trip 5,000,000 random counters across full keyspace, mismatches=${bad}`,
);

// 8 "pods" leasing blocks concurrently from one shared counter: no overlap, 4M ids.
(async () => {
  let cursor = 0n,
    leases = 0;
  const lease = async (n: number) => {
    leases++;
    await new Promise((r) => setImmediate(r));
    const start = cursor;
    cursor += BigInt(n);
    return { start, end: cursor };
  };
  const pods = Array.from({ length: 8 }, () => createRangeAllocator(lease, 10_000));
  const per = 500_000;
  const results = await Promise.all(
    pods.map(async (p) => {
      const out = new Float64Array(per);
      for (let i = 0; i < per; i++) out[i] = Number(await p.nextCounter());
      return out;
    }),
  );
  const all = new Float64Array(per * 8);
  results.forEach((r, i) => all.set(r, i * per));
  all.sort();
  let dup = 0;
  for (let i = 1; i < all.length; i++) if (all[i] === all[i - 1]) dup++;
  if (dup) fail(`multi-pod duplicate counters: ${dup}`);
  console.log(
    `${dup ? 'FAIL' : 'ok  '} 8 pods x ${per.toLocaleString()} ids = ${all.length.toLocaleString()} counters, ${leases} DB leases (1 per ${(all.length / leases).toFixed(0)} ids), duplicates=${dup}`,
  );
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL STRESS CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
