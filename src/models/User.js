const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ["customer", "restaurant", "rider", "admin"],
      required: true,
    },
    name: { type: String, required: true },
    capacity: { type: Number, default: 2, min: 1 },
    activeOrders: { type: Number, default: 0, min: 0 },
    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number],
        default: [0, 0],
      },
    },
    lastSeenAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.index({ role: 1, location: "2dsphere" });
userSchema.index({ role: 1, lastSeenAt: 1 });

module.exports = mongoose.model("User", userSchema);
