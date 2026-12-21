import bcrypt from "bcryptjs";
import {
  toUserDto,
  validEmail,
  validPassword,
  passwordMessage,
  validName,
} from "../services/auth.service.js";
import { clearSession, respondWithSession } from "../services/sessions.js";
import { randomUUID } from "node:crypto";

const dummyHash = bcrypt.hashSync(randomUUID(), 12);
const duplicate = { message: "Email is already registered." };

export async function signupHandler(req, res) {
  const { email, password, displayName } = req.body ?? {};
  if (!email || !password)
    return res.status(400).json({ message: "Email and password are required." });
  if (!validEmail(email)) return res.status(400).json({ message: "A valid email is required." });
  if (!validPassword(password)) return res.status(400).json({ message: passwordMessage });
  if (displayName != null && !validName(displayName))
    return res.status(400).json({ message: "Use up to 50 characters for your display name." });
  const address = email.trim().toLowerCase();
  try {
    const db = req.app.locals.pool;
    const existing = await db.query("SELECT id FROM accounts WHERE lower(btrim(email)) = $1", [
      address,
    ]);
    if (existing.rowCount) return res.status(409).json(duplicate);
    const hash = await bcrypt.hash(password, 12);
    const result = await db.query(
      `INSERT INTO accounts (email, password_hash, display_name)
       VALUES ($1, $2, $3)
       RETURNING id, email, display_name, bio, timezone, discord_handle`,
      [address, hash, displayName?.trim() || null],
    );
    return await respondWithSession(req, res, toUserDto(result.rows[0]), hash, 201);
  } catch (error) {
    if (error?.code === "23505") return res.status(409).json(duplicate);
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function loginHandler(req, res) {
  const { email, password } = req.body ?? {};
  if (!email || !password || typeof email !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "Email and password are required." });
  }
  try {
    const result = await req.app.locals.pool.query(
      `SELECT id, email, password_hash, display_name, bio, timezone, discord_handle
       FROM accounts WHERE lower(btrim(email)) = $1`,
      [email.trim().toLowerCase()],
    );
    const account = result.rows[0];
    const matches = await bcrypt.compare(password, account?.password_hash ?? dummyHash);
    if (!matches || !account?.password_hash) return res.status(401).json({ message: "Invalid credentials." });
    return await respondWithSession(req, res, toUserDto(account), account.password_hash, 200);
  } catch {
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function logoutHandler(req, res) {
  try {
    await req.app.locals.pool.query(
      "DELETE FROM auth_sessions WHERE id = $1 AND account_id = $2",
      [req.auth.sessionId, req.auth.accountId],
    );
    clearSession(res);
    return res.json({ message: "Signed out." });
  } catch {
    return res.status(503).json({ message: "Could not sign out. Please try again." });
  }
}
