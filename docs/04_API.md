# Trimly – API Design

This document specifies the external HTTP contract for Trimly. Paths, status codes, and error formats are part of the public API.

## 0. Base URLs
- Redirect (client-facing): `https://trim.ly/{shortCode}`
- API (authenticated + management): `https://api.trim.ly`

## 1. Authentication & Authorization
### 1.1 API key auth (recommended)
- Header: `Authorization: Bearer <apiKey>`
- Server must:
  - hash/compare stored API keys
  - map the key to a user_id and role
  - return `401` if missing/invalid
  - return `403` if authenticated but not allowed

## 2. Request/Response Error Format (all endpoints)
Non-2xx responses should use:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "human-readable detail",
    "requestId": "req_..."
  }
}
```

## 3. Create Short URL
`POST /api/v1/shorten`

### Headers
- `Authorization: Bearer <apiKey>` (optional if guests allowed; see permissions)
- `Idempotency-Key: <string>` (optional but recommended for retries)

### Body
```json
{
  "longUrl": "https://example.com/path",
  "customAlias": "my-alias",
  "expiresAt": "2026-12-31T23:59:59Z"
}
```

### Validation rules
- `longUrl`:
  - must be a parseable `http` or `https` URL
  - length <= configured max (default 2048)
- `customAlias`:
  - must match `[a-zA-Z0-9_-]{1,32}`
  - normalized (default: lowercase)
- `expiresAt`:
  - ISO-8601 timestamp, must be in the future

### Responses
- `201 Created`
```json
{
  "shortUrl": "https://trim.ly/abc123",
  "shortCode": "abc123",
  "expiresAt": "2026-12-31T23:59:59Z"
}
```
- `400 Bad Request` (invalid input)
- `401 Unauthorized` (missing/invalid API key when required)
- `403 Forbidden` (guest not allowed, or policy denies)
- `409 Conflict` (alias already taken by an active/in-use code)
- `429 Too Many Requests` (rate limited)

## 4. Redirect
`GET /{shortCode}`

### Responses
- `302 Found`
  - `Location: <longUrl>`
  - `Cache-Control: public, max-age=<short>` (optional; prefer caching via CDN, not the redirect service)
  - redirect must never serve expired/inactive mappings
- `410 Gone` for expired/inactive codes (preferred)
- `404 Not Found` for unknown codes
- `400 Bad Request` for invalid code format

### Click tracking behavior
On success, the redirect service should emit an asynchronous click event. Redirect correctness must not depend on analytics availability.

## 5. Get Analytics
`GET /api/v1/stats/{shortCode}`

### Headers
- `Authorization: Bearer <apiKey>` (required for non-public stats)

### Query parameters (recommended)
- `from`: ISO-8601 timestamp/date (inclusive)
- `to`: ISO-8601 timestamp/date (exclusive)
- default window: last 24 hours

### Response (example)
```json
{
  "shortCode": "abc123",
  "range": { "from": "2026-01-01", "to": "2026-01-02" },
  "metrics": {
    "clicks": 1234,
    "uniqueIps": 87
  },
  "daily": [
    { "day": "2026-01-01", "clicks": 1234, "uniqueIps": 87 }
  ]
}
```

### Responses
- `200 OK` (success)
- `401` / `403` (authz/authn issues)
- `404` (code not found or not owned/accessible)

## 6. Disable/Delete URL
`DELETE /api/v1/{shortCode}`

### Behavior
- Soft-delete by setting status (`deleted` or `disabled`)
- Must invalidate cached entries best-effort

### Responses
- `204 No Content` (success)
- `401` / `403`
- `404` (not found or not accessible)

## 7. Update Expiration / Status
`PATCH /api/v1/{shortCode}`

### Body
```json
{
  "expiresAt": "2026-12-31T23:59:59Z",
  "status": "active"
}
```

### Responses
- `200 OK` (updated)
- `400` validation errors
- `401` / `403`
- `404` (not found or not accessible)

## 8. Idempotency guidance
- `Idempotency-Key` is only required for `POST /api/v1/shorten`.
- If the same key is reused, return the same `shortCode` and `shortUrl` for as long as the original mapping remains resolvable.