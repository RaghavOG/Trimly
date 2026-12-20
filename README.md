# Trimly

A distributed, read-optimised URL shortener: collision-free short codes generated **without database checks**, a cache-first redirect path, and an asynchronous click-analytics pipeline.

Monorepo (pnpm): `api-service`, `redirect-service`, `id-service` (legacy), `analytics-service`, `notification-service`, `web`, `admin-web`, shared `packages/*`.

## Quick start

```bash
cp .env.example .env            # set JWT_SECRET and SHORTCODE_SECRET for anything non-local
docker compose up -d --build    # postgres, redis, kafka, all services, nginx on :8080
node scripts/smoke-test.js      # signup -> shorten -> 302 -> click recorded
pnpm --filter web dev           # dashboard on :3000, admin-web on :3006
```

If a host port is taken, override it for the run: `API_PORT=3011 KAFKA_PORT=9094 docker compose up -d`.
After recreating containers run `docker compose restart nginx` (nginx resolves upstream IPs at start).

## Screenshots

Home page, then the dashboard, link analytics and admin panel (numbers come from a local load-test account with about 6.9k links and 471k clicks).

![Home page](docs/images/home.png)

| Dashboard                               | Create a link                                     |
| --------------------------------------- | ------------------------------------------------- |
| ![Dashboard](docs/images/dashboard.png) | ![Create link](docs/images/create-link.png)       |
| **My links**                            | **Link analytics**                                |
| ![My links](docs/images/my-links.png)   | ![Link analytics](docs/images/link-analytics.png) |

Admin panel:

| Overview                                          | Links                                               |
| ------------------------------------------------- | --------------------------------------------------- |
| ![Admin overview](docs/images/admin-overview.png) | ![Admin links](docs/images/admin-links.png)         |
| **Users**                                         | **Blocklist**                                       |
| ![Admin users](docs/images/admin-users.png)       | ![Admin blocklist](docs/images/admin-blocklist.png) |

![Admin system health](docs/images/admin-system.png)

Regenerate them with `pnpm screenshots` (headless Chrome; set `SHOT_EMAIL` and `SHOT_PASSWORD` to a local test account to include the dashboard and admin pages).

## Tests

| Command                                                                                                                   | What it covers                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `pnpm exec tsx --test scripts/unit-tests.ts scripts/shortcode-tests.ts scripts/l1-tests.ts`                               | Base62, Snowflake, Feistel codec, range allocator, L1 cache, singleflight                                        |
| `pnpm exec tsx --test scripts/integration-tests.ts`                                                                       | Live stack: shorten, alias races, redirect, delete, expiry, negative cache, XFF spoofing, exactly-once analytics |
| `node --max-old-space-size=4096 node_modules/tsx/dist/cli.mjs scripts/stress-codec.ts`                                    | 30M codes at offsets up to the 3.5T limit, distribution, 8-pod lease simulation                                  |
| `docker run --rm -v "$PWD/scripts/k6:/k6" -e BASE=http://host.docker.internal:8080 grafana/k6 run /k6/redirect-stress.js` | k6 ramp to 8,000 redirects/s with scanner traffic and concurrent creates                                         |

For load tests raise `RATE_LIMIT_SHORTEN_PER_MIN` and `REDIRECT_RATE_LIMIT_PER_MIN`, or every request from one IP is rate limited.

## How a short code is made (no DB lookup)

`counter (leased in blocks of 100k) -> 6-round Feistel permutation on 42 bits -> cycle-walk into [0, 62^7) -> 7-char Base62`

The permutation is a bijection, so distinct counters can never produce the same code. The database is hit once per 100,000 codes (an atomic `UPDATE ... RETURNING`); the primary key is only a safety net. Keyspace: 62^7 = 3.52 trillion codes. Details, math and benchmarks: [docs/11](docs/11_URL_SHORTENER_CASE_STUDIES_AND_PAPER.md).

## Redirect path

`client -> nginx -> per-IP rate limit -> L1 in-process LRU (5s) -> Redis -> Postgres -> 302`

L1 and Redis cache misses for unknown codes too (negative caching), concurrent misses for one code are coalesced into a single lookup (singleflight), and click events are batched into one Kafka produce request per ~20 ms. The redirect service runs one worker per core.

