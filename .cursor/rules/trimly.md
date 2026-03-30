# Trimly Engineering Rules

## Project Overview
Trimly is a scalable URL shortener designed using distributed systems principles.
The system consists of multiple services: API service, Redirect service, ID generator,
Analytics service, Cache (Redis), Database, and Queue.

---

## Architecture Principles
1. Redirect path must be extremely fast (use Redis).
2. Writes go through API service and database.
3. Use Base62 encoding for short code generation.
4. Use distributed ID generation (Snowflake or similar).
5. Analytics must be asynchronous (via queue).
6. Services should be stateless.
7. All services must be dockerized.
8. Use environment variables for configuration.
9. Follow clean architecture (controller → service → repository).
10. Add logging and metrics to all services.

---

## Code Standards
- Use TypeScript.
- Use async/await (no raw promises).
- Proper error handling required.
- Use service layer (no DB calls directly from controllers).
- Use repository pattern for DB access.
- Add unit tests for core logic.
- Write clean and modular code.

---

## Redis Rules
- Use cache-aside pattern.
- Key format:
  - url:{code}
  - expiry:{code}
  - clicks:{code}
  - rate:{ip}
- Always set TTL where applicable.

---

## API Rules
### Create Short URL
POST /api/v1/shorten

### Redirect
GET /:code

### Analytics
GET /api/v1/stats/:code

### Delete
DELETE /api/v1/:code

---

## Performance Rules
- Redirect API response time < 50ms
- Cache hit ratio > 80%
- Use connection pooling
- Use indexing on short_code
- Avoid synchronous analytics writes

---

## Security Rules
- Rate limit URL creation
- Validate URLs before storing
- Prevent duplicate custom aliases
- Add abuse detection later