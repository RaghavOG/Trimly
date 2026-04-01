const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function encodeBase62(value: bigint): string {
  if (value < 0n) throw new Error("Base62 encoding only supports non-negative integers");
  if (value === 0n) return "0";

  const base = BigInt(ALPHABET.length);
  let n = value;
  let out = "";

  while (n > 0n) {
    const rem = Number(n % base);
    out = ALPHABET[rem] + out;
    n = n / base;
  }
  return out;
}

export function decodeBase62(encoded: string): bigint {
  const s = encoded.trim();
  if (!s.length) throw new Error("Empty base62 string");

  const base = BigInt(ALPHABET.length);
  let n = 0n;
  for (const ch of s) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error(`Invalid base62 character: ${ch}`);
    n = n * base + BigInt(idx);
  }
  return n;
}

