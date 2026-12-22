import { linkedAccount, rememberPicture } from "../services/identity.service.js";
import { randomUUID } from "node:crypto";
import { browserId, browserCookie, verifyGoogle } from "../services/google.service.js";
import { clearSession, cookieOptions, respondWithSession } from "../services/sessions.js";
import { toUserDto, confirmPassword } from "../services/auth.service.js";

const invalid = { message: "Google sign-in expired or couldn’t be verified. Please try again." };
const unavailable = { message: "Google sign-in is unavailable. Try again later." };

export async function challenge(req, res) {
  const { google, pool } = req.app.locals;
  if (!google) return res.json({ clientId: null });
  const purpose = req.body?.purpose;
  if (req.get("X-Axiom-Client") !== "web" || !["signin", "link", "confirm"].includes(purpose))
    return res.status(400).json({ message: "Invalid sign-in request." });
  const browser = browserId(req) ?? randomUUID();
  const nonce = randomUUID();
  try {
    await pool.query("DELETE FROM google_challenges WHERE expires_at <= now()");
    await pool.query("INSERT INTO google_challenges(nonce,browser_id,purpose) VALUES($1,$2,$3)", [
      nonce,
      browser,
      purpose,
    ]);
    res.cookie(browserCookie, browser, { ...cookieOptions, maxAge: 15 * 60 * 1000 });
    return res.json({ clientId: google.clientId, nonce });
  } catch {
    return res.status(503).json(unavailable);
  }
}

export async function googleSignIn(req, res) {
  if (!req.app.locals.google) return res.status(503).json(unavailable);
  try {
    const identity = await verifyGoogle(req, "signin");
    if (!identity) return res.status(401).json(invalid);
    const db = req.app.locals.pool;
    // Do not publish a player's legal name or avatar from Google to a roster.
    const find = () => linkedAccount(db, "google", identity.subject);
    let account = await find();
    let status = 200;
    if (!account) {
      const inserted = await db.query(
        `INSERT INTO accounts(email,google_subject) VALUES($1,$2)
         ON CONFLICT DO NOTHING RETURNING id,email,display_name,bio,timezone,discord_handle`,
        [identity.email, identity.subject],
      );
      // A second sign-in may have just created this subject.
      account = inserted.rows[0] ?? (await find());
      if (inserted.rowCount) status = 201;
    }
    if (!account)
      return res.status(409).json({
        message:
          "This email already has an Axiom account. Sign in with your password, then connect Google in Profile.",
      });
    await rememberPicture(db, account.id, "google", identity.subject, identity.picture);
    return await respondWithSession(req, res, toUserDto(account), null, status, {
      provider: "google",
      subject: identity.subject,
    });
  } catch {
    return res.status(503).json(unavailable);
  }
}

export async function changeGoogleLink(req, res) {
  try {
    const hash = await confirmPassword(req);
    if (!hash) return res.status(403).json({ message: "Confirm your current Axiom password." });
    const linking = req.method === "POST";
    const identity = linking ? await verifyGoogle(req, "link") : null;
    if (linking && !identity) return res.status(403).json(invalid);
    const changed = await req.app.locals.pool.query(
      `UPDATE accounts SET google_subject=$3
       WHERE id=$1 AND password_hash=$2
         AND (($3::text IS NULL AND google_subject IS NOT NULL)
           OR ($3::text IS NOT NULL AND google_subject IS NULL AND lower(btrim(email))=$4))
       RETURNING id`,
      [req.auth.accountId, hash, identity?.subject ?? null, identity?.email ?? null],
    );
    if (!changed.rowCount)
      return res.status(409).json({
        message: linking
          ? "Choose the Google account with the same email as your Axiom profile."
          : "Google is already disconnected.",
      });
    if (linking)
      await rememberPicture(
        req.app.locals.pool,
        req.auth.accountId,
        "google",
        identity.subject,
        identity.picture,
      );
    clearSession(res);
    return res.json({ linked: linking });
  } catch (error) {
    if (error?.code === "23505")
      return res.status(409).json({ message: "That Google account is already connected." });
    return res.status(503).json(unavailable);
  }
}
