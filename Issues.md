# Trimly — Architecture issues & gaps

Tracked issues extracted from `trimly_architecture_flaws.html`. Use severity as a prioritization hint, not a guarantee.

**Legend**

| Severity     | Meaning                                                                 |
| ------------ | ----------------------------------------------------------------------- |
| **Critical** | Correctness, abuse, or data-loss risk under realistic failure or attack |
| **High**     | Reliability, consistency, or ops risk; should be addressed before scale |
| **Medium**   | Documentation, hygiene, or incremental improvements                     |

### Status (updated)

Legend: **Done** = fixed and verified, **Partial** = fixed in code, follow-up remains, **Open** = not done. The newer open items live in [docs/13_KNOWN_ISSUES_AND_ROADMAP.md](docs/13_KNOWN_ISSUES_AND_ROADMAP.md).

| #   | Topic                             | Status      | What changed / what is left                                                                                                                                                                                        |
| --- | --------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | ID service SPOF                   | **Done**    | The API no longer calls `id-service`. Codes come from a local keyed Feistel permutation over counter blocks leased from Postgres (`packages/shortcode`). `id-service` is legacy and unused.                        |
| 2   | Kafka click loss / DLQ            | **Partial** | Batched producer with retries, DLQ topic, and a durable disk spill that replays when Kafka returns (`KAFKA_SPILL`, optional). Open: consumer-lag alerting and runbook.                                             |
| 3   | Consumer offsets / idempotency    | **Partial** | Analytics consumes in batches and inserts idempotently (`ON CONFLICT (event_id) DO NOTHING` in `recordClickBatch`), so replays and spill replays are safe. Open: document group name and commit strategy.          |
| 4   | Cache on delete / update          | **Done**    | Delete, and every admin status change, clear `url:{code}` in Redis. Known trade-off: the redirect workers' in-process cache can serve a disabled link for up to 5s (R3 in docs/13).                                |
| 5   | Redis clicks vs Postgres          | **Done**    | Postgres aggregates are the source of truth; no Redis click counters.                                                                                                                                              |
| 6   | Stats source of truth             | **Partial** | Stats and dashboard read Postgres. Open: document the source per endpoint.                                                                                                                                         |
| 7   | Rate limiting                     | **Done**    | Auth and shorten limits plus a per-IP redirect limit using the nginx-set `X-Real-IP` (the first `X-Forwarded-For` hop was spoofable and is no longer trusted). Open: metrics and alerts on limit hits.             |
| 8   | JWT lifecycle                     | **Partial** | Refresh tokens, short access TTL, logout revocation. Admin rights are checked against the database on every request (`ADMIN_EMAILS` only seeds the first admin). Open: access-token blocklist, email verification. |
| 9   | Single Postgres                   | **Partial** | Separate, tuned pools per service (redirect 8, analytics 10, api 20) and batched analytics writes. Open: PgBouncer, read replica, analytics retention or a separate store.                                         |
| 10  | Custom alias vs id-service        | **Done**    | `id-service` is not called at all; a custom alias skips the generator entirely. Covered by the integration tests.                                                                                                  |
| 11  | RabbitMQ vs Kafka docs            | **Open**    | Still mentioned in `AGENTS.md`, `docs/01_PRD.md`, `docs/02_HLD.md`, `docs/08_RUNBOOK.md` and `PROJECT_CONTEXT.md`. Needs a pass to mark it as a non-implemented alternative.                                       |
| 12  | Expiry: Redis TTL vs `expires_at` | **Partial** | Redirect validates `expires_at` in Postgres on a cache miss and never sets a Redis TTL beyond the remaining lifetime; an integration test checks that an expired link returns 410. Open: clock-skew edge tests.    |

**Added since this list was written** (all done): blocklist with optional region rules, app deep links, URL safety checks on link creation, admin control panel with audit log, production refusal to start with default secrets, security headers.

---

## Reliability & single points of failure

### 1. ID service is an unguarded SPOF — **Critical**

**Problem:** If `id-service` goes down, _all_ link creation via auto-generated codes fails. There is no fallback, retry logic, or local ID generation path documented. Custom alias paths bypass it, but that is undocumented — accidental resilience is not real resilience.

**Fix:** Add a local Snowflake/Base62 fallback inside the API service, or at minimum circuit-break and return a clear `503` rather than a hanging dependency.

