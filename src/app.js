const express = require("express");
const swaggerUi = require("swagger-ui-express");
const openapiSpec = require("./docs/openapi");
const { errorHandler } = require("./middleware/error");
const { createRateLimiter } = require("./middleware/rateLimit");

const evalRoutes = require("./routes/eval");
const orderRoutes = require("./routes/orders");
const riderRoutes = require("./routes/riders");
const paymentRoutes = require("./routes/payments");
const supportRoutes = require("./routes/support");

const app = express();

app.use("/api/payments", paymentRoutes);
app.use(express.json());
app.use(createRateLimiter());

app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.use("/docs", swaggerUi.serve, swaggerUi.setup(openapiSpec));

app.use("/api/eval", evalRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/riders", riderRoutes);
app.use("/api/support", supportRoutes);

app.use(errorHandler);

module.exports = app;
