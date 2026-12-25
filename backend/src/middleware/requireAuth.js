import jwt from "jsonwebtoken";
import { readSession } from "../services/sessions.js";
import { portfolioViewer } from "./portfolio-demo.js";

export async function requireAuth(req, res, next) {
  if (req.app.locals.portfolioDemo) return portfolioViewer(req, res, next);
  const authorization = req.get("Authorization");
  const token = authorization ? /^Bearer (\S+)$/.exec(authorization)?.[1] : readSession(req);
  if (!token) {
    return res.status(401).json({ message: "Authorization token is required." });
  }

  const { pool, jwtSecret, sessions } = req.app.locals;
  const reject = () => res.status(401).json({ message: "Invalid or expired token." });
  let decoded;
  try {
    decoded = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
  } catch {
    return reject();
  }
  const accountId = Number(decoded.sub);
  if (
    !Number.isSafeInteger(accountId) ||
    accountId <= 0 ||
    !Number.isInteger(decoded.exp) ||
    typeof decoded.jti !== "string" ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(decoded.jti)
  )
    return reject();
  try {
    if (!(await sessions.active(pool, accountId, decoded.jti))) return reject();
  } catch {
    return res.status(503).json({ message: "Could not verify your session. Try again shortly." });
  }
  req.auth = { accountId, sessionId: decoded.jti };
  return next();
}
