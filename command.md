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
- Windows PowerShell: `powershell -ExecutionPolicy Bypass -File scripts/health-check.ps1`

## Smoke test (create -> redirect -> stats)
- Windows PowerShell: `powershell -ExecutionPolicy Bypass -File scripts/smoke-test.ps1`

