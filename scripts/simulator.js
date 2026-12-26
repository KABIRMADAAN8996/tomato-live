const crypto = require("crypto");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const SECRET = process.env.PAYMENT_WEBHOOK_SECRET || "whsec_aiopen_r2_test";

async function post(path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

function sign(raw) {
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

async function main() {
  const actors = await post("/api/eval/actors", {
    riders: 10,
    restaurants: 2,
    customers: 5,
    near: { lat: 28.6139, lng: 77.209 },
    rider_capacity: 2,
  });
  console.log("Seeded:", {
    riders: actors.data.riders?.length,
    restaurants: actors.data.restaurants?.length,
    customers: actors.data.customers?.length,
  });

  const cust = actors.data.customers[0];
  const rest = actors.data.restaurants[0];
  const order = await post(
    "/api/orders",
    { restaurant_id: rest.id, total: 299, dropoff_lat: 28.615, dropoff_lng: 77.21 },
    { Authorization: `Bearer ${cust.token}`, "Idempotency-Key": `sim-${Date.now()}` }
  );
  console.log("Order:", order.status, order.data);

  const rawHook = JSON.stringify({
    id: `evt_${Date.now()}`,
    type: "payment.succeeded",
    data: { order_id: order.data.id, amount: 299 },
  });
  const hookRes = await fetch(`${BASE}/api/payments/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Signature": sign(rawHook) },
    body: rawHook,
  });
  console.log("Webhook:", hookRes.status, await hookRes.json());

  await post(
    `/api/orders/${order.data.id}/status`,
    { status: "ACCEPTED" },
    { Authorization: `Bearer ${rest.token}` }
  );
  await post(
    `/api/orders/${order.data.id}/status`,
    { status: "READY" },
    { Authorization: `Bearer ${rest.token}` }
  );

  const surge = await fetch(`${BASE}/api/orders/surge/status`).then((r) => r.json());
  console.log("Surge status:", surge);
}

main().catch(console.error);
