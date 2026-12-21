import { Router } from "express";
import { loginHandler, signupHandler, logoutHandler } from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { networkLimit, accountLimit } from "../middleware/security.js";

const router = Router();

router.post("/auth/signup", networkLimit, accountLimit, signupHandler);
router.post("/auth/login", networkLimit, accountLimit, loginHandler);
router.post("/auth/logout", requireAuth, logoutHandler);

export default router;
