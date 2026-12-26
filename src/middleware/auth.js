const jwt = require("jsonwebtoken");
const { HttpError } = require("./error");

function signToken(user) {
  const secret = process.env.JWT_SECRET || "tomato_dev_secret";
  return jwt.sign({ sub: String(user._id), role: user.role }, secret, {
    expiresIn: "24h",
  });
}

function requireAuth(req, _res, next) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) {
    return next(new HttpError(401, "UNAUTHORIZED", "Missing bearer token"));
  }
  const token = header.slice(7);
  try {
    const secret = process.env.JWT_SECRET || "tomato_dev_secret";
    req.user = jwt.verify(token, secret);
    return next();
  } catch {
    return next(new HttpError(401, "UNAUTHORIZED", "Invalid or expired token"));
  }
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new HttpError(403, "FORBIDDEN", "Insufficient role"));
    }
    return next();
  };
}

module.exports = { signToken, requireAuth, requireRole };
