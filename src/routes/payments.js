const express = require("express");
const { z } = require("zod");
const Order = require("../models/Order");
const PaymentEvent = require("../models/PaymentEvent");
const { verifySignature } = require("../utils/webhook");
const { HttpError } = require("../middleware/error");

const router = express.Router();

const webhookSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  data: z.object({
    order_id: z.string().min(1),
    amount: z.number().nonnegative(),
  }),
});

router.post("/webhook", express.raw({ type: "application/json" }), async (req, res, next) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    const sig = req.headers["x-signature"];
    if (!verifySignature(sig, rawBody)) {
      throw new HttpError(401, "INVALID_SIGNATURE", "Invalid webhook signature");
    }

    const event = webhookSchema.parse(JSON.parse(rawBody));
    const existing = await PaymentEvent.findOne({ eventId: event.id });
    if (existing) {
      return res.json({ deduplicated: true });
    }

    await PaymentEvent.create({
      eventId: event.id,
      orderId: event.data.order_id,
      type: event.type,
      amount: event.data.amount,
    });

    if (event.type === "payment.succeeded") {
      await Order.updateOne(
        { _id: event.data.order_id },
        { $set: { paymentConfirmed: true } }
      );
    }

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
