import { createHash } from "node:crypto";
import { cookieOptions, readCookie } from "./sessions.js";
import { confirmPassword } from "./auth.service.js";
import { verifyGoogle } from "./google.service.js";

export const browserCookie = (cookieOptions.secure ? "__Host-" : "") + "axiom_flow";
export const enrollmentCookie = (cookieOptions.secure ? "__Host-" : "") + "axiom_enroll";
export const uuid = (value) =>
  typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

export async function rememberPicture(db, accountId, provider, subject, picture) {
  await db.query(
    "UPDATE account_identities SET picture_source=$4 WHERE account_id=$1 AND provider=$2 AND subject=$3 AND picture_source IS DISTINCT FROM $4",
    [accountId, provider, subject, picture ?? null],
  );
}

export async function linkedAccount(db, provider, subject) {
  const { rows } = await db.query(
    `SELECT a.id,a.email,a.display_name,a.bio,a.timezone,a.discord_handle
     FROM accounts a JOIN account_identities i ON i.account_id=a.id
     WHERE i.provider=$1 AND i.subject=$2`,
    [provider, subject],
  );
  return rows[0];
}

export async function confirmOwner(req) {
  if (!req.body?.credential) return !!(await confirmPassword(req));
  const google = await verifyGoogle(req, "confirm");
  if (!google) return false;
  const result = await req.app.locals.pool.query(
    `SELECT 1 FROM account_identities i JOIN accounts a ON a.id=i.account_id
     WHERE a.id=$1 AND a.password_hash IS NULL AND i.provider='google' AND i.subject=$2`,
    [req.auth.accountId, google.subject],
  );
  return result.rowCount === 1;
}

export function enrollmentId(req) {
  const id = readCookie(req, enrollmentCookie);
  if (req.get("X-Axiom-Client") === "web" && uuid(id)) return id;
  return null;
}

// A second tab can replace the browser cookie while a form is open. Bind the
// submitted form to the specific identity shown without exposing the cookie.
export const enrollmentRef = (id) => createHash("sha256").update(id).digest("base64url");

// Consume the proof and bind the account atomically. Invalid or expired proofs
// cannot silently turn a combined request into a plain registration or login.
export async function enroll(req, res, { email, hash, name, accountId }) {
  const id = enrollmentId(req);
  const { provider, reference } = req.body.connect;
  if (!id || reference !== enrollmentRef(id) || !req.app.locals.providers.has(provider))
    return null;
  const db = req.app.locals.pool;
  const proof = `DELETE FROM identity_enrollments WHERE id=$1 AND provider=$2 AND expires_at>now()
    RETURNING provider,subject,label,picture_source`;
  const owner = accountId
    ? `SELECT * FROM accounts WHERE id=$3 AND password_hash=$4 FOR UPDATE`
    : `INSERT INTO accounts(email,password_hash,display_name) SELECT $3,$4,$5 FROM proof RETURNING *`;
  const { rows } = await db.query(
    `WITH proof AS (${proof}), owner AS (${owner}), linked AS (
        INSERT INTO account_identities(account_id,provider,subject,label,picture_source)
        SELECT owner.id,proof.provider,proof.subject,proof.label,proof.picture_source FROM owner CROSS JOIN proof RETURNING account_id
     ) SELECT owner.id,email,display_name,bio,timezone,discord_handle FROM owner JOIN linked ON linked.account_id=owner.id`,
    accountId ? [id, provider, accountId, hash] : [id, provider, email, hash, name],
  );
  res.clearCookie(enrollmentCookie, cookieOptions);
  return rows[0];
}
