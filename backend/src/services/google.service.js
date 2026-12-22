import { googlePicture } from "./picture-image.js";
import { OAuth2Client } from "google-auth-library";
import { validEmail } from "./auth.service.js";
import { readCookie, cookieOptions } from "./sessions.js";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const browserCookie = cookieOptions.secure ? "__Host-axiom_google" : "axiom_google";
export function browserId(req) {
  const value = readCookie(req, browserCookie);
  return uuid.test(value) ? value : null;
}

export function googleProvider(clientId) {
  if (!clientId) return null;
  const client = new OAuth2Client(clientId);
  return {
    clientId,
    async verify(credential) {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
      return ticket.getPayload();
    },
  };
}

export async function verifyGoogle(req, purpose) {
  const { google, pool } = req.app.locals;
  const browser = browserId(req);
  const credential = req.body?.credential;
  if (
    !google ||
    !browser ||
    req.get("X-Axiom-Client") !== "web" ||
    typeof credential !== "string" ||
    !credential ||
    credential.length > 8192
  )
    return null;
  let claims;
  try {
    claims = await google.verify(credential);
  } catch {
    // Provider errors can include the credential. Never log them.
    return null;
  }
  if (
    !claims ||
    claims.aud !== google.clientId ||
    !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) ||
    !Number.isFinite(claims.exp) ||
    claims.exp * 1000 <= Date.now() ||
    !uuid.test(claims.nonce) ||
    claims.email_verified !== true ||
    !validEmail(claims.email) ||
    typeof claims.sub !== "string" ||
    !claims.sub.trim() ||
    claims.sub.length > 255
  )
    return null;
  const used = await pool.query(
    `DELETE FROM google_challenges WHERE nonce=$1 AND browser_id=$2
       AND purpose=$3 AND expires_at>now() RETURNING nonce`,
    [claims.nonce, browser, purpose],
  );
  return used.rowCount === 1
    ? {
        subject: claims.sub,
        email: claims.email.trim().toLowerCase(),
        picture: googlePicture(claims.picture),
      }
    : null;
}
