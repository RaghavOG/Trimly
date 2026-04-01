import * as pg from "pg";

type PgPool = any;
let pool: PgPool | null = null;

function getDatabaseUrl() {
  const url = process.env.POSTGRES_URL;
  if (!url) throw new Error("Missing POSTGRES_URL");
  return url;
}

export function getPool(): PgPool {
  if (pool) return pool;
  const PoolCtor = (pg as any).Pool;
  if (!PoolCtor) throw new Error("pg.Pool missing");
  pool = new PoolCtor({
    connectionString: getDatabaseUrl(),
  });
  return pool;
}

export async function initDb() {
  const p = getPool();
  await p.query(`
    CREATE TABLE IF NOT EXISTS url_mappings (
      short_code VARCHAR(32) PRIMARY KEY,
      long_url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'deleted')),
      expires_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

export type UrlLookupRow = {
  shortCode: string;
  longUrl: string;
  status: "active" | "disabled" | "deleted";
  expiresAt: Date | null;
};

export async function insertUrlMapping(params: {
  shortCode: string;
  longUrl: string;
  expiresAt: Date | null;
}) {
  const p = getPool();
  await p.query(
    `
    INSERT INTO url_mappings (short_code, long_url, expires_at)
    VALUES ($1, $2, $3)
    `,
    [params.shortCode, params.longUrl, params.expiresAt]
  );
}

export async function getUrlMappingForRedirect(shortCode: string): Promise<UrlLookupRow | null> {
  const p = getPool();
  const res = await p.query(
    `
    SELECT short_code, long_url, status, expires_at
    FROM url_mappings
    WHERE short_code = $1
    `,
    [shortCode]
  );

  if (res.rowCount !== 1) return null;

  const r = res.rows[0];
  return {
    shortCode: r.short_code,
    longUrl: r.long_url,
    status: r.status,
    expiresAt: r.expires_at,
  };
}

export async function disableUrlMapping(shortCode: string) {
  const p = getPool();
  await p.query(
    `
    UPDATE url_mappings
    SET status = 'disabled', updated_at = now()
    WHERE short_code = $1
    `,
    [shortCode]
  );
}

export async function pingDb(): Promise<boolean> {
  const p = getPool();
  await p.query("SELECT 1");
  return true;
}

