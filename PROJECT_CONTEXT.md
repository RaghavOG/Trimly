# Project Context – Trimly

## 1. Project Overview

**Trimly** is a scalable URL shortener built as a **production-style distributed system**: multiple Node services, Redis, PostgreSQL, and Kafka for async analytics.

The system converts long URLs into short codes, resolves them with low latency on reads, and records click analytics asynchronously.

---

## 2. Problem Statement

Long URLs are difficult to share, track, and manage. Trimly addresses this by:

- Shortening URLs and redirecting quickly
- Tracking click volume (aggregates + event log)
- Supporting custom aliases and expiration
- Authenticated users via JWT (`api-service`)
- Scaling read-heavy redirect traffic with Redis

---

## 3. High-Level Requirements

### Functional Requirements

| Requirement                     | Status in this repo                                      |
| ------------------------------- | -------------------------------------------------------- |
| Create short URL                | Implemented (`POST /api/v1/shorten`)                     |
| Redirect to long URL            | Implemented (`GET /{shortCode}` → 302)                   |
| Custom alias                    | Implemented                                              |
| Link expiration                 | Implemented (`expires_at`)                               |
| Analytics (clicks / aggregates) | Implemented (Postgres + Redis counters)                  |
| Delete / disable link           | Implemented                                              |
| Auth (signup / login / me)      | Implemented                                              |
| Rate limiting per IP            | **Not implemented** in `api-service` yet (design target) |

### Non-Functional Requirements

- Low-latency redirects (Redis first, DB fallback)
- Horizontally scalable stateless services (ECS/K8s-ready)
- Eventually consistent analytics via Kafka
- JWT-secured API for dashboard flows

Targets like **&lt;50ms p99 redirect**, **CDN**, **multi-region**, and **sharding** are **architecture goals**, not fully wired in the default codebase.

---

## 4. System Design Overview

Trimly is **read-heavy**: many more redirects than creates.

### Main components (as in this monorepo)

| Component         | Path / package            | Responsibility                               |
| ----------------- | ------------------------- | -------------------------------------------- |
| Web app           | `apps/web`                | Next.js UI; calls API over HTTP              |
| API service       | `apps/api-service`        | Auth, shorten, links, stats, dashboard APIs  |
| Redirect service  | `apps/redirect-service`   | `GET /{shortCode}` → 302; cache → DB         |
| ID service        | `apps/id-service`         | Snowflake + Base62 → `shortCode`             |
| Analytics service | `apps/analytics-service`  | Kafka consumer → Postgres + Redis `clicks:*` |
| Redis             | `@trimly/cache`           | `url:{code}`, `clicks:{code}`                |
| PostgreSQL        | `@trimly/db`              | Users, mappings, analytics tables            |
| Queue             | `@trimly/queue` (KafkaJS) | Click events topic                           |

**CDN** (e.g. CloudFront) is optional in front of the redirect domain; it is **not** part of the default `docker-compose` path.

### Data flows (implemented)

#### Write flow (create short URL)

```
Browser / Client
  → API Service
      → (auto code) ID Service GET /internal/id
      → INSERT url_mappings (Postgres)
      → SET url:{shortCode} (Redis, best-effort)
  → JSON response
```

Custom aliases skip ID service and use the client-provided code (with validation).

#### Read flow (redirect)

```
Client
  → Redirect Service
      → GET url:{shortCode} (Redis)
      → ON MISS: SELECT url_mappings (Postgres), warm Redis
      → publishClick → Kafka (fire-and-forget; does not block 302)
  → HTTP 302 Location: long_url
```

There is **no CDN hop** in the default stack; add it at the edge for production if desired.

#### Analytics flow

```
Redirect Service → Kafka (trimly.analytics.clicks)
  → Analytics Service (consumer)
      → recordClickEvent: analytics_events + analytics_daily_aggregate (Postgres)
      → incrClicks clicks:{shortCode} (Redis)
```

Analytics uses the **same PostgreSQL database** as URL mappings (no separate “analytics DB” in code).

---

## 5. Short code generation

- **Snowflake-style IDs** (`@trimly/snowflakes`) with configurable `machine_id`
- **Base62** encoding (`@trimly/base62`)

Flow for non-custom codes:

```
ID Service: next snowflake id → encode Base62 → shortCode
```

---

## 6. Database design (implemented schema)

Defined in `packages/db` (`initDb`). This is the **source of truth** for the running app.

### `users`

| Column                     | Type                 | Notes  |
| -------------------------- | -------------------- | ------ |
| `id`                       | BIGINT IDENTITY PK   |        |
| `email`                    | TEXT UNIQUE NOT NULL |        |
| `password_hash`            | TEXT NOT NULL        | bcrypt |
| `created_at`, `updated_at` | TIMESTAMPTZ          |        |

### `url_mappings`