## Capacity: what is measured vs. what is designed

Measured on one 16-core Windows laptop running the whole stack plus the load generator: **503k requests, 0 errors, 3.7k redirects/s sustained average (ramp to 8k)**, p95 21 ms at a steady 1,000/s. That is far above 1 billion clicks/month (about 385/s average, roughly 4k/s at 10x peak). See [docs/12](docs/12_PRODUCTION_SETUP_AND_MIGRATION.md) for what to deploy.

## Designing for 1 trillion clicks per month

This is a read and analytics scaling problem, not an ID-generation problem. The code generator above already handles 3.5 trillion links; what has to change is where redirects run and where clicks go.

| Metric             | Traffic                                                       |
| ------------------ | ------------------------------------------------------------- |
| Monthly clicks     | 1 trillion                                                    |
| Daily              | 33.3 billion                                                  |
| Average per second | about 386,000                                                 |
| 5x peak            | about 1.93 million/s (design for ~2M/s plus failure headroom) |

| Layer                        | Choice                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------- |
| Global traffic               | Cloudflare CDN + Workers, GeoDNS / Anycast                                    |
| Redirect execution           | Edge Workers + a Go redirect service as origin                                |
| L1 / L2 cache                | In-process LRU / Redis Cluster per region                                     |
| Negative lookups             | Bloom filter + negative cache                                                 |
| ID generation                | Segment allocation + Base62, keyed Feistel for unguessable codes              |
| URL store                    | ScyllaDB or DynamoDB (horizontally sharded)                                   |
| Click transport / processing | Regional collectors -> Kafka -> Flink                                         |
| Analytics store              | ClickHouse (aggregates) + S3 Parquet (raw events)                             |
| Protection / ops             | WAF, token-bucket rate limits (Redis Lua), Prometheus + Grafana, multi-region |

**Create:** client -> gateway -> auth -> segment allocator -> Feistel -> Base62 -> distributed DB -> cache warm.

**Redirect:** edge cache hit returns 302 immediately; a miss goes to the regional cache, then the distributed DB, then updates the caches. Do not cache a 302 and forget it: the edge must record or aggregate every click itself, and edits, deletes and expiry need invalidation. Workers KV is eventually consistent, so it cannot be the only source of truth when instant revocation matters.

**Analytics:** edge captures the click, regional collectors batch it, Kafka carries it durably, Flink aggregates by link, country, device and window, ClickHouse serves dashboards, S3 keeps raw history. Never publish and await one Kafka message per redirect. Choose partition keys carefully to avoid hot partitions for viral links.

| Problem                       | Solution                          |
| ----------------------------- | --------------------------------- |
| 2M redirects/s peak           | CDN + edge execution              |
| Too many DB reads             | Multi-tier caching                |
| Millions of nonexistent codes | Bloom filter + negative caching   |
| DB bottleneck                 | Horizontal sharding               |
| Viral links                   | Edge caching + hot-key mitigation |
| Analytics overload            | Kafka + Flink                     |
| Duplicate click events        | Event IDs + idempotent consumers  |
| Regional failure              | Multi-region deployment           |
| Stale cache                   | Versioning + invalidation         |
| Attacks                       | WAF + rate limiting               |

Storage check: at about 100 bytes per event, 10^12 events is about 100 TB/month before replication and indexes, so keep raw events as compressed Parquet with a retention policy and serve dashboards from pre-aggregated tables.

## Documentation

- [Case studies, ID-generation math, benchmarks and findings](docs/11_URL_SHORTENER_CASE_STUDIES_AND_PAPER.md)
- [Production setup and migrating an existing shortener onto Trimly](docs/12_PRODUCTION_SETUP_AND_MIGRATION.md)
- [Known issues and roadmap](docs/13_KNOWN_ISSUES_AND_ROADMAP.md)
- [AWS production setup](docs/10_AWS_PRODUCTION_SETUP.md), [HLD](docs/02_HLD.md), [LLD](docs/03_LLD.md), [API](docs/04_API.md), [runbook](docs/08_RUNBOOK.md)
