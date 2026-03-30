# Trimly – Deployment

## 1. Target environments
- `dev`: local development with docker compose
- `staging`: release candidate validation (load + failure tests)
- `prod`: production with monitoring, alerting, and backups enabled

## 2. Services & responsibilities
- `api-service`: create/update/delete URL mappings; writes to Postgres and populates Redis
- `redirect-service`: resolves short codes using Redis (fallback to Postgres); emits click events to the queue
- `id-service`: Snowflake-based id generation and Base62 conversion
- `analytics-service`: consumes click events from the queue and updates analytics aggregates in Postgres
- `postgres`: source of truth + analytics aggregates
- `redis`: caching + rate limiting
- `queue`: asynchronous analytics pipeline
- `nginx` (or edge proxy): reverse-proxy / routing to internal services
- `cdn` (optional): caches redirect responses for hot codes

## 3. Network & routing
Recommended:
- Public domains:
  - `trim.ly` -> redirect endpoint (`GET /{shortCode}`)
  - `api.trim.ly` -> API service endpoints (`POST/PATCH/DELETE/GET stats`)
- Internal:
  - service-to-service via a private Docker network / VPC network
  - no public exposure of Postgres or queue brokers

## 4. Configuration model (environment variables)
Define config via environment variables per service (examples):
- API and redirect:
  - `DATABASE_URL`
  - `REDIS_URL`
  - `QUEUE_BROKERS`
  - `QUEUE_TOPIC` / `QUEUE_QUEUE`
  - `BASE62_ALPHABET` (if configurable)
  - `REDIS_KEY_PREFIX` (namespace to avoid collisions between environments)
  - `RATE_LIMIT_*` (window size, burst, enable/disable toggles)
  - `MAX_LONG_URL_LENGTH`
  - `ALLOWED_CUSTOM_ALIAS_CHARS`
  - `DEFAULT_EXPIRES_AT` (if allowed)
- CDN/caching:
  - enable/disable CDN caching for redirect responses
  - cache TTL cap strategy (must not exceed code expiration)
- Observability:
  - `LOG_LEVEL`
  - `OTEL_EXPORTER_*` or tracing backend endpoints

Secrets:
- API key signing/verification secrets
- Postgres credentials
- Redis credentials (if any)
- Queue credentials

In production, store secrets in a managed secret store (e.g., AWS Secrets Manager) and inject at runtime.

## 5. Local development (docker compose)
1. Build images for all services.
2. Start dependencies: Postgres, Redis, queue.
3. Start `api-service`, `redirect-service`, `id-service`, `analytics-service`.
4. Start `nginx` as an edge proxy to route to the internal services.
5. Verify:
   - redirect works end-to-end
   - `POST /api/v1/shorten` creates mapping and warms Redis
   - analytics consumer updates aggregates

Notes:
- Ensure the redirect service is not blocked by queue failures.

## 6. Health checks
Each service should expose:
- `GET /healthz` (liveness): process is up
- `GET /readyz` (readiness): dependencies available (DB/Redis/queue)

Redirect correctness should prioritize Postgres fallback if Redis is unhealthy.

## 7. Scaling guidance
- `api-service`:
  - scale on CPU and write RPS
  - DB should handle write bursts (connection pooling required)
- `redirect-service`:
  - scale aggressively based on redirect p95 latency
  - Redis must have adequate memory/eviction configuration for hot codes
- `analytics-service`:
  - scale based on queue lag / consumer throughput

Autoscaling:
- Use CPU/memory plus custom metrics where available (queue lag, request latency).

## 8. CDN configuration (important for correctness)
If caching redirect responses:
- Cache `302` only for active codes.
- Set CDN TTL to a value capped by the code expiration.
- On disable/delete:
  - invalidate/purge CDN entries for the short code (if supported)
  - invalidate Redis best-effort

If CDN purging is not reliable, prefer disabling CDN caching for redirect responses during early rollout.

## 9. Observability stack (recommended)
- Metrics:
  - Prometheus (or managed equivalent) + Grafana dashboards
- Logs:
  - centralized structured logs (e.g., Loki/ELK)
- Tracing:
  - OpenTelemetry instrumentation + tracing backend (Jaeger/Tempo/etc.)
- Alerts:
  - redirect 5xx rate
  - redirect p95 latency regression
  - Redis connection errors and cache hit ratio drop
  - Postgres slow query count and connection pool exhaustion
  - Queue consumer lag / publish failures

## 10. Backups, retention, and rollback
- Postgres:
  - automated backups + point-in-time recovery
  - retention aligned with compliance needs
- Redis:
  - Redis is a cache; persistence strategy depends on operational preference
- Queue:
  - retain enough messages for analytics catch-up

Rollback:
- Use immutable release tags and rolling updates.
- In case of redirect regression, scale down the new redirect-service and revert to previous image.