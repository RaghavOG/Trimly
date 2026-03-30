# Trimly – Runbook

This runbook is intended for operators and on-call responders. It focuses on restoring correct redirect behavior first, then analytics completeness.

## 0. Triage principles
1. Protect correctness over speed: redirect service must never serve expired/inactive mappings.
2. Prefer safe degradation: if Redis or queue is unhealthy, fall back to Postgres and keep redirects working.
3. Stop the bleeding before tuning: mitigate with rate limits/CDN/scale, then optimize.

## 1. Common runbook checklist (before changes)
- Confirm the incident scope:
  - which endpoint(s) are impacted (`/{shortCode}` vs `/api/...`)
  - region/environment scope (dev/staging/prod)
- Check recent deploys/rollbacks
- Identify the failing dependency via symptoms:
  - Redis error rate, Postgres error rate, queue publish failures, consumer lag, etc.
- Use correlation IDs/trace IDs to confirm systemic vs isolated failures

## 2. Metrics to look at first
Redirect path:
- redirect p95/p99 latency
- redirect `5xx` rate
- unknown code rate
- expired/inactive code rate
- cache hit ratio

Dependencies:
- Redis connection errors and timeouts
- Postgres connection pool saturation + query latency
- queue publish error rate
- queue consumer lag / processing rate

## 3. Runbooks by component
### 3.1 Redis outage or degraded performance
Symptoms:
- cache hit ratio drops sharply
- redirect latency increases (because DB fallback is used)
- Redis connection timeouts / errors in logs

Immediate actions:
- Ensure redirect service has Postgres fallback enabled
- Restart Redis (or restart Redis cluster nodes) if needed
- Consider temporarily scaling redirect-service replicas to handle fallback load

Verification:
- Redirect p95 returns to acceptable bounds (within target)
- Cache hit ratio starts recovering after Redis becomes healthy

Longer-term:
- Review Redis eviction settings and memory size
- Add load testing for cache warm behavior

### 3.2 Postgres outage or slow queries
Symptoms:
- redirect service DB query failures
- API writes failing or timing out
- increased error rates and latency

Immediate actions:
- Route read operations to available replicas (if configured)
- If primary down, promote a replica (using your infrastructure runbook)
- Check DB connection pool configuration; reduce concurrency if needed

Verification:
- API returns non-5xx errors for valid requests
- Redirect correctness is maintained (no expired/inactive redirects)

Longer-term:
- Add missing indexes / optimize slow queries
- Review max_connections and connection pooling settings

### 3.3 Queue outage (Kafka/RabbitMQ)
Symptoms:
- redirect click events not being published
- analytics stats not updating (but redirect still works)
- producer errors or backpressure

Immediate actions:
- Ensure redirects continue by decoupling analytics from redirect response time
- Verify producer retry/backoff strategy
- If the queue is down, follow your broker recovery process

Verification:
- queue publish error rate reduces
- analytics consumer lag decreases after recovery

Longer-term:
- Increase queue retention if analytics catch-up is needed
- Validate idempotency/deduplication so delayed events do not inflate counts

### 3.4 Redirect service regression (incorrect redirects)
Symptoms:
- expired links being redirected
- codes returning 302 when they should be 410/404

Immediate actions:
- Disable CDN caching temporarily if it can serve stale redirects
- Force strict Postgres status/expiry checks on cache misses (if not already)
- Roll back the redirect-service deployment to last known good version

Verification:
- sample test codes:
  - known active -> `302`
  - known expired -> `410/404`
  - deleted/disabled -> `404/410`

### 3.5 Traffic spike / hot key
Symptoms:
- redirect p95 latency increases
- Redis CPU high, increased request rates

Immediate actions:
- Ensure CDN caching is enabled (if safe for `302`)
- Increase Redis resources (memory + node count)
- Scale redirect-service replicas
- Confirm rate limits are enforcing correctly (avoid cascading failures)

Verification:
- p95 within target
- error rate stable

### 3.6 Deployment rollback
Immediate actions:
- Roll back API and redirect services to the previous release tag
- Scale replicas down for the bad version to stop impacting traffic

Verification:
- redirect and API endpoints match expected status codes and behavior
- check dashboards for DB/Redis/queue error deltas