import bcrypt from "bcryptjs";

export const passwordMessage =
  "Use at least 15 characters and at most 72 bytes for your password.";
export const validPassword = (value) =>
  typeof value === "string" && [...value].length >= 15 && !bcrypt.truncates(value);
export const validName = (value) => typeof value === "string" && value.length <= 50;
export const validEmail = (value) =>
  typeof value === "string" &&
  value.length <= 255 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export async function confirmPassword(req) {
  const value = req.body?.currentPassword;
  if (typeof value !== "string" || !value) return null;
  const result = await req.app.locals.pool.query(
    "SELECT password_hash FROM accounts WHERE id = $1",
    [req.auth.accountId],
  );
  const hash = result.rows[0]?.password_hash;
  return hash && (await bcrypt.compare(value, hash)) ? hash : null;
}

export function toUserDto(accountRow) {
  return {
    id: accountRow.id,
    email: accountRow.email,
    displayName: accountRow.display_name,
    bio: accountRow.bio ?? null,
    timezone: accountRow.timezone ?? null,
    discordHandle: accountRow.discord_handle ?? null,
  };
}
