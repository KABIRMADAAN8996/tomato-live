class HttpError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.statusCode).json({
      error: { code: err.code, message: err.message },
    });
  }
  if (err && err.name === "ZodError") {
    return res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: err.errors.map((e) => e.message).join(", ") },
    });
  }
  if (err && err.code === 11000) {
    return res.status(409).json({
      error: { code: "CONFLICT", message: "Duplicate key or concurrent update" },
    });
  }
  if (err && err.name === "CastError") {
    return res.status(400).json({
      error: { code: "INVALID_ID", message: "Malformed identifier" },
    });
  }
  console.error(err);
  return res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Internal server error" },
  });
}

module.exports = { HttpError, errorHandler };
