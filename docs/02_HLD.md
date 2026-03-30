# Trimly – High Level Design (HLD)

## 1. System Overview
Trimly is a read-heavy distributed system:
- The redirect path is optimized for low latency and high availability.
- The write path validates input, stores mappings in a relational database (source of truth), and warms Redis for fast reads.
- Click analytics are handled asynchronously via a queue, so redirects are not blocked by analytics storage.

Primary components:
- `api-service`: creates short URLs, manages expiration and deletes/disables
- `redirect-service`: resolves short codes and issues redirects; emits click events
- `id-service`: generates globally unique identifiers and converts them to Base62 codes
- `redis`: in-memory cache for redirect lookups and rate limiting
- `postgres`: persistent storage for URL mappings, users, and analytics aggregates
- `queue (Kafka/RabbitMQ)`: decouples redirect traffic from analytics persistence
- `analytics-service`: consumes click events and updates analytics tables
- `cdn`: caches redirect responses for hot codes (optional/region dependent)

## 2. High Level Architecture (Data Ownership)
| Data | System of Record | Cache |
|------|---------------------|-------|
| URL mapping (`shortCode` -> `longUrl`, status, expiry) | Postgres | Redis (`url:{code}` plus TTL) |
| Rate limiting state | Redis | n/a |
| Click analytics | Analytics DB tables | n/a (optional ephemeral counters) |
| Click events | Queue | n/a |

## 3. High Level Flows
### 3.1 Write flow: Create short URL
1. Client sends `POST /api/v1/shorten` to `api-service`
2. `api-service` validates input and (if provided) reserves `customAlias`
3. `api-service` requests a new unique id from `id-service` (if no custom alias)
4. `api-service` converts id -> Base62 short code
5. `api-service` persists the mapping to Postgres
6. `api-service` writes the mapping to Redis (`SET` with TTL aligned to `expiresAt`)
7. Response returns `201 Created` and the `shortUrl`

### 3.2 Read flow: Redirect
1. Client requests `GET /{shortCode}` (typically through CDN)
2. `redirect-service` validates short code format
3. `redirect-service` checks Redis for `url:{shortCode}`
4. If cache hit:
   - ensure mapping is active and not expired (TTL alignment + DB fallback policy)
   - emit click event asynchronously
   - return `302` to `longUrl`
5. If cache miss:
   - query Postgres for the code and status/expiry
   - if active, repopulate Redis and return `302`
   - if expired/inactive, return `410/404` (no redirect)

### 3.3 Analytics flow
1. `redirect-service` publishes a click event to the queue
2. `analytics-service` consumes events and updates analytics tables (aggregates)
3. Analytics endpoints query the analytics tables from Postgres

## 4. Cache & Expiry Strategy (Core correctness requirement)
- Redis cache entries for `url:{code}` use TTL that matches (or is capped by) `expiresAt`.
- Expired entries should disappear from Redis automatically.
- To guarantee correctness under clock drift, Redis miss/edge cases must fall back to Postgres before redirecting.
- Deleting/disabling a code must invalidate the Redis entry (best-effort) so the redirect path does not serve stale mappings.

## 5. Scalability Strategy
- Horizontal scaling:
  - Scale `api-service` and `redirect-service` based on RPS and latency SLOs.
  - Scale `analytics-service` based on consumer lag.
- Redis:
  - Use Redis replication and (optionally) sharding/cluster for scaling.
  - Configure eviction policies carefully to avoid evicting hot redirect mappings.
- Postgres:
  - Add read replicas for redirect fallback queries and analytics reads.
  - Use partitioning (recommended) for high-volume analytics tables.
- CDN:
  - Cache only safe responses (generally `302` for active codes) with TTL bounded by code expiration.
  - Ensure cache invalidation when a code is deleted/disabled.
- Multi-region (optional):
  - Replicate the write path to regional DB/read replicas.
  - Keep queue semantics consistent to avoid analytics drift.