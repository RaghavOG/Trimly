# Known issues and roadmap

The core flow works and is tested: create a link, redirect through the layered cache, record clicks, and manage everything from the admin panel. This file lists the known gaps so whoever picks them up knows they exist. None of them stops the core flow.

Severity: **High** = fix before a public launch, **Medium** = fix soon after, **Low** = polish.

## Security

| #   | Severity | Issue                                                                                                                                                                               | Where                                       | Suggested fix                                                                                                                |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| S1  | High     | `JWT_SECRET` and `SHORTCODE_SECRET` fall back to weak defaults. If unset in production, tokens can be forged and short codes can be predicted.                                      | `apps/api-service/index.ts` (top constants) | Throw at startup when `NODE_ENV=production` and the value is missing or equals the default.                                  |
| S2  | High     | Email is never verified. Accounts are created with `emailVerified = false`, but nothing checks it and there is no verify endpoint. Anyone can sign up using someone else's address. | `apps/api-service/index.ts`, `packages/db`  | Send a verification token on signup, add `/auth/verify`, and require it for creating links (or at least for password reset). |
| S3  | Medium   | Login is rate limited per IP only. No per-account lockout, so a distributed attack can guess one account's password.                                                                | `apps/api-service/index.ts` (login)         | Add a per-email failure counter in Redis with a temporary lock.                                                              |
| S4  | Medium   | No security headers (HSTS, `X-Content-Type-Options`, etc.) on the API, redirect service or nginx.                                                                                   | `infrastructure/nginx/default.conf`         | Add headers in nginx, and terminate HTTPS in front (Cloudflare or a load balancer).                                          |
| S5  | Medium   | Link creation only checks scheme, credentials in the URL, private hosts (production only), self-redirects and the admin blocklist. There is no phishing or malware feed.            | `parseLongUrl`                              | Check new links against Google Safe Browsing or a similar feed, and re-scan periodically.                                    |
| S6  | Low      | Region blocklist rules trust the `CF-IPCountry` / `X-Country-Code` header. Without a CDN in front, a visitor can fake it.                                                           | `apps/redirect-service/index.ts`            | Only accept the header when the request comes from the CDN, or use nginx GeoIP.                                              |

## Reliability and scale

| #   | Severity | Issue                                                                                                                                                                      | Where                               | Suggested fix                                                                      |
| --- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| R1  | High     | Single Postgres with no replica, no PgBouncer, and no tested backup/restore. First thing to break at high scale.                                                           | infrastructure                      | Managed Postgres with a read replica, PgBouncer, and a restore drill.              |
| R2  | Medium   | `analytics_events` has no retention or partitioning, so it grows without limit and gets slow.                                                                              | `packages/db/index.ts`              | Partition by month and drop or archive old partitions.                             |
| R3  | Medium   | Disabling or blocking a link can take up to 5s (in-process cache) to reach every redirect worker, and about 30s for blocklist rules.                                       | `apps/redirect-service/index.ts`    | Redis pub/sub invalidation, or accept the delay for non-urgent takedowns.          |
| R4  | Medium   | The click disk spill is capped (256 MB per pod). A long Kafka outage under heavy traffic still loses clicks. Set `KAFKA_SPILL=off` if you rely on Kafka HA instead.        | `packages/queue/index.ts`           | Run 3+ Kafka brokers with `acks=all`; for strict no-loss use a durable edge queue. |
| R5  | Medium   | nginx resolves the redirect-service address once at start. After recreating that container, run `docker compose restart nginx`. Not an issue behind a cloud load balancer. | `infrastructure/nginx/default.conf` | Use the cloud LB or Kubernetes service in production.                              |
| R6  | Low      | No missing-code filter (Bloom filter) in front of the lookup, so scanners hit Redis for every unknown code (the 30s negative cache limits Postgres load).                  | redirect-service                    | Add a Bloom filter of existing codes.                                              |

## Operations

| #   | Severity | Issue                                                                                                                         | Suggested fix                                                                                                    |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| O1  | Medium   | No metrics endpoint or alerts (Prometheus support was removed as unused).                                                     | Add `/metrics` per service and alerts on error rate, latency, Kafka lag and dropped clicks (`getDroppedClicks`). |
| O2  | Low      | `id-service` is legacy and unused; the API no longer calls it.                                                                | Remove it from compose and CI once confirmed.                                                                    |
| O3  | Low      | The catch-all `DELETE /api/v1/*` route makes it easy to shadow new DELETE routes. Admin mutations use PATCH/POST to avoid it. | Replace the catch-all with explicit routes.                                                                      |

## Product gaps

| #   | Severity | Item                                                                                                                                 |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | Low      | Dashboard trend badges ("12% / 23% / 8% vs last month") are hard-coded in `apps/web/app/dashboard/page.tsx`.                         |
| P2  | Low      | Deep links redirect straight to the app scheme. There is no device-aware landing page (open the app on phones, web page on desktop). |
| P3  | Low      | Region rules only block ("do not serve in these countries"). There is no allowlist ("serve only in these countries").                |
| P4  | Low      | Ideas not built: link edit endpoint, QR codes, bulk blocklist import, API keys for developers, link-expiry cleanup job.              |

## Deliberately not done

- Bloom filter, ScyllaDB/DynamoDB, Flink/ClickHouse and edge workers are described in the README as the path to trillion-scale. They are not implemented.
- Load test numbers in the docs come from one laptop running the whole stack, so treat them as a floor.
