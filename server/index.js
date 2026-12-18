require("dotenv").config();

const app = require("./src/app");
const initializeRuntime = require("./src/config/initializeRuntime");

async function startServer() {
  await initializeRuntime();

  const port = Number(process.env.PORT) || 5000;
  const server = app.listen(port, () => {
    console.log(`Festival API listening on port ${port}`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received; closing server`);
    server.close(async (error) => {
      if (error) {
        console.error("Failed to close HTTP server:", error);
        process.exitCode = 1;
      }
      const mongoose = require("mongoose");
      await mongoose.disconnect();
    });
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

if (process.env.VERCEL) {
  module.exports = app;
} else {
  startServer().catch((error) => {
    console.error("Server startup failed:", error.message);
    process.exitCode = 1;
  });
}
