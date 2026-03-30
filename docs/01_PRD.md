# Trimly – Product Requirements Document (PRD)

## 1. Overview
Trimly is a URL shortening service that converts long URLs into short codes and redirects clients to the original URL with low latency. The platform supports custom aliases, link expiration, click analytics, and abuse prevention through rate limiting.

System components (conceptually):
API service (writes), redirect service (reads), ID generator (unique codes), Redis (caching), Postgres (source of truth), and a queue + analytics service (async analytics).

## 2. Problem Statement
Users need short, shareable links that:
- Resolve quickly at scale (read-heavy workload)
- Can be managed (expiration, disable/delete)
- Provide analytics without slowing down redirects
- Resist abuse (spam/phishing/link bombing)

## 3. Goals (What “production ready” means)
- Redirect latency: `p50 < 20ms`, `p95 < 50ms` (excluding client network)
- Availability: `>= 99.9%` monthly for redirect endpoint
- Throughput: sustain `100K+ redirects/sec` with horizontal scaling
- Cache effectiveness: `cache hit ratio >= 80%` for active codes
- Correctness: never redirect to an expired/inactive link
- Analytics freshness: within minutes (eventual consistency)
- Operability: clear monitoring, alerting, and runbooks for each subsystem

## 4. Non-Goals
- No real-time dashboards (analytics are eventually consistent)
- No social features (followers, feeds, etc.)
- No URL “rich cards” or previews in this iteration
- No full-blown multi-tenant enterprise portal
- No URL content scanning/sandboxing in this PRD (we do basic validation + abuse controls)

## 5. Users & Permissions
| User Type | Capabilities |
|----------|--------------|
| Guest user | Create short URLs (no analytics access unless configured) |
| Registered user | Create, delete/disable, view analytics for owned links |
| Admin | Disable/remove malicious links; manage enforcement |

Notes:
- Authorization model is API-key based (documented in `docs/04_API.md`).
- Guest behavior is defined so the redirect path stays open and fast.

## 6. Functional Requirements
### 6.1 Create a short URL
- Accept a `longUrl`
- Validate and normalize input (see security + validation section)
- Generate a short code using the ID generator (Snowflake -> Base62)
- Persist mapping in Postgres
- Cache the mapping in Redis for fast redirects

### 6.2 Custom aliases
- Optional `customAlias` can be supplied by the user
- Enforce alias rules (allowed chars, length, case handling)
- If alias is already taken and active, return `409 Conflict`

### 6.3 Expiration
- Optional `expiresAt` supported at creation time
- Redirect must not send clients to expired links
- Support updating expiration (`PATCH`) for owned links

### 6.4 Disable / delete
- Users can disable/delete a short code they own
- Redirect service must refuse redirect for inactive/deleted links
- Admin can remove malicious links

### 6.5 Redirect behavior
- `GET /{shortCode}` performs the lookup and issues HTTP redirect
- Unknown short codes return a non-redirect error response
- Expired codes return a non-redirect error response

### 6.6 Analytics
- Redirect service records click events asynchronously
- Analytics service consumes events from the queue and stores aggregated data
- Users can query stats by `shortCode` (auth required)

### 6.7 Abuse prevention
- Rate limit:
  - Write endpoints (create/delete/update)
  - Analytics/redirect traffic per client IP (and optionally per API key)
- Basic URL safety validation (protocol, length, and SSRF-like host filtering)

## 7. Redirect and Error Semantics (Contract)
Redirect endpoint outcomes:
- Success: `302` with `Location: <longUrl>`
- Inactive or expired: `410 Gone` (preferred) or `404 Not Found` (configurable)
- Unknown code: `404 Not Found`
- Invalid code format: `400 Bad Request`

Error response body (for API endpoints):
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "human-readable explanation",
    "requestId": "req_..."
  }
}
```

## 8. Security & Validation Requirements
- Only allow `http` and `https` schemes
- Normalize URLs (trim spaces; canonicalize host casing)
- Enforce maximum `longUrl` length (configurable, default 2048 chars)
- Deny requests that look like SSRF targets:
  - block private/reserved IP ranges and localhost by default
  - deny `file://`, `ftp://`, and other non-http(s) schemes
- Validate `customAlias`:
  - allowed chars: `[a-zA-Z0-9_-]`
  - normalize to lowercase (if case-insensitive)
  - enforce length (`1..32`)
- Store API keys securely (store hashes, never plaintext)
- Ensure all traffic uses TLS in production

## 9. Non-Functional Requirements
### 9.1 Performance
- Read path optimized for cache hits (Redis lookups + minimal allocations)
- Cache TTL aligns with `expiresAt` for correct expiration behavior
- Async analytics decouples redirect latency from analytics storage

### 9.2 Consistency model
- Redirect mapping is strongly consistent with Postgres at write time
- Redirect correctness for expiration/inactive links is prioritized over “always-fast” behavior
- Analytics is eventually consistent (at-least-once event delivery)

### 9.3 Observability
Required:
- Metrics: RPS, latency histograms, cache hit rate, DB/Redis error rate, queue lag, consumer throughput
- Structured logs with correlation IDs (`requestId` / `traceId`)
- Distributed tracing across API -> DB/Redis and redirect -> queue -> analytics consumer

## 10. Success Metrics & KPIs (Operational)
- Redirect:
  - `p95 latency`
  - `5xx rate`
  - `cache hit ratio`
  - `expired/inactive rate`
- System health:
  - Redis connection errors
  - Postgres query latency + slow query count
  - Kafka/RabbitMQ consumer lag
- Analytics:
  - event consumption rate
  - time-to-availability for stats endpoints

## 11. Risks & Mitigations
- Spam/phishing links
  - Mitigation: validation + rate limiting + admin removal workflow
- Hot-key traffic spikes (popular codes)
  - Mitigation: CDN + Redis scaling + request sampling for analytics
- Cache stampedes
  - Mitigation: TTL + jitter + singleflight/lock patterns where needed
- Database overload
  - Mitigation: cache-aside, DB read replicas, query tuning, safe fallbacks
- Clock skew (Snowflake)
  - Mitigation: NTP + monotonic clock safeguards in ID generator