import { Router } from "express";
import { healthHandler, rootHandler } from "../controllers/system.controller.js";

const router = Router();

router.get("/", rootHandler);
router.get("/health", healthHandler);

// Liveness stays independent of Postgres. Readiness gates release traffic.
router.get("/ready", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    await req.app.locals.pool.query("SELECT scheduled_at FROM scrims LIMIT 0");
    res.json({ status: "ready", release: process.env.RELEASE ?? "local" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});

export default router;
