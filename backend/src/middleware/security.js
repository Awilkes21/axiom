import { rateLimit } from "express-rate-limit";
import { readSession } from "../services/sessions.js";

const options = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many attempts. Please try again later." },
};
export const networkLimit = rateLimit({ ...options, limit: 90 });
export const accountLimit = rateLimit({
  ...options,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) =>
    typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase().slice(0, 255)
      : "invalid",
});
export const credentialLimit = rateLimit({
  ...options,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.auth.accountId),
});

export function browserSecurity(origin) {
  return (req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    const web = req.get("X-Axiom-Client") === "web";
    const source = req.get("Origin");
    if (
      (source && source !== origin) ||
      (unsafe && (web || readSession(req)) && (!web || source !== origin))
    ) {
      return res.status(403).json({ message: "Request origin not permitted." });
    }
    next();
  };
}
