# Trimly – Low Level Design (LLD)

## 1. Common Conventions
### 1.1 Short code format
- Allowed characters (default): `[a-zA-Z0-9]` (Base62 alphabet)
- URL-safe encoding: no whitespace, no `/`, no `?`, no `#`
- Case: Base62 should be case-sensitive; for custom aliases we normalize to lowercase by default.

### 1.2 Cache key conventions
| Purpose | Key pattern | Value | TTL |
|---------|--------------|-------|-----|
| Mapping | `url:{shortCode}` | `longUrl` (string) | `expiresAt - now` (or capped) |
| Expiry guard (optional) | `expiry:{shortCode}` | unix seconds | same as mapping TTL |
| Rate limiting | `rate:{ip}` or `rate:{apiKey}:{ip}` | token bucket state | configured window |
| Click sampling (optional) | `clicks:{shortCode}:{yyyy-mm-dd}` | counters | daily TTL |

Implementation note: keep the cache footprint bounded. Prefer storing only the `longUrl` + metadata needed for correctness.

## 2. URL Creation (API) - Step-by-step
### 2.1 Input validation (must happen before any DB writes)
- `longUrl`:
  - parseable URI
  - scheme is `http` or `https`
  - length <= configured max (default 2048)
  - normalize by trimming whitespace and canonicalizing host casing
  - optional: SSRF-style protection:
    - deny localhost and private/reserved IP ranges
    - deny non-http(s) schemes
- `customAlias` (optional):
  - sanitize allowed chars: `[a-zA-Z0-9_-]`
  - length `1..32`
  - normalize to lowercase (and optionally reject mixed-case if you want case-sensitive alias rules)
- `expiresAt` (optional):
  - must be parseable timestamp
  - must be in the future (or allowed to be immediate if explicitly supported)
  - store as UTC (`timestamptz`)

### 2.2 Idempotency (recommended)
- Accept `Idempotency-Key` header for `POST /api/v1/shorten`
- Store idempotency records in Postgres keyed by `(user_id, idempotency_key)` with response payload.
- If the same key is reused:
  - return the previously created short URL (if still active) or a consistent error if it was deleted.

### 2.3 Alias reservation / conflict handling
- If `customAlias` is provided:
  - attempt insert into `url_mappings` with `short_code = normalizedAlias`
  - rely on Postgres unique constraint to avoid races
  - on conflict: return `409 Conflict` with a clear message

### 2.4 ID generation (non-custom alias)
1. `api-service` requests a Snowflake id from `id-service`
2. Convert id -> Base62 short code
3. (Optional) ensure no collision by attempting insert and retry on unique constraint violation

### 2.5 Persist mapping to Postgres
Transactional requirements:
- Insert mapping row with:
  - `short_code`
  - `long_url`
  - `user_id` (nullable for guest, or guest user row)
  - `expires_at` (nullable)
  - `status` (`active`, `disabled`, `deleted`)
- Update `updated_at`

### 2.6 Populate Redis after successful DB write
- Compute TTL:
  - if `expiresAt` is set: `ttlSeconds = max(0, expiresAt - nowSeconds)`
  - if no expiry: set a reasonable default TTL or store without TTL (configurable)
- Write:
  - `SET url:{code} longUrl EX ttlSeconds`
- Best-effort only: failure should not fail the write request (but must be observable).

### 2.7 Response contract
- `201 Created` with body:
  - `shortUrl`
  - `shortCode`
  - `expiresAt` (if provided)

## 3. Redirect (Read) - Step-by-step
### 3.1 Request handling
1. Parse `shortCode` from the path
2. Validate format:
   - if invalid: `400 Bad Request`
3. Optional: apply IP-based rate limiting / sampling:
   - rate limiting should protect analytics ingestion more than redirect correctness

### 3.2 Redis lookup
1. `GET url:{shortCode}`
2. If found:
   - retrieve cached value and redirect:
     - `302 Location: longUrl`
   - emit click event asynchronously

### 3.3 Cache miss / stale data fallback
If Redis lookup misses (or returns unexpected):
1. Query Postgres:
   - `WHERE short_code = $1 AND status = 'active' AND (expires_at IS NULL OR expires_at > now())`
2. If found:
   - repopulate Redis with TTL aligned to expiry
   - redirect
3. If not found:
   - return:
     - `410 Gone` if the code exists but is expired/inactive (configurable)
     - `404 Not Found` for unknown codes

### 3.4 Click event emission (asynchronous)
Event payload (minimum fields):
- `eventId` (UUID for dedupe)
- `shortCode`
- `occurredAt` (server timestamp)
- `clientIpHash` (avoid storing raw IP if you want privacy)
- `userAgent` (or normalized device/browser fields)
- `referrer` (optional)

Publish semantics:
- Use at-least-once delivery.
- Downstream consumer must deduplicate using `eventId`.

## 4. Rate Limiting (Redis Token Bucket)
### 4.1 Write endpoints
- Limit by:
  - `apiKey` (if present) and/or `ip`
- Store token bucket state at:
  - `rate:{apiKey}:{ip}` (fallback to `rate:{ip}` if no apiKey)
- Configure:
  - window (e.g. per minute)
  - burst size

### 4.2 Redirect endpoints
Two common strategies:
- Rate limit only analytics emission (preferred to keep redirect correctness always available)
- Or rate limit entire redirects for abusive IPs

Either way, store enforcement state in Redis using `rate:{ip}` with TTL window.

## 5. Queue + Analytics Consumption
### 5.1 Topic/Queue design
- Partitioning key (Kafka) recommendation: `shortCode` to spread load while preserving order per code.
- Consumer group: one group per analytics environment.

### 5.2 Idempotency / dedupe
- Enforce dedupe in analytics DB:
  - store `(eventId)` with a unique constraint or a short-lived dedupe cache

### 5.3 Aggregation model (recommended)
- Maintain aggregates to answer stats quickly:
  - `analytics_daily_aggregate(short_code, day, clicks, unique_ips, ...)`
- Optionally keep raw events for a retention window for reprocessing.

## 6. Edge Cases
- Expired codes must never redirect (Redis TTL expiry should prevent most cases; Postgres fallback guarantees correctness).
- Delete/disable must invalidate Redis best-effort; correctness still relies on Postgres status checks when needed.
- Alias collisions must be handled via Postgres unique constraint and surfaced as `409`.
- If Redis is down:
  - redirect service must continue by querying Postgres (slower but correct).
- If the queue is down:
  - redirect service must not block; it should buffer/retry according to availability policy.