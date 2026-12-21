import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";

const lifetime = 7 * 86400;
const secure =
  process.env.NODE_ENV === "production" ||
  process.env.FRONTEND_ORIGIN?.startsWith("https://") === true;
const cookieName = secure ? "__Host-axiom" : "axiom_session";
export const cookieOptions = { path: "/", secure, httpOnly: true, sameSite: "lax" };

export function readSession(req) {
  return readCookie(req, cookieName);
}

export function readCookie(req, name) {
  const prefix = name + "=";
  return req.headers.cookie
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(prefix))
    ?.slice(prefix.length);
}

export function clearSession(res) {
  res.clearCookie(cookieName, cookieOptions);
}

export const sessions = {
  async create(db, accountId, hash, id, googleSubject) {
    await db.query("DELETE FROM auth_sessions WHERE expires_at <= NOW()");
    // Serialize with credential changes, including a reset during bcrypt verification.
    const result = await db.query(
      `INSERT INTO auth_sessions(id, account_id, expires_at)
       SELECT $1, id, NOW() + make_interval(secs => $4)
       FROM accounts WHERE id = $2 AND (password_hash = $3 OR google_subject = $5) FOR UPDATE`,
      [id, accountId, hash, lifetime, googleSubject],
    );
    return result.rowCount === 1;
  },
  async active(db, accountId, id) {
    const result = await db.query(
      "SELECT 1 FROM auth_sessions WHERE id = $1 AND account_id = $2 AND expires_at > NOW()",
      [id, accountId],
    );
    return result.rowCount === 1;
  },
};

export async function issueSession(locals, accountId, hash, googleSubject = null) {
  const id = randomUUID();
  if (!(await locals.sessions.create(locals.pool, accountId, hash, id, googleSubject)))
    return null;
  return jwt.sign({ sub: String(accountId), jti: id }, locals.jwtSecret, {
    expiresIn: lifetime,
    algorithm: "HS256",
  });
}

export async function respondWithSession(req, res, user, hash, status, googleSubject = null) {
  const token = await issueSession(req.app.locals, user.id, hash, googleSubject);
  if (!token) return res.status(401).json({ message: "Sign in again." });
  if (req.get("X-Axiom-Client") === "web") {
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: lifetime * 1000 });
    return res.status(status).json({ user });
  }
  return res.status(status).json({ token, user });
}
