# Trimly - AWS Production Setup (Step-by-Step)

This guide explains how to run Trimly in production on AWS with high availability, security, and observability.

## 1) Target AWS Architecture

Use managed services where possible:

- Compute: `ECS Fargate` for app containers
- Container registry: `ECR`
- Database: `RDS PostgreSQL` (Multi-AZ)
- Cache: `ElastiCache Redis`
- Queue: `MSK (Kafka)` for analytics pipeline
- Edge/load balancing: `Application Load Balancer (ALB)`
- DNS + TLS: `Route53` + `ACM`
- Secrets: `AWS Secrets Manager` + `SSM Parameter Store`
- Monitoring: `CloudWatch Logs`, `CloudWatch Metrics`, `CloudWatch Alarms`
- Optional CDN: `CloudFront` (for web/static)

Service mapping from this repo:

- `api-service` -> ECS service
- `redirect-service` -> ECS service
- `id-service` -> ECS service (private)
- `analytics-service` -> ECS service (private)
- `postgres` in compose -> RDS Postgres
- `redis` in compose -> ElastiCache Redis
- `kafka/zookeeper` in compose -> MSK
- `nginx` in compose -> ALB listener/routing rules

## 2) Environments

Create separate AWS environments:

- `staging`: pre-prod validation
- `production`: live traffic

Use separate:

- VPCs (recommended) or at least separate subnets
- DB/Redis/MSK clusters
- ECS clusters/services
- Secrets and parameter paths

## 3) Domain and TLS

Recommended domains:

- `trim.ly` -> redirect domain
- `api.trim.ly` -> API domain
- `app.trim.ly` -> web app domain

Steps:

1. Create hosted zone in Route53.
2. Request ACM certificates in the same region as ALB.
3. Validate certs via DNS.
4. Add Route53 aliases to ALB/CloudFront.

## 4) VPC and Network Layout

Create a VPC across at least 2 AZs:

- Public subnets (2): ALB + NAT gateways
- Private app subnets (2): ECS tasks
- Private data subnets (2): RDS, Redis, MSK

Security groups:

- `alb-sg`: allow 80/443 from internet
- `ecs-sg`: allow app ports only from `alb-sg`
- `rds-sg`: allow 5432 only from `ecs-sg`
- `redis-sg`: allow 6379 only from `ecs-sg`
- `msk-sg`: allow broker ports only from `ecs-sg`

Important:

- Do not expose DB/Redis/MSK publicly.
- Restrict outbound egress as per policy.

## 5) Provision Data Services

### 5.1 RDS PostgreSQL

- Engine: PostgreSQL 16+
- Multi-AZ enabled
- Automated backups + PITR enabled
- Encryption at rest enabled
- Performance Insights enabled
- Subnet group: private data subnets

### 5.2 ElastiCache Redis

- Redis 7+
- Replication group with at least 1 replica
- Automatic failover enabled
- Transit + at-rest encryption enabled
- Private subnet group only

### 5.3 MSK (Kafka)

- 3 broker setup (minimum for production)
- Private-only access
- Configure topic for analytics clicks, e.g. `trimly.analytics.clicks`
- Enable broker metrics to CloudWatch

## 6) Container Build and Registry

Create ECR repositories:

- `trimly-api-service`
- `trimly-redirect-service`
- `trimly-id-service`
- `trimly-analytics-service`
- `trimly-web` (if deploying web via ECS)

CI build flow:

1. Build image from each service Dockerfile.
2. Tag image with commit SHA and environment tag.
3. Push to ECR.

Example tags:

- `:sha-<gitsha>`
- `:staging`
- `:prod`

## 7) ECS Fargate Setup

Create one ECS cluster per environment.

Create ECS task definitions for:

- `api-service`
- `redirect-service`
- `id-service`
- `analytics-service`

Use these settings:

- Launch type: Fargate
- CPU/memory per service based on load
- Health check endpoint: `/readyz`
- Log driver: awslogs
- Secrets from Secrets Manager

Service exposure:

- Public via ALB: `api-service`, `redirect-service`, and optionally `web`
- Private only: `id-service`, `analytics-service`

## 8) ALB Routing (replace nginx)

Create ALB with HTTPS listener (443).

Routing rules:

