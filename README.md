# Tomato Live

Order dispatch and live tracking backend built with Node.js, Express, and MongoDB.

## Setup

```bash
cp .env.example .env
npm install
npm run dev
```

Make sure MongoDB is running locally on `127.0.0.1:27017` (or update `MONGO_URI`).

## Bonus Features Included

1. **Order Batching (2 orders on one route to one rider):**
   When an order is `READY`, the dispatch worker first looks for an online rider who already has 1 active order within `BATCH_MAX_DETOUR_KM` (default `1.5 km`) and still has spare capacity (`activeOrders < capacity`). If found, it offers the second order to that rider and links both under a shared `batchId` on accept.
2. **Surge-Aware Assignment:**
   Before dispatching, the worker computes live local demand (`READY` unassigned orders vs. online free riders). It calculates a `surgeMultiplier` (1.0x to 2.0x) and widens the dispatch radius and prioritises closer riders when surge is active. Exposes `GET /api/orders/surge/status`.
3. **In-Memory Sliding-Window Rate Limiting:**
   Lightweight Express middleware (`src/middleware/rateLimit.js`) limits requests per IP/user per window (`RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX`), returning `429 Too Many Requests` with standard `X-RateLimit-*` and `Retry-After` headers. Payment webhooks are exempt so legitimate retries are never dropped.

## Environment Variables

- `PORT` (default `3000`)
- `MONGO_URI` (MongoDB connection string)
- `JWT_SECRET` (signing secret for JWT auth)
- `PAYMENT_WEBHOOK_SECRET` (default `whsec_aiopen_r2_test`)
- `ENABLE_EVAL_HOOKS` (`true` to enable `POST /api/eval/actors`)
- `DISPATCH_RADIUS_KM` (default `5`)
- `OFFER_TTL_SEC` (default `30`)
- `RIDER_OFFLINE_SEC` (default `60`)
- `BATCH_MAX_DETOUR_KM` (default `1.5`)
- `SURGE_HIGH_RATIO` (default `2.0`)
- `RATE_LIMIT_WINDOW_MS` (default `60000`)
- `RATE_LIMIT_MAX` (default `120`)

## API Endpoints

OpenAPI documentation is available at `GET /docs`.

- `POST /api/eval/actors` — seed test riders, restaurants, customers (env-gated)
- `POST /api/orders` — create order (requires `Idempotency-Key` header)
- `GET /api/orders/surge/status` — current surge multiplier and demand/supply ratio
- `GET /api/orders/:id` — fetch order (`id`, `status`, `total`, `batch_id`, `surge_multiplier`)
- `POST /api/orders/:id/status` — advance order state machine
- `GET /api/orders/:id/track` — live SSE tracking stream with ETA
- `POST /api/riders/:id/location` — ingest rider location ping
- `GET /api/riders/:id/offers` — list pending offers for a rider
- `POST /api/riders/:id/offers/:offerId/accept` — atomically accept offer (supports batching)
- `POST /api/payments/webhook` — HMAC-SHA256 verified payment webhook
- `POST /api/support/ask` — grounded order status and delay classification
## Extra Environment Variable
- \SURGE_RADIUS_KM\ (default \5\) — radius used for live demand/supply surge calculation.
## Test Logins / Seeded Actors
- No hardcoded passwords are required; set \ENABLE_EVAL_HOOKS=true\ and call \POST /api/eval/actors\ to seed test customers, restaurants, and riders for walkthroughs and API testing.
## Feature Status
- **Order Creation & Idempotency:** Complete (\POST /api/orders\ with \Idempotency-Key\)
- **Payment Webhooks:** Complete (HMAC-SHA256 raw-body verification + \event_id\ deduplication)
- **Atomic Rider Dispatch & TTL Expiry:** Complete (partial unique index + conditional \indOneAndUpdate\, \409\ on late accept)
- **Live Order Tracking (SSE):** Complete (\GET /api/orders/:id/track\)
- **Order Batching:** Complete (\BATCH_MAX_DETOUR_KM\, shared \atchId\)
- **Dynamic Surge Pricing:** Complete (\GET /api/orders/surge/status\)
- **Sliding-Window Rate Limiting:** Complete (\429\, webhooks exempt)
- **Grounded Support Queries:** Complete (\POST /api/support/ask\)
## AI Usage Log
- Used AI assistance (Gemini) for drafting \ARCHITECTURE.md\, reviewing MongoDB Atlas / Render deployment configuration, and structuring the submission README checklist. All core backend logic, endpoints, and verification were reviewed and tested locally and on Render.
