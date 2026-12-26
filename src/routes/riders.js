const express = require("express");
const crypto = require("crypto");
const { z } = require("zod");
const User = require("../models/User");
const Offer = require("../models/Offer");
const Order = require("../models/Order");
const { requireAuth, requireRole } = require("../middleware/auth");
const { HttpError } = require("../middleware/error");
const { orderEvents } = require("../utils/events");

const router = express.Router();

router.post("/:id/location", requireAuth, requireRole("rider", "admin"), async (req, res, next) => {
  try {
    const { lat, lng } = z
      .object({ lat: z.number(), lng: z.number() })
      .parse(req.body);

    const rider = await User.findOneAndUpdate(
      { _id: req.params.id, role: "rider" },
      {
        $set: {
          location: { type: "Point", coordinates: [lng, lat] },
          lastSeenAt: new Date(),
        },
      },
      { new: true }
    );
    if (!rider) throw new HttpError(404, "NOT_FOUND", "Rider not found");
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.get("/:id/offers", requireAuth, async (req, res, next) => {
  try {
    const offers = await Offer.find({
      riderId: req.params.id,
      status: "PENDING",
      expiresAt: { $gt: new Date() },
    }).select("_id orderId isBatched surgeMultiplier");

    return res.json({
      offers: offers.map((o) => ({
        offer_id: String(o._id),
        order_id: String(o.orderId),
        is_batched: Boolean(o.isBatched),
        surge_multiplier: o.surgeMultiplier || 1.0,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/:id/offers/:offerId/accept",
  requireAuth,
  requireRole("rider", "admin"),
  async (req, res, next) => {
    const riderId = req.params.id;
    const offerId = req.params.offerId;
    try {
      const now = new Date();
      const offer = await Offer.findOneAndUpdate(
        {
          _id: offerId,
          riderId,
          status: "PENDING",
          expiresAt: { $gt: now },
        },
        { $set: { status: "ACCEPTED", respondedAt: now } },
        { new: true }
      );
      if (!offer) {
        throw new HttpError(409, "OFFER_UNAVAILABLE", "Offer expired or already handled");
      }

      const rider = await User.findOneAndUpdate(
        {
          _id: riderId,
          role: "rider",
          $expr: { $lt: ["$activeOrders", "$capacity"] },
        },
        { $inc: { activeOrders: 1 } },
        { new: true }
      );
      if (!rider) {
        await Offer.updateOne({ _id: offer._id }, { $set: { status: "DECLINED" } });
        throw new HttpError(409, "CAPACITY_EXCEEDED", "Rider is at max capacity");
      }

      let batchId = null;
      if (offer.isBatched && offer.batchedWithOrderId) {
        const companion = await Order.findById(offer.batchedWithOrderId).select("batchId");
        batchId = (companion && companion.batchId) || `batch_${crypto.randomBytes(4).toString("hex")}`;
        if (companion && !companion.batchId) {
          await Order.updateOne({ _id: companion._id }, { $set: { batchId } });
        }
      }

      const order = await Order.findOneAndUpdate(
        { _id: offer.orderId, status: "READY", assignedRiderId: null },
        { $set: { assignedRiderId: rider._id, ...(batchId ? { batchId } : {}) } },
        { new: true }
      );
      if (!order) {
        await User.updateOne({ _id: riderId, activeOrders: { $gt: 0 } }, { $inc: { activeOrders: -1 } });
        throw new HttpError(409, "ORDER_CLAIMED", "Order already assigned");
      }

      orderEvents.emit(`order:${order._id}`, {
        type: "RIDER_ASSIGNED",
        orderId: String(order._id),
        riderId: String(rider._id),
        batchId: batchId || null,
      });

      return res.json({
        order_id: String(order._id),
        rider_id: String(rider._id),
        batch_id: batchId,
        status: "ASSIGNED",
      });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
