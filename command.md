# Trimly - Commands Cheat Sheet

## Start (dev)
`docker compose up -d --build`

## Stop (keep volumes)
`docker compose down`

## Stop + wipe data (careful)
`docker compose down -v`

## Restart
`docker compose restart`

## View status / health
`docker compose ps`

## Logs
- api-service: `docker compose logs -f api-service`
- redirect-service: `docker compose logs -f redirect-service`
- id-service: `docker compose logs -f id-service`
- analytics-service: `docker compose logs -f analytics-service`
- nginx: `docker compose logs -f nginx`
- postgres: `docker compose logs -f postgres`
- redis: `docker compose logs -f redis`

## Health check (end-to-end readiness)
- Node.js: `node scripts/health-check.js`

## Smoke test (create -> redirect -> stats)
- Node.js: `node scripts/smoke-test.js`

## Env variables (where to put what)
- Put all editable values in `.env` (copy from `.env.example`).
- `docker-compose.yml` reads these vars and injects them into services.
- Container-internal service endpoints should use Docker names:
  - `id-service`, `redirect-service`, `analytics-service`, `postgres`, `redis`, `kafka`.
- Host machine access uses mapped ports:
  - nginx `http://localhost:8080` (or `${NGINX_PORT}`)

## Authentication usage
- API auth is controlled by:
  - `AUTH_ENABLED=true|false`
  - `API_KEYS=key1,key2,...`
- Send key in either:
  - `x-api-key: <key>`
  - `Authorization: Bearer <key>`
- Protected endpoints:
  - `POST /api/v1/shorten`
  - `GET /api/v1/stats/{shortCode}`
  - `DELETE /api/v1/{shortCode}`

## Frontend
- Open: `http://localhost:8080/app`
- Use API key from `.env` (`dev-secret-key` by default)