**Solution applied:** API service calls id-service with a timeout; on failure it generates IDs locally using `@trimly/snowflakes` + `@trimly/base62` (`API_SNOWFLAKE_MACHINE_ID`).

**Remaining:** If id-service is consistently down, document ops alerts; optional explicit `503` when both paths fail (if ever applicable).

---

### 2. No dead-letter queue for Kafka click events — **High**

**Problem:** The redirect service publishes click events as fire-and-forget; failures do not block redirects. In practice clicks can be silently dropped with no observability — no DLQ, no retry, no alerting. Analytics becomes silently incomplete under Kafka pressure or outages.

**Fix:** Define a DLQ topic, configure producer retries with idempotence, and add consumer-lag alerting to detect `analytics-service` stalls.

**Solution applied:** Producer retries in `packages/queue`; failed publishes after max retries go to `KAFKA_ANALYTICS_DLQ_TOPIC` (default `trimly.analytics.dlq`).

**Remaining:** Consumer-lag alerting and runbooks; idempotent producer settings if not already enforced by client config.

---

### 3. Kafka consumer offset / replay behaviour undocumented — **High**

**Problem:** If the analytics service crashes mid-batch, uncommitted offset behaviour is unclear. Without explicit consumer group configuration and commit strategy (at-least-once vs at-most-once), events may be replayed and double-counted, or skipped. Neither is acceptable for analytics correctness.

**Fix:** Document and enforce at-least-once delivery with idempotent writes in `recordClickEvent` (upsert by `event_id`, not blind insert). _(Note: `analytics_events` already uses `ON CONFLICT (event_id) DO NOTHING` — document this as the idempotency contract.)_

**Solution applied:** None in code beyond existing `ON CONFLICT (event_id) DO NOTHING` (if present in DB migrations).

**Remaining:** Explicit README/runbook: consumer group name, commit strategy (at-least-once), and that replay is safe due to idempotent inserts.

---

## Cache consistency

### 4. No cache invalidation on link delete or update — **Critical**

**Problem:** The API warms `url:{shortCode}` on write, but delete/update flows must invalidate Redis. If a deleted or deactivated link remains in Redis, the redirect service can keep serving it until the key expires — or indefinitely when no TTL is set.

**Fix:** On delete/deactivate, always `DEL url:{shortCode}` in the same logical path as (or immediately after) the Postgres commit.

**Solution applied:** Delete/disable path invalidates `url:{shortCode}` in Redis after DB update.

**Remaining:** Any future “update long URL” or status transitions must keep the same invariant (delete + re-warm as needed).

---

### 5. Redis click counters vs Postgres — no documented sync — **High**

**Problem:** `clicks:{shortCode}` is incremented in Redis by the analytics service, but there is no documented write-through or periodic flush to Postgres. Redis restart, OOM eviction, or `maxmemory` policy can silently destroy cumulative counts.

**Fix:** Either treat Redis counters as ephemeral (compute totals from Postgres on read), or add a periodic flush job and document the authoritative source explicitly.

**Solution applied:** Analytics path no longer relies on Redis `incr` for durable totals; Postgres-backed aggregates are used for reporting.

**Remaining:** If Redis `clicks:{code}` still exists anywhere, document it as cache-only or remove dead code paths.

---

### 6. Stats endpoints — Redis vs Postgres source of truth unresolved — **High**

**Problem:** `/api/v1/stats/:code` and `/api/v1/analytics/timeseries` do not clearly document whether counts come from Redis `clicks:{shortCode}` (fast, volatile) or Postgres (durable). This ambiguity breaks dashboard consistency and SLAs.

**Fix:** Declare one canonical source per endpoint (e.g. Redis for live counters, Postgres for timeseries / aggregates).

**Solution applied:** Stats/dashboard paths aligned to Postgres-backed data where implemented.

**Remaining:** Document each public API route’s source (Redis vs Postgres) in OpenAPI or `PROJECT_CONTEXT.md`.

---

## Security

### 7. No rate limiting implemented — **Critical**

**Problem:** `rate:{ip}` style keys are not present in code. A public URL shortener without rate limits on `POST /api/v1/shorten` is trivially abusable (phishing, fraud, enumeration). Redirect path rate limits are also unspecified.

**Fix:** Redis-backed sliding-window limits on shorten (by user/IP) and on redirect (by IP) before production.

