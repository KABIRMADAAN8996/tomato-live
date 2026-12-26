const Order = require("../models/Order");
const Offer = require("../models/Offer");
const User = require("../models/User");
const { orderEvents } = require("../utils/events");

const pendingQueue = [];
let running = false;

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function computeSurgeState() {
  const offlineSec = Number(process.env.RIDER_OFFLINE_SEC || 60);
  const cutoff = new Date(Date.now() - offlineSec * 1000);
  const highRatio = Number(process.env.SURGE_HIGH_RATIO || 2.0);

  const [pendingOrders, availableRiders] = await Promise.all([
    Order.countDocuments({ status: "READY", assignedRiderId: null }),
    User.countDocuments({
      role: "rider",
      lastSeenAt: { $gte: cutoff },
      $expr: { $lt: ["$activeOrders", "$capacity"] },
    }),
  ]);

  const ratio = availableRiders === 0 ? pendingOrders : pendingOrders / availableRiders;
  let multiplier = 1.0;
  if (ratio >= highRatio * 1.5) multiplier = 2.0;
  else if (ratio >= highRatio) multiplier = 1.5;
  else if (ratio >= 1.25) multiplier = 1.25;

  return {
    pendingOrders,
    availableRiders,
    demandSupplyRatio: Number(ratio.toFixed(2)),
    surgeMultiplier: multiplier,
    isSurgeActive: multiplier > 1.0,
  };
}

function enqueueDispatch(orderId) {
  pendingQueue.push(String(orderId));
  setImmediate(drainQueue);
}

async function drainQueue() {
  if (running) return;
  running = true;
  try {
    while (pendingQueue.length > 0) {
      const orderId = pendingQueue.shift();
      await processOrder(orderId);
    }
  } finally {
    running = false;
  }
}

async function findBatchCandidate(order, triedIds, cutoff) {
  const maxDetourKm = Number(process.env.BATCH_MAX_DETOUR_KM || 1.5);
  const activeOrders = await Order.find({
    _id: { $ne: order._id },
    assignedRiderId: { $ne: null, $nin: triedIds },
    status: { $in: ["READY", "PICKED_UP"] },
  }).populate("assignedRiderId", "activeOrders capacity lastSeenAt location");

  for (const active of activeOrders) {
    const rider = active.assignedRiderId;
    if (!rider) continue;
    if (!rider.lastSeenAt || rider.lastSeenAt < cutoff) continue;
    if (rider.activeOrders >= rider.capacity) continue;

    const dropoffDist = haversineKm(
      active.dropoff.lat,
      active.dropoff.lng,
      order.dropoff.lat,
      order.dropoff.lng
    );
    if (dropoffDist <= maxDetourKm) {
      const [rLng, rLat] = rider.location.coordinates;
      const riderDist = haversineKm(rLat, rLng, order.dropoff.lat, order.dropoff.lng);
      return { rider, batchedWithOrderId: active._id, distanceKm: riderDist };
    }
  }
  return null;
}

async function processOrder(orderId) {
  const now = new Date();
  const order = await Order.findById(orderId);
  if (!order || order.status !== "READY" || order.assignedRiderId) return;

  await Offer.updateMany(
    { orderId: order._id, status: "PENDING", expiresAt: { $lte: now } },
    { $set: { status: "EXPIRED", respondedAt: now } }
  );

  const activeOffer = await Offer.findOne({ orderId: order._id, status: "PENDING" });
  if (activeOffer) return;

  const tried = await Offer.distinct("riderId", { orderId: order._id });
  const offlineSec = Number(process.env.RIDER_OFFLINE_SEC || 60);
  const cutoff = new Date(Date.now() - offlineSec * 1000);
  const baseRadiusKm = Number(process.env.DISPATCH_RADIUS_KM || 5);
  const ttlSec = Number(process.env.OFFER_TTL_SEC || 30);

  const surge = await computeSurgeState();
  const effectiveRadiusKm = surge.isSurgeActive ? baseRadiusKm * 1.5 : baseRadiusKm;

  if (order.surgeMultiplier !== surge.surgeMultiplier) {
    await Order.updateOne({ _id: order._id }, { $set: { surgeMultiplier: surge.surgeMultiplier } });
  }

  const batchMatch = await findBatchCandidate(order, tried, cutoff);
  if (batchMatch) {
    try {
      const offer = await Offer.create({
        orderId: order._id,
        riderId: batchMatch.rider._id,
        distanceKm: Number(batchMatch.distanceKm.toFixed(2)),
        isBatched: true,
        batchedWithOrderId: batchMatch.batchedWithOrderId,
        surgeMultiplier: surge.surgeMultiplier,
        expiresAt: new Date(Date.now() + ttlSec * 1000),
      });
      orderEvents.emit(`order:${order._id}`, {
        type: "OFFER_CREATED",
        orderId: String(order._id),
        offerId: String(offer._id),
        riderId: String(batchMatch.rider._id),
        isBatched: true,
        surgeMultiplier: surge.surgeMultiplier,
      });
      return;
    } catch (err) {
      if (err && err.code === 11000) return;
      throw err;
    }
  }

  const candidates = await User.find({
    role: "rider",
    _id: { $nin: tried },
    lastSeenAt: { $gte: cutoff },
    $expr: { $lt: ["$activeOrders", "$capacity"] },
    location: {
      $near: {
        $geometry: {
          type: "Point",
          coordinates: [order.dropoff.lng, order.dropoff.lat],
        },
        $maxDistance: effectiveRadiusKm * 1000,
      },
    },
  }).limit(10);

  for (const rider of candidates) {
    const [rLng, rLat] = rider.location.coordinates;
    const distanceKm = haversineKm(rLat, rLng, order.dropoff.lat, order.dropoff.lng);
    try {
      const offer = await Offer.create({
        orderId: order._id,
        riderId: rider._id,
        distanceKm: Number(distanceKm.toFixed(2)),
        isBatched: false,
        surgeMultiplier: surge.surgeMultiplier,
        expiresAt: new Date(Date.now() + ttlSec * 1000),
      });
      orderEvents.emit(`order:${order._id}`, {
        type: "OFFER_CREATED",
        orderId: String(order._id),
        offerId: String(offer._id),
        riderId: String(rider._id),
        isBatched: false,
        surgeMultiplier: surge.surgeMultiplier,
      });
      return;
    } catch (err) {
      if (err && err.code === 11000) return;
      throw err;
    }
  }
}

async function sweepExpiredOffers() {
  const now = new Date();
  const expired = await Offer.find({
    status: "PENDING",
    expiresAt: { $lte: now },
  }).select("orderId");

  if (expired.length > 0) {
    await Offer.updateMany(
      { _id: { $in: expired.map((o) => o._id) }, status: "PENDING" },
      { $set: { status: "EXPIRED", respondedAt: now } }
    );
    for (const o of expired) enqueueDispatch(o.orderId);
  }
}

function startDispatchLoop() {
  const timer = setInterval(() => {
    sweepExpiredOffers().catch((err) => console.error("sweep error:", err));
  }, 5000);
  timer.unref();
  return timer;
}

module.exports = { enqueueDispatch, startDispatchLoop, computeSurgeState };
