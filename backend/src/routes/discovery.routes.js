import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { discover, partner, teamProfile } from "../controllers/discovery.controller.js";
import { history } from "../controllers/history.controller.js";
import { activity, negotiate } from "../controllers/offers.controller.js";

const router = Router();
const handle = (fn) => (req, res) =>
  fn(req, res).catch((error) => {
    console.error("Discovery request failed", error);
    res.status(500).json({ message: "Unable to load scrim data. Please try again." });
  });
router.get("/teams/:id/competition", requireAuth, handle(teamProfile));
router.put("/teams/:id/competition", requireAuth, handle(teamProfile));
router.get("/teams/:id/discovery", requireAuth, handle(discover));
router.get("/teams/:id/activity/history", requireAuth, handle(history));
router.get("/teams/:id/activity", requireAuth, handle(activity));
router.put("/teams/:id/partners/:other", requireAuth, handle(partner));
router.delete("/teams/:id/partners/:other", requireAuth, handle(partner));
router.post("/offers", requireAuth, handle(negotiate));
router.patch("/offers/:offerId", requireAuth, handle(negotiate));
export default router;
