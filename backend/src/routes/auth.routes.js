import { providers, start, callback, disconnect } from "../controllers/identity.controller.js";
import { Router } from "express";
import { loginHandler, signupHandler, logoutHandler } from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { challenge, googleSignIn, changeGoogleLink } from "../controllers/google.controller.js";
import { networkLimit, accountLimit, credentialLimit } from "../middleware/security.js";

const router = Router();

router.get("/auth/providers", providers);
router.post("/auth/providers/:provider/start", networkLimit, start);
router.post("/auth/providers/:provider/link", requireAuth, credentialLimit, start);
router.delete("/auth/providers/:provider/link", requireAuth, credentialLimit, disconnect);
router.get("/auth/providers/:provider/callback", networkLimit, callback);

router.post("/auth/google/challenge", networkLimit, challenge);
router.post("/auth/google", networkLimit, googleSignIn);
router.post("/auth/google/link", requireAuth, credentialLimit, changeGoogleLink);
router.delete("/auth/google/link", requireAuth, credentialLimit, changeGoogleLink);

router.post("/auth/signup", networkLimit, accountLimit, signupHandler);
router.post("/auth/login", networkLimit, accountLimit, loginHandler);
router.post("/auth/logout", requireAuth, logoutHandler);

export default router;
