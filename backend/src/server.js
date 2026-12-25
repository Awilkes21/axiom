import { startDiscordWorker } from "./services/discord-worker.js";
import app from "./app.js";
import pool from "./db.js";
import { logger } from "./services/logger.service.js";

const PORT = process.env.PORT || 4000;

// The delivery worker keeps the pool active even while HTTP traffic is idle.
// pg removes disconnected idle clients and replaces them on demand.
pool.on("error", () => logger.warn("Idle Postgres connection closed"));

app.listen(PORT, async () => {
  logger.info("Backend server started", { port: Number(PORT) });

  try {
    if (!app.locals.portfolioDemo) startDiscordWorker(pool);
    const res = await pool.query("SELECT NOW()");
    logger.info("Connected to Postgres", { databaseTime: res.rows[0].now });
  } catch (err) {
    logger.error("DB connection failed", err);
  }
});