**Solution applied:** `rateLimitAllow` in `@trimly/cache` for auth, shorten, and redirect (env-tunable; redirect may fail-open if Redis is down).

**Remaining:** Tune limits per environment; add metrics/alerts on rate-limit hits.

---

### 8. JWT: no token revocation, refresh, or expiry strategy — **Medium**

**Problem:** Signup, login, and `me` exist, but there is no refresh token, revocation list, or documented logout semantics. A stolen JWT remains valid until expiry.

**Fix:** Short access-token TTL, refresh flow, and Redis blocklist for revoked tokens (logout, password change).

**Solution applied (partial):** **Refresh tokens** stored hashed in Postgres; **short access JWT**; **logout** revokes refresh token(s); **password reset / change** revokes all refresh tokens for the user. Dashboard still only clears session on **401** from `/me`.

**Remaining:** Redis (or DB) **JWT blocklist** for stolen access tokens before expiry; optional “session expired” toast when `/me` returns 401; **email verification** flow.

---

## Scalability

### 9. Single Postgres for OLTP and analytics writes — **High**

**Problem:** High-frequency analytics writes compete with URL reads and user operations on one database. Under load, analytics can degrade redirect/API latency. No read replica, partitioning, or write-path separation is described in deployment.

**Fix:** Minimum: separate connection pools and schemas; longer term: dedicated analytics store (e.g. TimescaleDB, ClickHouse) if volume requires.

**Solution applied:** None (architecture/documentation).

**Remaining:** Connection pool sizing, read replicas, or separate analytics DB as load grows.

---

### 10. Custom alias path undocumented vs ID service — **Medium**

**Problem:** Shorten supports custom aliases, but it is unclear whether those requests still call `id-service` (wasteful and couples to SPOF) or branch correctly (should skip ID service).

**Fix:** Document that custom-alias creation skips `id-service`, and add tests for that path only.

**Solution applied:** None in repo yet (verify in `api-service` shorten handler and document).

**Remaining:** Explicit doc + tests for custom alias vs auto-generated code paths.

---

## Documentation / ops hygiene

### 11. RabbitMQ vs Kafka contradiction in docs — **Medium**

**Problem:** Some docs mention RabbitMQ as an alternative while the repo implements Kafka only. Runbooks that reference RabbitMQ cause operational confusion.

**Fix:** Align production runbooks and architecture docs on Kafka; remove or clearly mark RabbitMQ as a non-implemented alternative.

**Solution applied:** Partial — prefer Kafka in new docs; grep old docs for RabbitMQ and mark legacy.

**Remaining:** Full pass on all markdown to remove contradictory RabbitMQ production steps.

---

### 12. Expiry: Redis TTL vs Postgres `expires_at` — **Medium**

**Problem:** Expiry is enforced with Redis TTL on cache warm and with Postgres on redirect lookup. If TTL and `expires_at` drift (clock skew, manual DB edits, stale cache), behaviour can be wrong. Authoritative expiry must be explicit.

**Fix:** Postgres `expires_at` is source of truth; on cache miss always validate in DB; never set Redis TTL longer than remaining time to `expires_at`.

**Solution applied:** Redirect/API should validate `expires_at` in DB on cache miss (confirm in redirect service); Redis TTL should not exceed remaining lifetime.

**Remaining:** Audit redirect + cache warm paths for TTL vs `expires_at` consistency; add tests for edge cases (clock skew, manual DB edits).

---

## Summary

| #   | Area                                | Severity |
| --- | ----------------------------------- | -------- |
| 1   | ID service SPOF                     | Critical |
| 2   | Kafka clicks, no DLQ                | High     |
| 3   | Consumer offsets / idempotency docs | High     |
| 4   | Redis invalidation on delete        | Critical |
| 5   | Redis clicks durability             | High     |
| 6   | Stats source of truth               | High     |
| 7   | Rate limiting                       | Critical |
| 8   | JWT lifecycle                       | Medium   |
| 9   | Postgres contention                 | High     |
| 10  | Custom alias vs id-service          | Medium   |
| 11  | Docs: RabbitMQ vs Kafka             | Medium   |
| 12  | Expiry Redis vs Postgres            | Medium   |

---

_Source: `trimly_architecture_flaws.html`. The per-issue sections below are the original write-up; the status table at the top is current. Update both when issues are fixed or superseded._
