import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { discover, partner, teamProfile } from "../controllers/discovery.controller.js";
import { feedback, moderate } from "../controllers/feedback.controller.js";
import { history } from "../controllers/history.controller.js";
import { insights, practiceLog } from "../controllers/insights.controller.js";
import { activity, negotiate } from "../controllers/offers.controller.js";

const router = Router();
const handle = (fn) => (req, res) =>
  fn(req, res).catch((error) => {
    console.error("Discovery request failed", error.code);
    res.status(500).json({ message: "Unable to load scrim data. Please try again." });
  });
router.get("/teams/:id/competition", requireAuth, handle(teamProfile));
router.put("/teams/:id/competition", requireAuth, handle(teamProfile));
router.get("/teams/:id/discovery", requireAuth, handle(discover));
router.get("/teams/:id/activity/history", requireAuth, handle(history));
router.get("/teams/:id/insights", requireAuth, handle(insights));
router.put("/teams/:id/scrims/:scrim/log", requireAuth, handle(practiceLog));
router.delete("/teams/:id/scrims/:scrim/log", requireAuth, handle(practiceLog));
const target = "/teams/:id/scrims/:scrim/opponents/:opponent";
router.put(target + "/review", requireAuth, handle(feedback));
router.delete(target + "/review", requireAuth, handle(feedback));
router.post(target + "/report", requireAuth, handle(feedback));
router.get("/moderation/reports", requireAuth, handle(moderate));
router.patch("/moderation/reports/:id", requireAuth, handle(moderate));
router.get("/teams/:id/activity", requireAuth, handle(activity));
router.put("/teams/:id/partners/:other", requireAuth, handle(partner));
router.delete("/teams/:id/partners/:other", requireAuth, handle(partner));
router.post("/offers", requireAuth, handle(negotiate));
router.patch("/offers/:offerId", requireAuth, handle(negotiate));
export default router;
