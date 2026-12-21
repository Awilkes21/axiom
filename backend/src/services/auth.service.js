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
