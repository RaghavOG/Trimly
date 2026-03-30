# Trimly – Testing

## 1. Testing goals
- Ensure redirect correctness (no redirect for expired/inactive codes)
- Validate cache behavior (cache-aside correctness + TTL alignment)
- Verify write path correctness under concurrency (alias collisions, idempotency)
- Confirm analytics is decoupled from redirects (queue failures do not break redirect)
- Prevent common security issues (SSRF-like host targets, invalid URL handling)

## 2. Unit Tests
Core logic tests (examples):
- Base62 encoding/decoding (if decoding exists) and alphabet correctness
- ID generator behavior:
  - monotonic ordering assumptions (where applicable)
  - sequence overflow handling
- URL validation and normalization:
  - scheme enforcement (`http/https`)
  - length enforcement
  - trimming and canonical host casing
  - SSRF-like protections (deny local/private/reserved targets)
- Custom alias validation:
  - allowed chars
  - max length
  - normalization rules (lowercasing)
- Rate limiter:
  - token bucket correctness
  - window reset behavior
- Cache key builders and TTL computations:
  - TTL never negative
  - TTL aligned to `expiresAt`

## 3. Integration Tests
Run against real services with test containers or docker compose:
- Create URL:
  - API write -> Postgres row exists
  - Redis entry created with correct TTL
- Redirect cache hit:
  - mapping exists in Redis -> `302` and correct `Location`
  - click event emitted to queue (can be stubbed)
- Redirect cache miss:
  - mapping absent in Redis -> DB lookup -> Redis repopulated -> `302`
- Expiration:
  - create with short `expiresAt`
  - redirect after expiration -> `410 Gone` (or configured `404`)
  - ensure Redis TTL expiry removes the mapping
- Disable/delete:
  - disable a code -> redirect must not redirect
  - ensure Redis invalidation is attempted
- Alias collision:
  - concurrently create with same `customAlias`
  - ensure exactly one wins and others get `409 Conflict`
- Idempotency:
  - reuse `Idempotency-Key` -> return same short code and not create duplicates

## 4. Contract tests (API correctness)
- Validate status codes and JSON error schema across endpoints
- Validate request/response schema:
  - `POST /api/v1/shorten`
  - `GET /api/v1/stats/{shortCode}`
  - `DELETE /api/v1/{shortCode}`
  - `PATCH /api/v1/{shortCode}`
- Redirect contract tests:
  - unknown code -> `404`
  - invalid code format -> `400`
  - inactive/expired -> `410/404`

## 5. Load & performance tests
Use `k6` (or equivalent) with realistic traffic patterns:
- Baselines:
  - 10K redirects/sec
  - 50K redirects/sec
  - 100K redirects/sec
- Hot-key scenario:
  - simulate a small set of popular short codes (test Redis hit + cache stability)
- Mixed workload:
  - concurrent writes (create/delete) + redirects
- Assertions:
  - redirect p95 stays within target
  - error rate does not spike
  - queue lag stays bounded

## 6. Failure / chaos tests
Validate graceful degradation and correctness:
- Redis down:
  - redirect falls back to Postgres
  - redirect latency increases but correctness remains
  - cache repopulation occurs after Redis recovery
- Postgres down:
  - redirect returns safe error responses (no incorrect redirects)
  - API writes fail fast with clear error codes
- Queue down:
  - redirect should not block on analytics publishing
  - events retry/buffer per policy
  - analytics catch-up after recovery
- Partial failures:
  - queue consumer slower than producer -> verify backpressure handling

## 7. Security tests
Minimum recommended tests:
- Reject non-http(s) schemes (`file://`, `ftp://`, etc.)
- SSRF-like denial list for local/private/reserved IP targets
- Custom alias injection payloads (ensure strict charset validation)
- Auth failures:
  - missing API key -> `401`
  - key without permission -> `403`
- Rate limiting:
  - verify `429` behavior and `Retry-After` header (if implemented)