| Column                     | Type              | Notes                               |
| -------------------------- | ----------------- | ----------------------------------- |
| `short_code`               | VARCHAR(32) PK    |                                     |
| `long_url`                 | TEXT NOT NULL     |                                     |
| `user_id`                  | BIGINT FK → users |                                     |
| `status`                   | TEXT              | `active` \| `disabled` \| `deleted` |
| `expires_at`               | TIMESTAMPTZ NULL  |                                     |
| `created_at`, `updated_at` | TIMESTAMPTZ       |                                     |

There is **no separate numeric surrogate id** for mappings in the current schema; `short_code` is the primary key.

### `analytics_events`

| Column        | Type        | Notes                |
| ------------- | ----------- | -------------------- |
| `event_id`    | TEXT PK     | Idempotency / dedupe |
| `short_code`  | VARCHAR(32) |                      |
| `occurred_at` | TIMESTAMPTZ |                      |
| `created_at`  | TIMESTAMPTZ |                      |

Raw events do **not** currently store country, device, or referrer (those can be added in a migration if product needs them).

### `analytics_daily_aggregate`

| Column              | Type         | Notes             |
| ------------------- | ------------ | ----------------- |
| `short_code`, `day` | composite PK |                   |
| `clicks`            | BIGINT       | rolled up per day |

Higher-level design ideas (extra columns, partitioning) may appear in `docs/05_DB_SCHEMA.md`; **runtime behavior** follows `packages/db` until migrations align them.

---

## 7. Caching strategy

**Cache-aside** for redirects:

1. Try Redis `url:{shortCode}`
2. On miss, load from Postgres, then `SET` with TTL derived from `expires_at` when applicable

### Redis keys in code

| Key                  | Value / use                       |
| -------------------- | --------------------------------- |
| `url:{shortCode}`    | Long URL string for fast redirect |
| `clicks:{shortCode}` | Incremented by analytics consumer |

Patterns like `expiry:{code}` or `rate:{ip}` appear in some design docs but are **not** written by the current services.

---

## 8. Scaling strategy (targets vs repo)

| Concern          | Direction                                                                           |
| ---------------- | ----------------------------------------------------------------------------------- |
| Read load        | More redirect replicas + Redis memory + connection pooling                          |
| Write load       | API replicas + Postgres tuning                                                      |
| Hot keys         | Redis; optional CDN for static edge cache of redirects (careful with TTL vs expiry) |
| Analytics volume | Kafka partitions, consumer scale, aggregate tables                                  |
| DB size          | Sharding / read replicas — **future**; not implemented in app code                  |

---

## 9. Security & abuse prevention

**Implemented:** password hashing (signup), JWT for API, HTTPS in production (deployment concern), basic URL validation on shorten.

**Roadmap / docs-only:** per-IP rate limiting in Redis, domain blocklists, CAPTCHA, API keys for heavy usage — not all are enforced in `api-service` yet.

---

## 10. Tech stack (this repository)

| Layer            | Technology                                 |
| ---------------- | ------------------------------------------ |
| Backend services | Node.js, **native `http`** (not Express)   |
| Shared libraries | `packages/*` (db, cache, queue, logger, …) |
| Frontend         | Next.js (`apps/web`)                       |
| Cache            | Redis (`redis` npm client)                 |
| Database         | **PostgreSQL** only (`pg`)                 |
| Queue            | **Apache Kafka** (KafkaJS)                 |
| ID               | Snowflake module + Base62                  |
| Containers       | Docker / docker-compose                    |
| Prod reference   | See `docs/10_AWS_PRODUCTION_SETUP.md`      |

Cassandra, RabbitMQ, Prometheus/Grafana are **not** wired in this repo; they remain optional ecosystem choices for future deployments.

---

## 11. Design decisions

| Decision               | Rationale                                               |
| ---------------------- | ------------------------------------------------------- |
| Base62                 | Short, URL-safe codes                                   |
| Snowflake + machine id | Distributed unique IDs without coordination per insert  |
| Redis                  | Sub-millisecond cache for hot read path                 |
| Kafka for clicks       | Decouple redirect latency from analytics write path     |
| Single Postgres        | Simpler ops; analytics in same DB with aggregate tables |
| Microservice split     | Scale redirect/API/analytics independently              |

---

## 12. Future improvements

- Per-IP / per-user rate limiting in Redis
- Richer analytics dimensions (geo, device, referrer) in schema + ingestion
- QR codes, custom domains, admin tooling (partially reflected in UI mocks)
- CDN + WAF in front of public redirect/API hosts

---

## 13. Learning goals

This project demonstrates:

- Read-heavy system design, caching, and fallbacks
- Event-driven analytics with idempotent writes
- JWT-authenticated APIs and a modern frontend
- Dockerized multi-service layout and production deployment docs

---

## 14. Summary

Trimly in this repository is a **working multi-service URL shortener**: Postgres for truth, Redis for speed, Kafka for click streaming, and a Next.js dashboard. **Data flows and schemas above match `packages/db` and the service code**; broader scalability features (CDN, sharding, Cassandra, etc.) are **architectural directions**, not mandatory for the current implementation.

For deeper API and schema design notes, see also `docs/04_API.md`, `docs/05_DB_SCHEMA.md`, and `AGENTS.md`.
