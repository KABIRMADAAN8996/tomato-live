const mongoose = require("mongoose");

const offerSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    riderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED"],
      default: "PENDING",
    },
    distanceKm: { type: Number, default: 0 },
    isBatched: { type: Boolean, default: false },
    batchedWithOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      default: null,
    },
    surgeMultiplier: { type: Number, default: 1.0 },
    expiresAt: { type: Date, required: true },
    respondedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

offerSchema.index(
  { orderId: 1 },
  { unique: true, partialFilterExpression: { status: "PENDING" } }
);
offerSchema.index({ orderId: 1, riderId: 1 }, { unique: true });
offerSchema.index({ riderId: 1, status: 1, expiresAt: 1 });

module.exports = mongoose.model("Offer", offerSchema);
