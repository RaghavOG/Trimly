# Production setup and migrating an existing shortener onto Trimly

## 1. Does Trimly fit?

| Scale                                                    | Verdict                                                                                                                                                                                                                                        |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Up to ~1B clicks/month (about 385/s average, ~4k/s peak) | Fits as is. Stateless services behind a load balancer, one managed Postgres, one Redis, one Kafka. Measured above this on a laptop.                                                                                                            |
| 10B-100B clicks/month                                    | Keep the code shape. Add Postgres read replicas + PgBouncer, Redis replicas, a CDN in front, Bloom filter, ClickHouse for analytics.                                                                                                           |
| 1T clicks/month (about 386k/s average, ~2M/s peak)       | Keep: the code generator, API contracts, Kafka event format, idempotent consumers. Replace: Postgres URL store (ScyllaDB/DynamoDB), redirect runtime (edge Workers + Go origin), Postgres analytics (Flink + ClickHouse + S3). See the README. |

What does not transfer unchanged: the redirect service is Node with one worker per core, analytics aggregates live in the same Postgres, and `url_mappings` is a single table with `short_code` as primary key.

## 2. What you must set up (for roughly 1B/month)

| Need                                       | Why                                                                            | Notes                                                                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Domain + DNS                               | The short domain people click                                                  | Keep it short; separate from your app domain                                                                            |
| Cloudflare (or any CDN/WAF) in front       | TLS, DDoS, WAF, bot rules, edge rate limits                                    | Proxy the short domain; do NOT cache 302s unless clicks are counted at the edge                                         |
| Managed Postgres (RDS/Aurora/Cloud SQL)    | URL mappings, users, analytics aggregates                                      | Multi-AZ, automated backups, point-in-time recovery                                                                     |
| PgBouncer (transaction mode)               | Each Node worker has its own pool; Postgres allows ~100 connections by default | We hit "too many clients" at 4 workers x 20 connections. Pools are now 8/10/20 per service; use PgBouncer in production |
| Read replica                               | Redirect cache misses and dashboards should not hit the primary                | Point redirect `POSTGRES_URL` at the replica                                                                            |
| Redis (ElastiCache/Upstash/Redis Cloud)    | `url:{code}` cache, negative cache, rate limits                                | Replicas, `maxmemory-policy allkeys-lru`; add a regional Redis per region when you go multi-region                      |
| Kafka (MSK/Confluent/Redpanda)             | Click events, notification events, DLQ                                         | 6+ partitions on `trimly.analytics.clicks`; replication factor 3; alert on consumer lag                                 |
| Container platform (ECS/K8s)               | Run services                                                                   | >= 2 replicas of redirect and api across zones; health checks on `/ready`; graceful shutdown is implemented             |
| Secrets manager                            | `JWT_SECRET`, `REFRESH_TOKEN_PEPPER`, `SHORTCODE_SECRET`, SMTP creds           | `SHORTCODE_SECRET` must be set once and never rotated lightly                                                           |
| Email (SES/SendGrid or Gmail app password) | Welcome and password-reset emails                                              | notification-service reads `GMAIL_*` or `SMTP_*`                                                                        |
| Observability                              | Prometheus + Grafana (or Datadog), log shipping, alerts                        | Alert on 5xx, p99 redirect latency, cache hit ratio, Kafka lag, DLQ depth, pool saturation                              |
| CI/CD + image registry                     | Build and roll out                                                             | CI builds images per service; add deploy and smoke test stage                                                           |
| Backups and DR                             | Postgres PITR, Kafka retention, restore drill                                  | Test a restore                                                                                                          |

You do NOT need at 1B/month: Cloudflare Workers, ScyllaDB/DynamoDB, Flink, ClickHouse, multi-region Redis. Add them when metrics say so.

## 3. Migrating an already-running shortener to Trimly

1. **Freeze the contract.** Every existing short URL must keep working forever. Export all `(short_code, long_url, status, expires_at, created_at, owner)` rows.
2. **Check code compatibility.** Trimly accepts `[A-Za-z0-9_-]{1,32}` and is case sensitive on redirect. Old codes outside that pattern need an alias table or a redirect shim. Note: new _custom aliases_ created through the API are lowercased; imported codes keep their exact case because import bypasses the API.
3. **Bulk import** straight into `url_mappings` (COPY or batched INSERT). It needs a `user_id` (create a service user or map owners). Generated codes cannot collide with imported ones silently: the insert retries with the next counter on a unique violation.
4. **Import click history** into `analytics_daily_aggregate (short_code, day, clicks)`. Raw old events are optional; the aggregates are what dashboards read.
5. **Warm the cache** for the hottest codes: `SET url:{code} long_url` in Redis (use the old service's top-N by clicks).
6. **Shadow traffic.** Run Trimly beside the old service, replay a sample of real redirect requests, and compare status code and `Location` for every one. Block cutover on zero diffs.
7. **Cut over at DNS/CDN**, gradually (1% -> 10% -> 50% -> 100%) using weighted DNS or Cloudflare load-balancing. Keep the old service as fallback for unknown codes during the first weeks (proxy a miss to the old origin).
8. **Preserve semantics:** 301 vs 302 (Trimly uses 302 so every click is counted and links can be revoked), expiry behaviour (410), deleted links (404), trailing slashes, query-string handling.
9. **Rollback plan:** DNS weight back to 0 for Trimly; no data written by Trimly should be needed by the old service, or dual-write during the window.

## 4. Environment variables that matter

`POSTGRES_URL`, `REDIS_URL`, `KAFKA_BROKERS`, `JWT_SECRET`, `REFRESH_TOKEN_PEPPER`, `SHORTCODE_SECRET`, `SHORTCODE_BLOCK_SIZE`, `BASE_URL`, `CORS_ORIGINS`, `ADMIN_EMAILS`, `RATE_LIMIT_AUTH_PER_MIN`, `RATE_LIMIT_SHORTEN_PER_MIN`, `REDIRECT_RATE_LIMIT_PER_MIN`, `REDIRECT_L1_TTL_MS`, `REDIRECT_WORKERS`, `REDIRECT_PG_POOL_MAX`, `ANALYTICS_PG_POOL_MAX`, `KAFKA_CLICK_LINGER_MS`, `GMAIL_MAIL_ID`/`GMAIL_APP_PASSWORD`.

## 5. Known gaps before calling it production

- No Bloom filter yet: scanners requesting unique random codes still cost one Postgres lookup each (negative caching only helps repeated codes).
- Redirect L1 cache means a deleted link can keep redirecting for up to `REDIRECT_L1_TTL_MS` (5s) per pod.
- No Prometheus metrics endpoints (the old `prom-client` dependency was unused and deprecated and was removed).
- `id-service` is legacy; the API no longer calls it.
- nginx resolves upstream addresses once at startup; use an ALB or a resolver config in production.
- Dashboard trend badges ("12% vs last month") in `apps/web/app/dashboard/page.tsx` are hard-coded placeholders.
- Click events lost when Kafka is down and the producer buffer is full are dropped (counted in `getDroppedClicks()`), not durably spooled.
