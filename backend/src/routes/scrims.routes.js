import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import {
  cancelScrimHandler,
  confirmScrimHandler,
  createScrimHandler,
  listScrimsHandler,
  respondToScrimInviteHandler,
  updateScrimHandler,
} from "../controllers/scrims.controller.js";

import { managePractice, leaveLobby } from "../controllers/practice.controller.js";
const router = Router();
router.get("/practice/:kind/:id", requireAuth, managePractice);
router.patch("/practice/:kind/:id", requireAuth, managePractice);

router.post("/scrims/:scrimId/leave", requireAuth, leaveLobby);
router.post("/scrims", requireAuth, createScrimHandler);
router.get("/scrims", requireAuth, listScrimsHandler);
router.patch("/scrims/:scrimId", requireAuth, updateScrimHandler);
router.post("/scrims/:scrimId/respond", requireAuth, respondToScrimInviteHandler);
router.post("/scrims/:scrimId/confirm", requireAuth, confirmScrimHandler);
router.post("/scrims/:scrimId/cancel", requireAuth, cancelScrimHandler);

export default router;
