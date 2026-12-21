import { isModerator } from "../services/permissions.service.js";
import bcrypt from "bcryptjs";
import { clearSession } from "../services/sessions.js";
import {
  toUserDto,
  validEmail,
  validPassword,
  validName,
  passwordMessage,
} from "../services/auth.service.js";

export async function getProfileHandler(req, res) {
  try {
    const db = req.app.locals.pool;
    const result = await db.query(
      `SELECT id, email, display_name, bio, timezone, discord_handle
       FROM accounts
       WHERE id = $1`,
      [req.auth.accountId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "User not found." });
    }

    const user = toUserDto(result.rows[0]);
    if (isModerator(user.id)) user.moderator = true;
    return res.status(200).json({ user });
  } catch (error) {
    console.error("Fetch profile failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

async function confirmCredentials(req) {
  const value = req.body?.currentPassword;
  if (typeof value !== "string" || !value) return null;
  const result = await req.app.locals.pool.query(
    "SELECT password_hash FROM accounts WHERE id = $1",
    [req.auth.accountId],
  );
  const hash = result.rows[0]?.password_hash;
  return hash && (await bcrypt.compare(value, hash)) ? hash : null;
}

const denied = { message: "Enter your current password to confirm this change." };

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
    if (sensitive && !current) return res.status(403).json(denied);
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
       WHERE id = $1 AND ($8::text IS NULL OR password_hash = $8)
       RETURNING id, email, display_name, bio, timezone, discord_handle`,
      [
        req.auth.accountId,
        email?.trim().toLowerCase() ?? null,
        displayName ?? null,
        passwordHash,
        bio ?? null,
        timezone ?? null,
        discordHandle ?? null,
        current,
      ],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "User not found." });
    }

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
      "DELETE FROM accounts WHERE id = $1 AND password_hash = $2 RETURNING id",
      [req.auth.accountId, current],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "User not found." });
    }

    clearSession(res);
    return res.status(200).json({ message: "Profile deleted." });
  } catch (error) {
    if (error.code === "AX001")
      return res
        .status(409)
        .json({
          message: "Assign another admin or delete your team before deleting your account.",
        });
    return res.status(500).json({ message: "Internal server error." });
  }
}
