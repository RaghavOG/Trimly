import { createSnowflakeGenerator } from '../packages/snowflakes/index.ts';
import { encodeBase62 } from '../packages/base62/index.ts';
import { createCodec } from '../packages/shortcode/index.ts';
import { createHash } from 'node:crypto';

const N = 1_000_000;
function bench(name: string, fn: (i: number) => string) {
  const t = process.hrtime.bigint();
  let len = 0;
  for (let i = 0; i < N; i++) len += fn(i).length;
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  console.log(
    `${name.padEnd(34)} ${(((N / ms) * 1000) / 1e6).toFixed(2)} M ids/s  avg len ${(len / N).toFixed(1)}`,
  );
}
const sf = createSnowflakeGenerator({ machineId: 1 });
bench('snowflake + base62', () => encodeBase62(sf.nextId()));
const codec = createCodec(42);
bench('counter + feistel + base62 (7ch)', (i) => codec.encode(BigInt(i)));
bench('sha256(url).slice(0,7) [naive]', (i) =>
  createHash('sha256')
    .update('u' + i)
    .digest('base64url')
    .slice(0, 7),
);

// Birthday-paradox demo for truncated hashes in the 62^7 space
const seen = new Set<string>();
let n = 0;
for (;;) {
  n++;
  const c = createHash('sha256')
    .update('x' + n)
    .digest('base64url')
    .replace(/[-_]/g, 'a')
    .slice(0, 7);
  if (seen.has(c)) break;
  seen.add(c);
}
console.log(
  `truncated-hash first collision after ${n.toLocaleString()} URLs (feistel: 0 collisions up to 3.5T)`,
);