- Host `api.trim.ly` -> target group `api-service`
- Host `trim.ly` -> target group `redirect-service`
- Host `app.trim.ly` -> target group `web` (if web on ECS)

Optional:

- Port 80 listener redirects all traffic to 443.

## 9) Production Environment Variables

Use your compose variables, but with managed endpoints:

- `POSTGRES_URL=postgres://...@<rds-endpoint>:5432/trimly`
- `REDIS_URL=redis://<elasticache-endpoint>:6379/0`
- `KAFKA_BROKERS=<msk-broker-1>:9092,<msk-broker-2>:9092,...`
- `KAFKA_ANALYTICS_TOPIC=trimly.analytics.clicks`
- `BASE_URL=https://trim.ly`
- `NODE_ENV=production`
- `AUTH_ENABLED=true`
- `JWT_SECRET=<from Secrets Manager>`

Web env:

- `NEXT_PUBLIC_API_BASE=https://api.trim.ly`
- `NEXT_PUBLIC_REDIRECT_URL=https://trim.ly`

## 10) Secrets Management

Store secrets in AWS Secrets Manager:

- DB credentials
- JWT secret
- Any API private keys

Store non-secret config in SSM Parameter Store:

- topic names
- feature flags
- non-sensitive app settings

Never commit prod secrets to the repo.

## 11) Database Migrations and Release Order

For each deployment:

1. Run DB migrations first (backward compatible).
2. Deploy `id-service` and `analytics-service`.
3. Deploy `api-service`.
4. Deploy `redirect-service`.
5. Deploy web app.

Use rolling deployments and health checks.

## 12) CI/CD Pipeline (Recommended)

Use GitHub Actions (or CodePipeline):

1. `pnpm install`
2. `pnpm lint && pnpm typecheck`
3. Build and push Docker images to ECR
4. Run migrations
5. Update ECS task definitions with new image tags
6. Deploy ECS services
7. Smoke test:
   - auth signup/login
   - `POST /api/v1/shorten`
   - redirect `GET /:shortCode`
   - analytics ingestion path

Promote:

- `main` -> staging
- release tag/manual approval -> production

## 13) Auto Scaling

Configure ECS autoscaling:

- `api-service`: CPU + request count target
- `redirect-service`: CPU + ALB target response time
- `analytics-service`: CPU + queue lag metric

Set sensible min/max tasks per service.

## 14) Logging, Metrics, and Alerts

### Logs

- Stream all containers to CloudWatch Logs.
- Set retention policy (e.g. 30-90 days).

### Metrics

- ALB 5xx, latency
- ECS CPU/memory
- RDS CPU/connections/storage
- Redis memory/evictions
- MSK consumer lag

### Alerts

Create CloudWatch alarms for:

- high 5xx or latency on redirect/API
- ECS task crash loops
- DB connection exhaustion
- Redis evictions spikes
- analytics consumer lag threshold breaches

## 15) Security Hardening

- Enforce HTTPS everywhere.
- Put WAF in front of ALB.
- Enable IAM least privilege for task roles.
- Enable encryption at rest/in transit for all data stores.
- Regularly rotate secrets.
- Optionally add AWS Shield and GuardDuty.

## 16) Backup and Disaster Recovery

- RDS automated snapshots + PITR.
- Regular restore drill (staging restore test).
- Redis is cache-first, but still keep replication/failover.
- MSK retention configured for replay.
- Document RTO/RPO targets.

## 17) Go-Live Checklist

- [ ] ACM cert valid and attached to ALB
- [ ] Route53 records point to ALB/CloudFront
- [ ] All ECS services healthy in 2+ AZs
- [ ] RDS Multi-AZ + backups enabled
- [ ] Redis replication and failover enabled
- [ ] MSK brokers healthy and topic created
- [ ] Secrets loaded from Secrets Manager
- [ ] Alarms configured and tested
- [ ] Smoke tests pass on production domain
- [ ] Rollback plan verified

## 18) Rollback Plan

If release fails:

1. Revert ECS service task definition to previous stable revision.
2. Scale down bad revision tasks.
3. Verify `/readyz` and core flows.
4. If migration issue, run pre-approved rollback migration or hotfix migration.

Keep at least one known-good image tag per service.
