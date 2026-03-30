# Trimly Services (Agents)

Trimly is built using multiple services (agents), each responsible for a specific task.

---

## 1. API Service
**Responsibility:**
- Create short URLs
- Handle custom aliases
- Set expiration
- Validate URLs
- Store mapping in database

**Endpoint:**
POST /api/v1/shorten

---

## 2. Redirect Service
**Responsibility:**
- Handle redirects
- Check Redis cache
- Fallback to database
- Return HTTP 302

**Endpoint:**
GET /:shortCode

---

## 3. ID Generator Service
**Responsibility:**
- Generate unique IDs
- Snowflake ID generation
- Convert ID to Base62

---

## 4. Analytics Service
**Responsibility:**
- Consume click events from queue
- Process analytics data
- Store analytics in database

---

## 5. Cache (Redis)
**Stores:**
- url:{code} → long URL
- expiry:{code}
- clicks:{code}
- rate:{ip}

---

## 6. Database
**Stores:**
- URL mappings
- Users
- Analytics

---

## 7. Queue (Kafka / RabbitMQ)
**Purpose:**
- Handle analytics asynchronously
- Prevent redirect service slowdown

---

## Data Flow Summary

Write Flow:
Client → API Service → ID Service → DB → Cache

Read Flow:
Client → Redirect Service → Cache → DB

Analytics Flow:
Redirect → Queue → Analytics Service → Analytics DB