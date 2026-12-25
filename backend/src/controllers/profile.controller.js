import { verifyGoogle } from "../services/google.service.js";
import { isModerator } from "../services/permissions.service.js";
import bcrypt from "bcryptjs";
import { clearSession } from "../services/sessions.js";
import {
  toUserDto,
  confirmPassword,
  validEmail,
  validPassword,
  validName,
  passwordMessage,
} from "../services/auth.service.js";

export async function getProfileHandler(req, res) {
  try {
    const db = req.app.locals.pool;
    const result = await db.query(
      `SELECT id, email, display_name, bio, timezone, discord_handle,
         google_subject IS NOT NULL AS google_linked, password_hash IS NOT NULL AS has_password,
         (SELECT json_agg(json_build_object('provider',provider,'label',label,'connectedAt',connected_at,'hasPicture',picture_source IS NOT NULL)
           ORDER BY connected_at) FROM account_identities WHERE account_id=accounts.id) AS identities
       FROM accounts
       WHERE id = $1`,
      [req.auth.accountId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "User not found." });
    }

    const user = toUserDto(result.rows[0]);
    if (result.rows[0].identities) user.identities = result.rows[0].identities;
    if (req.app.locals.google) user.googleEnabled = true;
    if (result.rows[0].google_linked) user.googleLinked = true;
    if (result.rows[0].has_password === false) user.hasPassword = false;
    if (req.auth.demoTeamId) {
      user.demoTeamId = req.auth.demoTeamId;
      const { rows: [booking] } = await db.query(
        `SELECT s.id,s.scheduled_at AS start
         FROM scrims s JOIN scrim_participants p ON p.scrim_id=s.id
         WHERE p.team_id=$1 AND s.status='confirmed' AND s.scheduled_at>now() AT TIME ZONE 'UTC'
         ORDER BY s.scheduled_at,s.id LIMIT 1`,
        [user.demoTeamId],
      );
      if (booking) user.demoBooking = booking;
    } else if (isModerator(user.id)) user.moderator = true;
    return res.status(200).json({ user });
  } catch (error) {
    console.error("Fetch profile failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

async function confirmCredentials(req) {
  if (req.body?.credential) {
    const identity = await verifyGoogle(req, "confirm");
    return identity ? { subject: identity.subject } : null;
  }
  const hash = await confirmPassword(req);
  return hash ? { hash } : null;
}

const denied = { message: "Confirm your current sign-in method to make this change." };

export async function patchProfileHandler(req, res) {
  const { email, displayName, password, bio, timezone, discordHandle } = req.body ?? {};
  const hasAnyField =
    email !== undefined ||
    displayName !== undefined ||
    password !== undefined ||
    bio !== undefined ||
    timezone !== undefined ||
    discordHandle !== undefined;

  if (!hasAnyField) {
    return res.status(400).json({ message: "At least one field is required." });
  }

  if (email !== undefined && !validEmail(email)) {
    return res.status(400).json({ message: "A valid email is required." });
  }

  if (password !== undefined && !validPassword(password)) {
    return res.status(400).json({ message: passwordMessage });
  }

  if (displayName !== undefined && !validName(displayName))
    return res.status(400).json({ message: "Use up to 50 characters for your display name." });
  if (bio !== undefined && (typeof bio !== "string" || bio.length > 500)) {
    return res.status(400).json({ message: "Bio must be a string up to 500 characters." });
  }

  if (timezone !== undefined && (typeof timezone !== "string" || timezone.length > 64)) {
    return res.status(400).json({ message: "Timezone must be a string up to 64 characters." });
  }

  if (
    discordHandle !== undefined &&
    (typeof discordHandle !== "string" || discordHandle.length > 64)
  ) {
    return res
      .status(400)
      .json({ message: "Discord handle must be a string up to 64 characters." });
  }

  try {
    const sensitive = email !== undefined || password !== undefined;
    const current = sensitive ? await confirmCredentials(req) : null;
    if (
      sensitive &&
      (!current || (current.subject && (email !== undefined || password === undefined)))
    )
      return res.status(403).json(denied);
    const passwordHash = password !== undefined ? await bcrypt.hash(password, 12) : null;
    const db = req.app.locals.pool;
    const result = await db.query(
      `UPDATE accounts
       SET email = COALESCE($2, email),
           display_name = COALESCE($3, display_name),
           password_hash = COALESCE($4, password_hash),
           bio = COALESCE($5, bio),
           timezone = COALESCE($6, timezone),
           discord_handle = COALESCE($7, discord_handle)
       WHERE id = $1 AND (($8::text IS NULL AND $9::text IS NULL)
         OR password_hash = $8 OR (password_hash IS NULL AND google_subject=$9))
       RETURNING id, email, display_name, bio, timezone, discord_handle`,
      [
        req.auth.accountId,
        email?.trim().toLowerCase() ?? null,
        displayName ?? null,
        passwordHash,
        bio ?? null,
        timezone ?? null,
        discordHandle ?? null,
        current?.hash ?? null,
        current?.subject ?? null,
      ],
    );

    if (result.rowCount === 0) return res.status(403).json(denied);

    if (sensitive) clearSession(res);
    return res.status(200).json({ user: toUserDto(result.rows[0]) });
  } catch (error) {
    if (error?.code === "23505") {
      return res.status(409).json({ message: "Email is already registered." });
    }

    console.error("Update profile failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function deleteProfileHandler(req, res) {
  try {
    const db = req.app.locals.pool;
    const current = await confirmCredentials(req);
    if (!current) return res.status(403).json(denied);
    const result = await db.query(
      "DELETE FROM accounts WHERE id = $1 AND (password_hash = $2 OR (password_hash IS NULL AND google_subject=$3)) RETURNING id",
      [req.auth.accountId, current.hash ?? null, current.subject ?? null],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "User not found." });
    }

    clearSession(res);
    return res.status(200).json({ message: "Profile deleted." });
  } catch (error) {
    if (error.code === "AX001")
      return res.status(409).json({
        message: "Assign another admin or delete your team before deleting your account.",
      });
    return res.status(500).json({ message: "Internal server error." });
  }
}
