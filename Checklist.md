# Trimly Production Readiness Checklist

## Security
- TLS everywhere (redirect + API)
- Strict URL validation:
  - allow only `http`/`https`
  - deny localhost/private/reserved IP targets by default (SSRF protection)
- Strict `customAlias` validation (allowed charset + length; normalize casing rules)
- API key auth implemented for authenticated endpoints
- Store API keys hashed (never plaintext)
- Input validation + safe error messages (no leaking internal details)
- Rate limiting for write endpoints and (at minimum) analytics/redirect click emission

## Correctness
- Redirect never serves expired/inactive mappings
- Redis TTL aligned to `expiresAt`
- On cache miss/unexpected cache data, redirect falls back to Postgres and re-checks status/expiry
- Delete/disable invalidates Redis best-effort
- Custom alias collisions handled via DB unique constraints (`409 Conflict`)
- `POST /api/v1/shorten` supports `Idempotency-Key` (no duplicate mappings on retries)
- Analytics dedupes events using `eventId` (unique constraint or dedupe cache)

## Observability
- Structured logging with request/trace correlation ids
- Metrics:
  - redirect latency (p50/p95/p99) and error rates
  - cache hit ratio and Redis error rate
  - Postgres query latency + connection pool saturation
  - queue publish error rate and consumer lag
  - analytics processing latency
- Distributed tracing across the redirect path and analytics consumer path
- Alerts with actionable thresholds (not just raw metrics)

## Testing
- Unit tests for:
  - URL validation + normalization
  - Base62 + id generation logic
  - cache key/TTL computations
  - rate limiter correctness
- Integration tests for:
  - create -> DB row -> Redis mapping
  - redirect cache hit and cache miss correctness
  - expiry behavior (`410/404`) under TTL and DB fallback
  - delete/disable invalidation behavior
- Contract tests for API status codes and error schema
- Load tests hitting hot-key scenarios
- Security tests for auth failures and SSRF-like URL patterns
- Failure/chaos tests:
  - Redis down
  - Postgres down / replica promotion
  - queue broker down / consumer lag

## Deployment & Ops
- Docker images for each service
- Environment variable documentation per service
- Health checks:
  - `GET /healthz` (liveness)
  - `GET /readyz` (readiness)
- Safe rolling deploys with health gates
- Rollback plan defined (previous image tag + scaling knobs)
- Backups + retention policy for Postgres

## Automation (CI/CD)
- CI runs unit + integration + contract tests
- Build produces versioned artifacts/images
- Deployment stage runs load smoke tests (minimal sanity)
- Promotes only after monitoring SLO checks for redirect correctness
