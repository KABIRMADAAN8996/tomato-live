const express = require("express");
const { z } = require("zod");
const Order = require("../models/Order");
const User = require("../models/User");
const IdempotencyKey = require("../models/IdempotencyKey");
const { requireAuth, requireRole } = require("../middleware/auth");
const { HttpError } = require("../middleware/error");
const { enqueueDispatch, computeSurgeState } = require("../workers/dispatch");
const { orderEvents } = require("../utils/events");

const router = express.Router();

const ALLOWED_NEXT = {
  PLACED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["READY", "CANCELLED"],
  READY: ["PICKED_UP", "CANCELLED"],
  PICKED_UP: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

const createOrderSchema = z.object({
  restaurant_id: z.string().min(1),
  total: z.number().nonnegative(),
  dropoff_lat: z.number(),
  dropoff_lng: z.number(),
  items: z.array(z.any()).default([]),
});

function formatOrder(o) {
  return {
    id: String(o._id),
    status: o.status,
    total: o.total,
    assigned_rider_id: o.assignedRiderId ? String(o.assignedRiderId) : null,
    batch_id: o.batchId || null,
    surge_multiplier: o.surgeMultiplier || 1.0,
    payment_confirmed: o.paymentConfirmed,
  };
}

router.get("/surge/status", async (_req, res, next) => {
  try {
    const surge = await computeSurgeState();
    return res.json(surge);
  } catch (err) {
    return next(err);
  }
});

router.post("/", requireAuth, requireRole("customer", "admin"), async (req, res, next) => {
  try {
    const key = req.headers["idempotency-key"];
    if (typeof key !== "string" || !key.trim()) {
      throw new HttpError(400, "MISSING_IDEMPOTENCY_KEY", "Idempotency-Key header required");
    }

    const existing = await IdempotencyKey.findOne({ key, userId: req.user.sub });
    if (existing) {
      return res.status(existing.statusCode).json(existing.responseBody);
    }

    const body = createOrderSchema.parse(req.body);
    const order = await Order.create({
      customerId: req.user.sub,
      restaurantId: body.restaurant_id,
      total: body.total,
      items: body.items,
      dropoff: { lat: body.dropoff_lat, lng: body.dropoff_lng },
    });

    const payload = formatOrder(order);
    await IdempotencyKey.updateOne(
      { key },
      { $setOnInsert: { key, userId: req.user.sub, statusCode: 201, responseBody: payload } },
      { upsert: true }
    );
    return res.status(201).json(payload);
  } catch (err) {
    return next(err);
  }
});

router.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");
    return res.json(formatOrder(order));
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/:id/status",
  requireAuth,
  requireRole("restaurant", "rider", "admin", "customer"),
  async (req, res, next) => {
    try {
      const { status: nextStatus, delay_reason } = z
        .object({
          status: z.enum(["PLACED", "ACCEPTED", "READY", "PICKED_UP", "DELIVERED", "CANCELLED"]),
          delay_reason: z.string().optional(),
        })
        .parse(req.body);

      const order = await Order.findById(req.params.id);
      if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");

      if (!ALLOWED_NEXT[order.status].includes(nextStatus)) {
        throw new HttpError(409, "INVALID_TRANSITION", `${order.status} -> ${nextStatus} not allowed`);
      }
      if (nextStatus === "ACCEPTED" && !order.paymentConfirmed) {
        throw new HttpError(409, "PAYMENT_REQUIRED", "Order cannot be accepted before payment");
      }

      const update = { status: nextStatus };
      if (delay_reason) update.delayReason = delay_reason;
      if (nextStatus === "READY") update.readyAt = new Date();
      if (nextStatus === "PICKED_UP") update.pickedUpAt = new Date();
      if (nextStatus === "DELIVERED") update.deliveredAt = new Date();
      if (nextStatus === "CANCELLED") update.cancelledAt = new Date();

      const updated = await Order.findOneAndUpdate(
        { _id: order._id, status: order.status },
        { $set: update },
        { new: true }
      );
      if (!updated) {
        throw new HttpError(409, "CONFLICT", "Order status changed concurrently");
      }

      if ((nextStatus === "DELIVERED" || nextStatus === "CANCELLED") && updated.assignedRiderId) {
        await User.updateOne(
          { _id: updated.assignedRiderId, activeOrders: { $gt: 0 } },
          { $inc: { activeOrders: -1 } }
        );
      }

      orderEvents.emit(`order:${updated._id}`, {
        type: "STATUS",
        orderId: String(updated._id),
        status: updated.status,
      });

      if (nextStatus === "READY") enqueueDispatch(updated._id);

      return res.json(formatOrder(updated));
    } catch (err) {
      return next(err);
    }
  }
);

router.get("/:id/track", requireAuth, async (req, res, next) => {
  try {
    const orderId = req.params.id;
    const initial = await Order.findById(orderId);
    if (!initial) throw new HttpError(404, "NOT_FOUND", "Order not found");

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const sendSnapshot = async () => {
      const o = await Order.findById(orderId).populate("assignedRiderId", "location lastSeenAt");
      if (!o) return;
      let riderLoc = null;
      let etaMinutes = null;
      if (o.assignedRiderId && o.assignedRiderId.location) {
        const [lng, lat] = o.assignedRiderId.location.coordinates;
        riderLoc = { lat, lng };
        const distKm = Math.hypot(o.dropoff.lat - lat, o.dropoff.lng - lng) * 111;
        etaMinutes = Math.max(1, Math.round(distKm / 0.35));
      }
      res.write(
        `data: ${JSON.stringify({
          order_id: String(o._id),
          status: o.status,
          batch_id: o.batchId || null,
          surge_multiplier: o.surgeMultiplier || 1.0,
          rider_location: riderLoc,
          eta_minutes: etaMinutes,
        })}

`
      );
    };

    const onEvent = (evt) => res.write(`data: ${JSON.stringify(evt)}

`);
    orderEvents.on(`order:${orderId}`, onEvent);
    await sendSnapshot();

    const timer = setInterval(() => {
      sendSnapshot().catch(() => {});
    }, 5000);

    req.on("close", () => {
      clearInterval(timer);
      orderEvents.off(`order:${orderId}`, onEvent);
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
