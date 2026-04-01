export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

export function getEnv(name: string, defaultValue: string) {
  return process.env[name] ?? defaultValue;
}

