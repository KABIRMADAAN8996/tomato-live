module.exports = {
  openapi: "3.0.3",
  info: {
    title: "Tomato Live API",
    version: "1.1.0",
    description: "Order dispatch, live tracking, batching, surge pricing, and rate limiting backend",
  },
  paths: {
    "/api/eval/actors": { post: { summary: "Seed test actors (env-gated)" } },
    "/api/orders": { post: { summary: "Create order with Idempotency-Key" } },
    "/api/orders/surge/status": { get: { summary: "Get live surge multiplier and demand/supply ratio" } },
    "/api/orders/{id}": { get: { summary: "Get order details" } },
    "/api/orders/{id}/status": { post: { summary: "Update order status" } },
    "/api/orders/{id}/track": { get: { summary: "SSE live order tracking" } },
    "/api/riders/{id}/location": { post: { summary: "Ingest rider location ping" } },
    "/api/riders/{id}/offers": { get: { summary: "List pending rider offers" } },
    "/api/riders/{id}/offers/{offerId}/accept": { post: { summary: "Atomically accept dispatch offer (supports batching)" } },
    "/api/payments/webhook": { post: { summary: "HMAC-SHA256 payment webhook" } },
    "/api/support/ask": { post: { summary: "Grounded AI support query" } },
  },
};
