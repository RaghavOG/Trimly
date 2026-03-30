## Trimly

Built Trimly, a scalable URL shortener designed for high read traffic using:

- Redis caching
- Base62 encoding
- Distributed ID generation (Snowflake-like)
- Asynchronous analytics pipeline

This repo is structured as a pnpm monorepo with separate services and shared libraries.

### Local dev

1. Install dependencies: `pnpm install`
2. Configure environment: copy `.env` and adjust values as needed
3. Start services: `pnpm -r dev`

### High-level services

- `api-service`: create short URLs
- `redirect-service`: resolve short URLs and redirect
- `id-service`: distributed Snowflake ID generator
- `analytics-service`: click tracking consumer (async pipeline)
- `auth-service`: optional user accounts

For system design docs, see `system-design/`.

