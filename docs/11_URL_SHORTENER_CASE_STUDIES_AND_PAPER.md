# URL Shortener Systems: Architecture, Case Studies, and Zero-Conflict Scaling to Trillions of Links

_Prepared for **Trimly** — combines a full audit of the codebase, real-world case studies (Bitly, Twitter Snowflake, KGS), collision-free ID generation math, and ultra-low-latency redirect engineering._

---

## 1. Executive Summary

A production URL shortener looks deceptively simple—map a short code to a long URL—but at scale it has two extreme constraints:

1. **Write path:** Generate globally unique, compact, URL-safe short codes at thousands to millions of writes/sec **without checking the database before inserting**.
2. **Read path:** Serve redirects at **100:1 to 1,000:1 read/write ratios** with sub-10ms latency while collecting durable analytics **without slowing down the redirect**.

Trimly already implements the right foundational blueprint:

- **Stateless API Service** (`apps/api-service`) for auth, validation, link CRUD, rate limits, and cache warming.
- **Dedicated ID Generator** (`apps/id-service`) using **64-bit Snowflake + Base62**, with a **local Snowflake fallback** inside `api-service` (distinct `MACHINE_ID`) so link creation stays alive even if `id-service` goes down.
- **Dedicated Redirect Service** (`apps/redirect-service`) serving Redis-first with Postgres fallback and fail-open rate limiting.
- **Asynchronous Analytics Pipeline** via **Kafka → Analytics Service → Postgres** with a Dead-Letter Queue (DLQ) and idempotent inserts (`ON CONFLICT (event_id) DO NOTHING`).

---

## 2. How Trimly Works Today (Data Flow)

### Write Path (`POST /api/v1/shorten`)

```text
Client
  → Nginx (:8080)
  → API Service (:3001)
      1. JWT auth check (short-lived access token + refresh rotation)
      2. Redis atomic rate limit (rate:shorten:{userId})
      3. URL validation (http/https only) + expiry check (must be future)
      4. If customAlias: validate regex + reserved word list → lowercase
         Else: GET id-service:3003/internal/id (timeout → local Snowflake fallback)
      5. INSERT INTO url_mappings (short_code PK enforces final uniqueness)
      6. Best-effort Redis cache warm: SET url:{shortCode} longUrl [EX ttl]
  ← 201 Created { shortUrl, shortCode, expiresAt }
```

### Read Path (`GET /{shortCode}`)

```text
Client
  → Nginx (:8080)
  → Redirect Service (:3002)
      1. Regex gate: /^[A-Za-z0-9_-]{1,32}$/
      2. Redis rate limit (rate:redirect:{ip}, fail-open if Redis is down)
      3. Redis GET url:{shortCode}
         • Hit  → skip DB
         • Miss → Postgres SELECT → verify active & not expired → warm Redis
      4. Validate target protocol (http/https)
      5. Fire-and-forget Kafka publishClick({ eventId, shortCode, occurredAt })
  ← 302 Found (Location: longUrl)
```

### Analytics Path (Async)

```text
Redirect Service → Kafka (trimly.analytics.clicks; DLQ on failure)
                 → Analytics Service (consumer group: trimly-analytics-group)
                 → Postgres Transaction:
                     INSERT analytics_events (event_id PK) ON CONFLICT DO NOTHING
                     UPSERT analytics_daily_aggregate (short_code, day) +1
```

---

## 3. The Math of Millions, Billions, and Trillions of Unique URLs

### 3.1 Base62 Keyspace

Using the URL-safe Base62 alphabet `[0-9a-zA-Z]` (62 characters):

| Code Length  | Total Unique Codes ($62^L$) | Scale                                              |
| :----------- | --------------------------: | :------------------------------------------------- |
| 4 chars      |                  14,776,336 | ~14.7 Million                                      |
| 5 chars      |                 916,132,832 | ~916 Million                                       |
| 6 chars      |              56,800,235,584 | ~56.8 Billion                                      |
| **7 chars**  |       **3,521,614,606,208** | **~3.52 Trillion**                                 |
| 8 chars      |         218,340,105,584,896 | ~218 Trillion                                      |
| **11 chars** |    **$5.2 \times 10^{19}$** | Covers all signed 64-bit integers (`9.22 × 10^18`) |

