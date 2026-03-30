# Trimly – Engineering Decisions

This document captures key design decisions made to satisfy the production requirements in `docs/01_PRD.md`.

## 1. Core technical decisions
| Decision | Context | Why this choice | Alternatives considered |
|---------|---------|------------------|--------------------------|
| Base62 encoding | Need short, URL-safe codes | Compact representation while remaining URL-safe | base36 (similar), base64 (padding characters), UUID (long) |
| Snowflake id generation | Need unique ids without DB bottlenecks | Distributed generation at high throughput | DB sequence (bottleneck), central service (availability dependency) |
| Redis cache-aside | Redirect path must be low latency | Cache misses fall back to Postgres for correctness | write-through cache (higher write cost), caching only at CDN (staleness/correctness risk) |
| Postgres as source of truth | Correctness for status/expiration | Strong correctness for active/inactive semantics | pure NoSQL (query + constraints complexity) |
| Queue + analytics-service | Analytics must not slow redirects | Redirect path decoupled from analytics persistence | synchronous analytics writes (slower redirects), direct DB writes (hot tables) |
| CDN for hot redirect responses (optional) | Reduce origin load further | Edge caching reduces load and latency | no CDN, caching only at origin |

## 2. Expiration and correctness semantics
Decision: Redis TTL is aligned to `expiresAt`, but redirect correctness is guaranteed via Postgres fallback.
- Cache layer:
  - `url:{code}` TTL based on `expiresAt` (or capped default TTL for non-expiring links)
- Redirect layer:
  - on cache miss, redirect service queries Postgres with:
    - `status = 'active'`
    - `expires_at IS NULL OR expires_at > now()`
- Response semantics:
  - expired/inactive -> `410 Gone` (preferred) or `404 Not Found` (configurable)

Trade-off:
- Correctness can require DB fallback during cache failures, increasing latency in those scenarios.

## 3. Cache invalidation strategy
Decision: Cache-aside with best-effort invalidation on writes/deletes.
- On create:
  - write mapping to Postgres first
  - then populate Redis
- On disable/delete:
  - delete Redis keys best-effort
  - correctness still relies on Postgres checks on cache miss

Trade-off:
- Hard cache invalidation across all layers is complex; TTL + DB fallback provides a pragmatic correctness safety net.

## 4. Idempotency strategy
Decision: support `Idempotency-Key` for `POST /api/v1/shorten`.
- The server stores idempotency results keyed by `(user_id, idempotency_key)`
- Reuse the stored mapping/response for retries within a retention window

Trade-off:
- Requires additional storage and careful cleanup/retention policy.

## 5. Analytics consistency model
Decision: analytics are eventually consistent; redirect correctness is independent.
- Redirect service publishes click events with at-least-once semantics
- Analytics consumer deduplicates events using `eventId` (unique constraint or dedupe cache)
- Aggregates are updated asynchronously

Trade-off:
- Stats may lag by minutes; acceptable for this product iteration.

## 6. Aliases and collisions
Decision: reserve custom aliases via Postgres uniqueness constraints.
- If alias is taken -> return `409 Conflict`

Trade-off:
- Alias availability checks should still rely on unique constraints to prevent races under concurrency.

## 7. Open questions (to finalize before production launch)
- Expired codes:
  - always return `410 Gone`, or prefer `404 Not Found` in some environments?
- Alias casing:
  - normalize to lowercase universally, or allow case-sensitive aliases?
- Analytics retention:
  - raw events retention window (e.g. 7/30 days)
  - aggregate retention policy (infinite vs rolling)
- CDN strategy:
  - enable CDN caching at launch or wait for measuring redirect correctness under load?
