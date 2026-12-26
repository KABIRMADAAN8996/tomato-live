# Tomato Live — System Architecture
Tomato Live is a real-time food-delivery dispatch backend built with **Node.js**, **Express**, and **MongoDB (Mongoose)**, documented with **Swagger/OpenAPI** at `/docs`.
## 1. High-Level Layers
* **API & Documentation (`src/app.js`, `src/server.js`, `src/docs/`, `src/routes/`):** REST endpoints for orders, payments, riders, dispatch, surge status, support queries, and OpenAPI docs.
* **Middleware (`src/middleware/`):** Authentication (JWT), request validation, raw-body capture for webhook verification, and sliding-window rate limiting (`429`).
* **Data Models (`src/models/`):**
  * `Order` — Order lifecycle, pricing, surge multiplier, batching (`batchId`), and assigned rider.
  * `Offer` — Dispatch offers sent to riders with `expiresAt` TTL.
  * `User` — Customers and riders (availability, location, `activeOrders`).
  * `PaymentEvent` — Webhook event log used for `event_id` deduplication.
  * `IdempotencyKey` — Prevents duplicate order creation on client retries.
* **Background Worker (`src/workers/dispatch.js`):** Finds nearby available riders within `DISPATCH_RADIUS_KM`, checks batching detour limits (`BATCH_MAX_DETOUR_KM`), and creates offers.
## 2. Core Engineering Flows
### Atomic Rider Dispatch & Race-Condition Safety
* **Partial Unique Index on `Offer`:** Ensures only one `PENDING` offer exists per order at a time.
* **Conditional `findOneAndUpdate`:** On accept, the backend atomically checks `status: "READY"`, `assignedRiderId: null`, and `expiresAt > now`.
* **Late Accepts:** Expired offers (past `OFFER_TTL_SEC`, default `30s`) return `409 Conflict`.
* **Capacity Release:** When an order transitions to `DELIVERED` or `CANCELLED`, the rider's `activeOrders` counter is atomically decremented (floored at `0`).
### Webhook Security & Idempotency
* **HMAC-SHA256 Verification:** `POST /api/payments/webhook` verifies the `X-Signature` header against the raw request body using `PAYMENT_WEBHOOK_SECRET` and checks timestamp skew. Invalid signatures return `401 Unauthorized`.
* **Event Deduplication:** Processed `event_id` values are recorded in `PaymentEvent` so replayed webhooks do not double-process payments.
* **Idempotency Keys:** Client-supplied keys stored in `IdempotencyKey` ensure retried `POST /api/orders` calls return the original result.
### Real-Time Tracking, Batching, Surge & Rate Limiting
* **SSE Live Tracking:** `GET /api/orders/:id/track` streams live order status updates over Server-Sent Events.
* **Order Batching:** Groups eligible nearby orders under a shared `batchId` while respecting `BATCH_MAX_DETOUR_KM` (`1.5 km`).
* **Dynamic Surge Pricing:** `GET /api/orders/surge/status` computes demand-to-supply ratio inside `SURGE_RADIUS_KM` (`5 km`) against `SURGE_HIGH_RATIO` (`2.0`).
* **Rate Limiting:** Sliding-window limiter configured via `RATE_LIMIT_WINDOW_MS` (`60000 ms`) and `RATE_LIMIT_MAX` (`120`).
## 3. Configuration & Deployment
* **Environment Variables:** Managed via `.env` locally (see `.env.example`) and platform environment settings in production (Render + MongoDB Atlas). Secrets (`MONGO_URI`, `JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET`) are never committed.
* **Key Tunables:** `DISPATCH_RADIUS_KM`, `OFFER_TTL_SEC`, `RIDER_OFFLINE_SEC`, `BATCH_MAX_DETOUR_KM`, `SURGE_HIGH_RATIO`, `SURGE_RADIUS_KM`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`.
## System Diagram
Client / Webhook / Rider
  │
  ├─► Express + Middleware (JWT, Rate Limit, Raw Body HMAC)
  ├─► Routes (/api/orders, /payments/webhook, /riders, /support/ask, /docs)
  ├─► Dispatch Worker (Radius + Batch Detour Check -> Offer TTL)
  ├─► SSE Stream (/api/orders/:id/track)
  └─► MongoDB Atlas (Order, Offer, User, PaymentEvent, IdempotencyKey)
## Key Trade-Offs
* **MongoDB atomic updates vs. Redis distributed locks:** Single-service correctness ke liye partial unique index + conditional indOneAndUpdate simple aur consistent hai; multi-instance horizontal scaling ke liye Redis lock/rate-limit next step hoga.
* **SSE vs. WebSockets:** Live order tracking ke liye SSE lightweight aur HTTP-friendly hai, jabki bi-directional rider telemetry ke liye WebSockets/MQTT better hote hain.
* **Render Free Tier vs. Always-On:** Cost zero rehta hai, par cold starts aate hain—walkthrough se pehle /docs warm kar lena chahiye.