> **Key insight for Trimly:** Trimly's Snowflake ID is a 63-bit positive integer. Encoded in Base62, it produces **10–11 character** codes (guaranteed collision-free for ~69.7 years from the 2021-01-01 epoch). If you want **7-character** codes (3.52 trillion), switch to **Range/Segment Allocation + Base62 (+ optional Feistel permutation)** described in Section 4.

### 3.2 Why Hash + Truncation Fails (The Birthday Paradox)

A common beginner mistake is `base62(sha256(longUrl)).slice(0, 7)` and checking Postgres for collisions.

By the **Birthday Paradox**, the probability of a collision crosses 50% at roughly $\sqrt{2 \ln(2) \cdot N} \approx 1.177\sqrt{N}$:

- For **6-char** space ($56.8B$), collisions start hitting 50% around **~280,000 URLs** (not 56 billion!).
- For **7-char** space ($3.52T$), collisions hit 50% around **~2.2 million URLs**!
- Every collision forces a retry loop (`SELECT` → collide → re-salt → `INSERT`), destroying write latency and hammering the database.

**Verdict:** Never rely on truncated hashes for high-throughput shortening.

### 3.3 Why DB `AUTO_INCREMENT` Fails at Scale

A single Postgres sequence or `SERIAL`/`IDENTITY` column forces every write across every region to serialize through one database leader:

- Network RTT per ID allocation kills throughput.
- Single point of failure (SPOF).
- Hard to shard across regions.

---

## 4. Generating Unique URLs With ZERO Database Checks

### Approach A: 64-bit Snowflake + Base62 (What Trimly Uses)

```text
┌─────────┬──────────────────────────────┬───────────────┬──────────────┐
│ 1 bit   │ 41 bits                      │ 10 bits       │ 12 bits      │
│ sign=0  │ timestamp (ms since epoch)   │ machineId     │ sequence     │
└─────────┴──────────────────────────────┴───────────────┴──────────────┘
```

- **Throughput:** `4,096 IDs/ms/node` = **4,096,000 IDs/second per node**. With 1,024 nodes → **>4 billion IDs/second** globally with **zero DB or network checks**.
- **Uniqueness guarantee:**
  - _Spatial:_ distinct `machineId` (0..1023) per node.
  - _Temporal:_ monotonic ms timestamp (must reject NTP clock rollback!).
  - _Sequential:_ 12-bit counter within the same ms (spins to next ms on overflow).
- **Trade-offs:**
  - Produces 10–11 char Base62 codes (not 6–7 chars).
  - Predictable/time-sortable (reveals creation time & volume).
  - Requires unique `machineId` leasing in auto-scaling clusters (Kubernetes/ECS).

### Approach B: Segment / Range Allocation (Hi-Lo Counter) — Best for 6–7 Char Codes

Instead of calling the DB for _every_ URL, each API node leases a **block of 1,000,000 integers** once every few minutes/hours:

```sql
UPDATE id_segments
SET max_id = max_id + step
WHERE biz_tag = 'url'
RETURNING max_id - step AS range_start, max_id AS range_end;
```

- API node keeps `(current, range_end)` **in RAM**.
- Each shorten request simply does `const id = current++` (~10 nanoseconds, zero DB checks!).
- Encode with Base62 → **starts at 1 char, stays ≤ 7 chars for 3.52 trillion URLs!**
- On pod crash, unused IDs in the current block are simply discarded (tiny gaps are harmless).
- **No clock-drift problem**, **no machineId limit**.

### Approach C: Pre-generated Key Generation Service (KGS)

A background job pre-generates random unique 7-char strings and stores them in a `unused_keys` table/queue.

- API nodes load batches of 10,000 keys into RAM or pop from Redis (`SPOP`).
- **Pros:** Non-sequential, unguessable codes; zero DB checks on the hot path.
- **Cons:** Extra storage + background refill + operational complexity to ensure a key is never handed to two nodes.

### Approach D: Format-Preserving Permutation (Feistel Cipher / Hashids)

