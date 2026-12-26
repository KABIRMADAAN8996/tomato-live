const express = require("express");
const { z } = require("zod");
const User = require("../models/User");
const { signToken } = require("../middleware/auth");
const { HttpError } = require("../middleware/error");

const router = express.Router();

const actorsSchema = z.object({
  riders: z.number().int().min(0),
  restaurants: z.number().int().min(0),
  customers: z.number().int().min(0),
  near: z.object({ lat: z.number(), lng: z.number() }),
  rider_capacity: z.number().int().min(1).default(2),
});

router.post("/actors", async (req, res, next) => {
  try {
    if (process.env.ENABLE_EVAL_HOOKS !== "true") {
      throw new HttpError(404, "NOT_FOUND", "Eval hooks disabled");
    }
    const body = actorsSchema.parse(req.body);
    const now = new Date();

    const makeGroup = async (count, role) => {
      const out = [];
      for (let i = 0; i < count; i++) {
        const user = await User.create({
          role,
          name: `${role}-${i + 1}`,
          capacity: role === "rider" ? body.rider_capacity : 2,
          activeOrders: 0,
          location: { type: "Point", coordinates: [body.near.lng, body.near.lat] },
          lastSeenAt: role === "rider" ? now : null,
        });
        const entry = { id: String(user._id), token: signToken(user) };
        if (role === "rider") entry.capacity = user.capacity;
        out.push(entry);
      }
      return out;
    };

    const [riders, restaurants, customers] = await Promise.all([
      makeGroup(body.riders, "rider"),
      makeGroup(body.restaurants, "restaurant"),
      makeGroup(body.customers, "customer"),
    ]);

    return res.json({ riders, restaurants, customers });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
