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

export function setSession(res, token) {
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: lifetime * 1000 });
}

export function clearSession(res) {
  res.clearCookie(cookieName, cookieOptions);
}

export const sessions = {
  async create(db, accountId, hash, id, identity) {
    await db.query("DELETE FROM auth_sessions WHERE expires_at <= NOW()");
    // Serialize with credential changes, including a reset during bcrypt verification.
    const result = identity
      ? await db.query(
          `INSERT INTO auth_sessions(id,account_id,expires_at,identity_id)
       SELECT $1,account_id,now()+make_interval(secs=>$3),id FROM account_identities
       WHERE account_id=$2 AND provider=$4 AND subject=$5`,
          [id, accountId, lifetime, identity.provider, identity.subject],
        )
      : await db.query(
          `INSERT INTO auth_sessions(id,account_id,expires_at)
       SELECT $1,id,now()+make_interval(secs=>$4) FROM accounts
       WHERE id=$2 AND password_hash=$3 FOR UPDATE`,
          [id, accountId, hash, lifetime],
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

export async function issueSession(locals, accountId, hash, identity = null) {
  const id = randomUUID();
  if (!(await locals.sessions.create(locals.pool, accountId, hash, id, identity))) return null;
  return jwt.sign({ sub: String(accountId), jti: id }, locals.jwtSecret, {
    expiresIn: lifetime,
    algorithm: "HS256",
  });
}

export async function respondWithSession(req, res, user, hash, status, identity = null) {
  const token = await issueSession(req.app.locals, user.id, hash, identity);
  if (!token) return res.status(401).json({ message: "Sign in again." });
  if (req.get("X-Axiom-Client") === "web") {
    setSession(res, token);
    return res.status(status).json({ user });
  }
  return res.status(status).json({ token, user });
}