Pair **Approach B (Segment Allocation)** with a **bijective (1-to-1) permutation** (a 6-round Feistel network on a 42-bit space, $2^{42} \approx 4.4$T). **Correction:** $2^{42} > 62^7 \approx 3.52$T, so permuted values can need 8 characters. Fix with _cycle-walking_: re-apply the permutation while the result is $\ge 62^7$ (about 1.25 iterations on average). This stays a bijection on $[0, 62^7)$:

1. `seqId = localSegmentCounter++` (strictly unique, 0 DB checks)
2. `scrambled = feistelPermute42(seqId, secretKey)` (1-to-1 bijection → mathematically **zero collisions**, looks totally random!)
3. `shortCode = encodeBase62(scrambled)` (always **≤ 7 characters**, unguessable!)

This is the gold standard for combining **short length**, **unguessability**, **zero collisions**, and **zero DB checks per write**.

### Comparison Matrix

| Approach                        | Code Length     |    Zero DB Check/Write?     | Unguessable? |      Clock Drift Risk       | Operational Complexity |
| :------------------------------ | :-------------- | :-------------------------: | :----------: | :-------------------------: | :--------------------- |
| Truncated SHA-256/MD5           | 6–7 chars       |  ❌ (needs check + retry)   |      ✅      |            None             | Low (fails at scale)   |
| **Snowflake + Base62 (Trimly)** | **10–11 chars** |           **✅**            |      ❌      | **Medium** (guard required) | **Low**                |
| **Segment Allocation + Base62** | **1–7 chars**   | **✅** (1 DB call / 1M IDs) |      ❌      |          **None**           | **Low**                |
| **Segment + Feistel + Base62**  | **7 chars**     |           **✅**            |    **✅**    |          **None**           | **Medium**             |
| KGS (Pre-gen pool)              | 6–7 chars       |        ✅ (batched)         |      ✅      |            None             | High                   |

---

## 5. Real-World Case Studies

### Case Study 1: Bitly — Read-Heavy Redirects & Decoupled Analytics

- **Workload:** Heavily skewed read/write ratio (100:1+), billions of links, billions of monthly clicks.
- **Key Lessons:**
  1. **Cache is the primary read path:** Hot links live in memory (Redis clusters + CDN edge PoPs). Only cold links touch the durable store.
  2. **Never write analytics synchronously on redirect:** Clicks are pushed onto a durable message bus (Kafka/equivalent) and processed asynchronously into aggregate stores.
  3. **302 vs 301:** `301 Moved Permanently` lets browsers cache redirects forever (great for latency, _destroys_ analytics visibility and makes link updates/deletes impossible). `302 Found` ensures hits always reach the server for accurate analytics, expiry enforcement, and instant invalidation—exactly what Trimly does.

### Case Study 2: Twitter Snowflake — Replacing MySQL Auto-Increment

