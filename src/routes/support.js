const express = require("express");
const { z } = require("zod");
const Order = require("../models/Order");
const { HttpError } = require("../middleware/error");

const router = express.Router();

function classifyDelay(order) {
  if (order.delayReason) return order.delayReason;
  if (order.status === "READY" && !order.assignedRiderId) return "RIDER_UNAVAILABLE";
  if (order.status === "PLACED" && !order.paymentConfirmed) return "AWAITING_PAYMENT";
  if (order.status === "READY" && order.readyAt) {
    const waitMin = (Date.now() - new Date(order.readyAt).getTime()) / 60000;
    if (waitMin > 5) return "DISPATCH_DELAY";
  }
  return "ON_TRACK";
}

router.post("/ask", async (req, res, next) => {
  try {
    const { order_id, question } = z
      .object({ order_id: z.string().min(1), question: z.string().min(1) })
      .parse(req.body);

    const order = await Order.findById(order_id);
    if (!order) throw new HttpError(404, "NOT_FOUND", "Order not found");

    const delayClass = classifyDelay(order);
    const riderText = order.assignedRiderId
      ? `assigned to rider ${order.assignedRiderId}`
      : "not yet assigned to a rider";
    const batchText = order.batchId ? ` Part of batch ${order.batchId}.` : "";

    return res.json({
      order_id: String(order._id),
      status: order.status,
      delay_classification: delayClass,
      answer: `Order ${order._id} is currently ${order.status} and is ${riderText}.${batchText} Delay classification: ${delayClass}.`,
      question,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
