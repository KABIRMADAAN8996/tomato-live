require("dotenv").config();
const app = require("./app");
const { connectDB } = require("./config/db");
const { startDispatchLoop } = require("./workers/dispatch");

const PORT = Number(process.env.PORT || 3000);

async function start() {
  await connectDB();
  startDispatchLoop();
  app.listen(PORT, () => {
    console.log(`Tomato Live listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error("Startup failed:", err);
  process.exit(1);
});