- **Problem:** MySQL auto-increment couldn't survive sharding and became a global write bottleneck. UUIDv4 (128-bit random) doubled storage and destroyed B-Tree index locality (random inserts cause constant page splits).
- **Solution:** Pack `timestamp (41b) + datacenter (5b) + worker (5b) + sequence (12b)` into a 64-bit signed integer.
- **Key Lessons:**
  1. **B-Tree friendliness:** Roughly time-ordered keys append at the right edge of the B-Tree index—dramatically improving insert throughput and buffer cache hit rates.
  2. **Clock drift is fatal:** NTP stepping a server clock backward creates duplicate keys unless the generator tracks `lastTs` and refuses/waits on rollback. (We fixed this exact gap in Trimly's `packages/snowflakes/index.ts`!)
  3. **Ephemeral cloud nodes:** Hardcoding `MACHINE_ID` works for 2 servers (`id-service=1`, `api-service=42`), but Kubernetes auto-scaling requires dynamic leasing via etcd/ZooKeeper/Redis.

### Case Study 3: Defending the Redirect Path (Bloom Filters & Negative Caching)

At scale, malicious scanners or typos request millions of **non-existent** short codes (`GET /zzz9999`), causing **cache penetration** (every miss hits Postgres).

1. **Bloom Filter (in-memory per redirect pod):**
   - Stores a probabilistic bit array of all existing short codes (~10 bits per key for 1% false-positive rate → 100M keys ≈ **120 MB RAM**).
   - If the filter says _"not present"_, return `404` immediately without touching Redis or Postgres.
2. **Negative Caching in Redis:**
   - On a DB miss, store `SET url:{code} __MISSING__ EX 60`.
   - Repeated attacks on the same fake code are absorbed by Redis in <0.5ms.
3. **L1 In-Process LRU Cache:**
   - For viral links (Zipfian distribution: top 1% of links get 80%+ of clicks), a tiny 10,000-entry in-memory LRU inside `redirect-service` with a 5–30s TTL eliminates even the Redis network hop (~0.01ms lookup).
4. **Singleflight / Request Coalescing:**
   - When a viral link expires in Redis, 50,000 concurrent requests would all hit Postgres simultaneously (cache stampede). Coalesce concurrent misses for the same key into **one** DB query.

---

## 6. Trimly Roadmap: Scaling From Today → 1 Trillion Links

| Stage             | Target Scale     | Recommended Upgrades to Trimly                                                                                                                                                                                                             |
| :---------------- | :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stage 1 (Now)** | 0 – 1M links     | Bug fixes applied today: Snowflake rollback guard, atomic Lua rate limit, `COUNT(DISTINCT)` dashboard fix, future-only expiry validation, Kafka `eventId` + retry semantics, unit tests.                                                   |
| **Stage 2**       | 1M – 100M links  | Add Redis **negative caching** (`__MISSING__`, 60s TTL), in-process **L1 LRU** on `redirect-service`, **reserved alias** protection, dynamic `machineId` lease (Redis `INCR` on boot mod 1024), and Postgres read replica for redirects.   |
| **Stage 3**       | 100M – 10B links | Switch to **Segment Allocation + Feistel 42-bit Permutation + Base62** for 7-char unguessable codes; add **Bloom Filter** in front of Redis; partition `analytics_events` by month (or move raw events to ClickHouse / TimescaleDB).       |
| **Stage 4**       | 10B – 1T+ links  | Shard `url_mappings` by consistent hash of `short_code` (or move to DynamoDB/Cassandra/CockroachDB); **CDN Edge Workers** (Cloudflare Workers / Lambda@Edge) for global <10ms redirects; multi-region active-active Redis Cluster & Kafka. |

---

## 7. Bugs Found & Fixed in Trimly During This Audit

1. **Snowflake clock-rollback vulnerability (`packages/snowflakes/index.ts`):** Previously only checked `ts < epochMs`, allowing NTP backward jumps to generate duplicate IDs. Added `ts < lastTs` guard, `<= ts` overflow loop, and `Number.isInteger(machineId)` check.
2. **Non-atomic rate limiting (`packages/cache/index.ts`):** `INCR` followed by `EXPIRE` could leak permanent keys on crash. Replaced with an atomic Redis **Lua script**.
3. **Dashboard double-counting SQL bug (`packages/db/index.ts`):** `getDashboardSummaryForUser` ran `COUNT(*)` after `LEFT JOIN analytics_daily_aggregate`, multiplying `totalLinks` and `activeLinks` by the number of days a link had clicks. Fixed with `COUNT(DISTINCT u.short_code)`.
4. **Expired-link cached forever (`apps/api-service/index.ts`):** If `expiresAt` was in the past, `ttlSeconds` evaluated to `null`, caching the already-expired link in Redis indefinitely. Now rejects `expiresAt <= now` with HTTP 400.
5. **Reserved alias shadowing & timeout/body limits (`apps/api-service/index.ts`):** Added reserved alias rejection, `clearTimeout` in `finally`, and a 1 MiB body limit in `readJson`.
6. **Kafka `eventId` & silent click loss (`packages/queue/index.ts`, `apps/analytics-service/index.ts`, `apps/redirect-service/index.ts`):** Added UUID `eventId` on publish, guarded DLQ sends when producer never connected, added `partition` to fallback `eventId`, and rethrew non-parse DB errors in the consumer so KafkaJS retries instead of dropping clicks.
7. **Redirect target protocol check (`apps/redirect-service/index.ts`):** Defense-in-depth validation ensuring `Location` header is strictly `http:` or `https:`.
8. **Broken smoke test signup (`scripts/smoke-test.js`):** Added required `displayName` to `/api/v1/auth/signup`.
9. **Unit test suite added (`scripts/unit-tests.ts`):** 11 tests covering Base62 round-trips/validation, Snowflake uniqueness (20,000 rapid IDs), multi-machine isolation (10,000 IDs), bit packing, and clock-rollback protection.

---

## 8. Implemented & Measured (2026-12-19 revival)

**New code:** `packages/shortcode` (Feistel + cycle-walking codec, range allocator), tests in `scripts/shortcode-tests.ts` (20 tests total with `scripts/unit-tests.ts`), benchmarks in `scripts/bench-codes.ts` and `scripts/load-redirect.js`.

| Generator (1M ids, single thread) | Throughput |                           Code length |
| :-------------------------------- | ---------: | ------------------------------------: |
| Snowflake + Base62                |   1.30 M/s |                                    10 |
| Counter + Feistel + Base62        |   1.60 M/s |                                 **7** |
| sha256 truncated to 7 chars       |   0.48 M/s | 7 (first collision after ~1.75M URLs) |

Tests prove: 1,000,000 sequential counters produce 1,000,000 distinct codes; the top edge of the keyspace is also collision-free; two allocator nodes leasing concurrently never collide; encode/decode round-trips.

**Redirect load (Docker Desktop on Windows, via nginx, 50 concurrent, one Node load generator):** 881 req/s, p50 51 ms, p95 91 ms, p99 219 ms, 0 errors. This is a floor set mostly by the client and the Windows Docker network, not the service limit. Use k6/wrk on Linux for real capacity numbers.

**Bugs fixed in the revival:** compose passed the host-port variable (`API_PORT`) as the container `PORT`, so a non-default host port broke nginx and the healthcheck (502); malformed JSON and oversized bodies returned 500 instead of 400/413; the 42-bit claim above.

**Not yet wired:** the API still uses Snowflake via id-service. Switching it to `createRangeAllocator` + `createCodec` needs an `id_segments` table (Section 4B) and is the next step.

---

## 9. Hardening and stress results (second pass)

**Changes:** dependencies upgraded to current stable (Next 16, React 19, Tailwind 4, TypeScript 6 because typescript-eslint does not yet support 7, ESLint 10, Node 24 images); API now uses `leaseIdBlock` + Feistel codec (7 chars, no pre-insert check, retry on the one possible clash with a custom alias); redirect gains L1 LRU, negative caching and singleflight; per-IP limits use `X-Real-IP` because the first `X-Forwarded-For` hop is client-controlled (our own load test was bypassing the limiter); clicks are batched into one Kafka produce per ~20 ms; analytics ingests in idempotent batches; redirect runs one worker per core; Node `keepAliveTimeout` raised above nginx's.

**Codec stress (30M codes):** 0 duplicates at offsets 0, 1B, 100B, 1T, 3T and the top of the 3.52T keyspace; first-character chi-square about 61 as expected (one 102.5 outlier was rechecked over 180 further windows: mean 57.7-62.2, none above 100); 5M random round trips with 0 mismatches; 8 simulated pods leasing concurrently produced 4M counters with 0 overlap at one lease per 10,000 ids.

**Live stack (k6 ramp to 8,000 redirects/s, 5% scanner traffic, 50 creates/s, one laptop):**

| Run                                          | Requests | Throughput |             Errors | Finding                                   |
| -------------------------------------------- | -------: | ---------: | -----------------: | ----------------------------------------- |
| Baseline (1 process, 1 Kafka send per click) |     189k |     1.5k/s | 5% (65 unexpected) | Process CPU-bound; Postgres pool timeouts |
| + batching, 4 workers                        |     377k |     2.7k/s |     393 unexpected | Postgres "too many clients" (4 x 20 pool) |
| + pool sizing                                |    400k+ |          - |     351 unexpected | nginx/Node keepalive race (resets)        |
| + keepAliveTimeout                           | **503k** | **3.7k/s** |              **0** | p95 380 ms in the 8k stage (saturation)   |

At a steady 1,000/s: p95 21.6 ms, p99 77 ms, 0 failures. Numbers are from a single machine that also hosts the load generator, Kafka and Postgres, so treat them as a floor.
