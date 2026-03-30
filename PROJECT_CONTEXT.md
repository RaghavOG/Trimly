# Project Context – Trimly

## 1. Project Overview

**Trimly** is a scalable URL shortener designed using distributed systems principles.
The system converts long URLs into short, unique codes and redirects users to the original URL with very low latency.

This project is designed not as a simple CRUD app, but as a **production-style distributed system** that can handle high read traffic, hot keys, and large-scale data.

---

## 2. Problem Statement

Long URLs are difficult to share, track, and manage. Trimly solves this by:

* Converting long URLs into short links
* Redirecting users quickly
* Tracking analytics like clicks, location, device, and referrer
* Supporting custom aliases and expiration
* Handling high traffic efficiently

---

## 3. High-Level Requirements

### Functional Requirements

* Create short URL
* Redirect short URL to original URL
* Custom alias support
* Link expiration
* Analytics tracking
* Delete link
* Rate limiting to prevent abuse

### Non-Functional Requirements

* Low latency redirect (< 50ms)
* High availability
* High scalability (billions of URLs)
* Fault tolerance
* Eventually consistent analytics
* Secure and abuse-resistant

---

## 4. System Design Overview

Trimly is a **read-heavy system** where redirects happen much more frequently than URL creation.

### Main Components

| Component         | Responsibility        |
| ----------------- | --------------------- |
| API Service       | Create short URL      |
| Redirect Service  | Redirect short → long |
| ID Generator      | Generate unique IDs   |
| Redis Cache       | Fast URL lookup       |
| Database          | Store URL mappings    |
| Queue             | Event streaming       |
| Analytics Service | Process click data    |
| CDN               | Edge caching          |

### Data Flow

#### Write Flow (Create Short URL)

```
Client → API Service → ID Generator → Database → Redis Cache → Response
```

#### Read Flow (Redirect)

```
Client → CDN → Redirect Service → Redis → Database → Redirect
```

#### Analytics Flow

```
Redirect Service → Queue → Analytics Service → Analytics DB
```

---

## 5. Short Code Generation

Trimly uses:

* **Distributed ID generation** (Snowflake)
* **Base62 encoding**

Flow:

```
Unique ID → Base62 Encoding → Short Code
```

Why Base62?

* Shorter URLs
* Uses numbers + lowercase + uppercase
* Large number of combinations

---

## 6. Database Design

### URL Table

| Field      | Description       |
| ---------- | ----------------- |
| id         | Unique numeric ID |
| short_code | Short URL code    |
| long_url   | Original URL      |
| created_at | Creation time     |
| expires_at | Expiration time   |
| user_id    | Owner             |
| is_active  | Soft delete flag  |

### Analytics Table

| Field      | Description    |
| ---------- | -------------- |
| short_code | Short code     |
| timestamp  | Click time     |
| country    | User location  |
| device     | Device type    |
| referrer   | Traffic source |

---

## 7. Caching Strategy

Trimly uses **Redis** to cache frequently accessed URLs.

### Cache Pattern

**Cache Aside Pattern**

```
1. Check Redis
2. If miss → Query DB
3. Store in Redis
4. Return response
```

### Redis Keys

| Key           | Value         |
| ------------- | ------------- |
| url:{code}    | long URL      |
| expiry:{code} | expiry        |
| clicks:{code} | click counter |
| rate:{ip}     | rate limiting |

---

## 8. Scaling Strategy

To scale Trimly to millions/billions of URLs:

| Problem            | Solution                |
| ------------------ | ----------------------- |
| Database overload  | Sharding                |
| High read traffic  | Redis                   |
| Hot links          | CDN                     |
| Analytics overload | Queue                   |
| ID collisions      | Snowflake               |
| High latency       | Multi-region deployment |

---

## 9. Security & Abuse Prevention

* Rate limiting per IP/user
* URL validation
* Blacklist malicious domains
* Limit custom aliases
* CAPTCHA for suspicious activity
* API key for heavy usage

---

## 10. Tech Stack

| Layer            | Technology             |
| ---------------- | ---------------------- |
| Backend          | Node.js / Express      |
| Frontend         | Next.js                |
| Cache            | Redis                  |
| Database         | PostgreSQL / Cassandra |
| Queue            | Kafka / RabbitMQ       |
| ID Generation    | Snowflake              |
| Containerization | Docker                 |
| Deployment       | AWS                    |
| CDN              | CloudFront             |
| Monitoring       | Prometheus + Grafana   |

---

## 11. Design Decisions

| Decision            | Reason                |
| ------------------- | --------------------- |
| Base62              | Short URLs            |
| Snowflake ID        | Distributed unique ID |
| Redis               | Fast reads            |
| Queue for analytics | Async processing      |
| Sharding            | Scale database        |
| CDN                 | Reduce latency        |
| Microservices       | Independent scaling   |

---

## 12. Future Improvements

* QR code generation
* Custom domains
* Link preview
* Password-protected links
* A/B testing links
* Link scheduling
* Malware detection
* Admin dashboard
* Multi-region active-active setup

---

## 13. Learning Goals From This Project

This project demonstrates understanding of:

* System Design
* Distributed Systems
* Caching
* Database Sharding
* Event-driven Architecture
* Rate Limiting
* API Design
* Docker & Deployment
* Backend Architecture
* Scalability Engineering

---

## 14. Summary

Trimly is designed as a **scalable, distributed, low-latency URL shortener** that can handle very high read traffic using caching, distributed ID generation, asynchronous analytics, and database sharding.

The system prioritizes:

* Fast redirects
* High availability
* Scalability
* Fault tolerance
* Clean architecture
