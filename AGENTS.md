# Trimly Services (Agents)

Trimly is built using multiple backend services plus a web app. Each service has a focused responsibility.

---

## 0. Web App (`apps/web`)

**Responsibility:**

- Dashboard UI, auth screens, link management UX
- Calls the **API service** over HTTP (`NEXT_PUBLIC_API_BASE`, typically `/api/v1/...`)

This is not a core “agent” in the data plane, but it is the primary client for authenticated flows.

---

## 1. API Service (`apps/api-service`)

**Responsibility:**

- JWT auth (`/api/v1/auth/signup`, `/api/v1/auth/login`, `/api/v1/auth/me`)
- Create short URLs (`POST /api/v1/shorten`) with validation, custom alias, expiry
- List/delete links, stats, dashboard summaries (`/api/v1/links`, `/api/v1/stats/:code`, `/api/v1/dashboard/summary`, `/api/v1/analytics/timeseries`, etc.)
- Persist URL mappings and users in **Postgres** (`@trimly/db`)
- Warm **Redis** cache (`url:{shortCode}`) after writes / on success paths
- Coordinate with **id-service** for auto-generated short codes (`ID_SERVICE_URL`, default `GET http://id-service:3003/internal/id`). If id-service is slow or unavailable, the API falls back to a **local Snowflake + Base62** generator using `API_SNOWFLAKE_MACHINE_ID` (must differ from id-service’s `MACHINE_ID`).
- **Rate limits** (Redis fixed window, 60s): signup/login per client IP (`rate:auth:*`), shorten per authenticated user (`rate:shorten:*`). Tune with `RATE_LIMIT_AUTH_PER_MIN`, `RATE_LIMIT_SHORTEN_PER_MIN`.

**Primary write endpoint (shortening):**

- `POST /api/v1/shorten`

---

## 2. Redirect Service (`apps/redirect-service`)

**Responsibility:**

- Resolve `GET /{shortCode}` (single path segment, alphanumeric + `_` `-`, length ≤ 32)
- **Redis first:** `url:{shortCode}` → long URL
- **Postgres fallback** if cache miss (`@trimly/db`)
- Return **HTTP 302** `Location: longUrl` on success; **404** / **410** when inactive or expired
- **Per-IP rate limit** on redirects (`rate:redirect:*`, `REDIRECT_RATE_LIMIT_PER_MIN`, default 300/min). If Redis is unavailable, limits are skipped so redirects still resolve.
- Publish click events to **Kafka** via `@trimly/queue` (`publishClick`) — failures do not block redirects; failed sends are retried by the producer and may be written to **`KAFKA_ANALYTICS_DLQ_TOPIC`** (default `trimly.analytics.dlq`).

---

## 3. ID Generator Service (`apps/id-service`)

**Responsibility:**

- Snowflake-style IDs (`@trimly/snowflakes`) and Base62 encoding (`@trimly/base62`)
- Exposes **`GET /internal/id`** → `{ shortCode }` for the API service

---

## 4. Analytics Service (`apps/analytics-service`)

**Responsibility:**

- Kafka **consumer** on `KAFKA_ANALYTICS_TOPIC` (default `trimly.analytics.clicks`)
- Process click events and persist analytics via **`recordClickEvent`** in **Postgres** (`@trimly/db`); daily aggregates are the **source of truth** for stats APIs.

There is **no separate analytics database** in this codebase — analytics tables live in the same **Postgres** instance as URL mappings and users.

---

## 5. Cache (Redis) — `@trimly/cache`

**Used in code today:**

| Key pattern             | Purpose                                                       |
| ----------------------- | ------------------------------------------------------------- |
| `url:{shortCode}`       | Cached long URL for redirects (optional TTL from link expiry) |
| `rate:auth:{ip}`        | Signup/login attempts per IP per minute                       |
| `rate:shorten:{userId}` | Shorten requests per user per minute                          |
| `rate:redirect:{ip}`    | Redirect requests per IP per minute                           |

Expiry is enforced in **Postgres** (`expires_at`); Redis TTL on `url:{code}` is a performance hint only.

---

## 6. Database (Postgres) — `@trimly/db`

**Stores:**

- URL mappings, users, and analytics/event data (same database; see migrations/schema in `packages/db`).

---

## 7. Queue (Kafka)

**Implementation:** `packages/queue` uses **KafkaJS** against `KAFKA_BROKERS`, with producer **retries**. If the primary topic send still fails after retries, a copy of the payload may be sent to **`KAFKA_ANALYTICS_DLQ_TOPIC`** (default `trimly.analytics.dlq`) for operational recovery.

**Purpose:**

- Decouple click ingestion from the redirect hot path
- Analytics service consumes the same topic

**Note:** There is **no RabbitMQ** implementation in this repository; production docs may mention it as an alternative, but the code path is Kafka.

---

## Data Flow Summary

**Write flow (create link):**

`Client → API Service → ID Service (or local Snowflake fallback) → Postgres → Redis (url:{code})`

**Read flow (redirect):**

`Client → Redirect Service → (rate limit) → Redis (url:{code}) → Postgres (if miss) → 302`

**Analytics flow:**

`Redirect Service → Kafka (click event; DLQ on persistent failure) → Analytics Service → Postgres (events + daily aggregates)`
