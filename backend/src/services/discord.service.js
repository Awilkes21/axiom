import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function key() {
  const bytes = Buffer.from(process.env.DISCORD_WEBHOOK_KEY || "", "base64");
  if (bytes.length === 32 && bytes.toString("base64") === process.env.DISCORD_WEBHOOK_KEY)
    return bytes;
}
export function discordEnabled() {
  return !!key();
}

function encrypt(url, team, audience) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from(team + ":" + audience));
  return Buffer.concat([
    nonce,
    cipher.update(url, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
function decrypt(connection) {
  const data = Buffer.from(connection.encrypted_url, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(connection.team_id + ":" + connection.audience));
  cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]).toString("utf8");
}

export class DiscordError extends Error {
  constructor(message, status = 502, permanent = false, delay = 0) {
    super(message);
    this.status = status;
    this.permanent = permanent;
    this.delay = delay;
  }
}

// Construct the destination ourselves. Never forward Discord's response body,
// request URL or underlying fetch errors to the client, worker logs or job store.
async function discord(fetcher, url, content) {
  try {
    const response = await fetcher(url + (content ? "?wait=true" : ""), {
      method: content ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      body: content
        ? JSON.stringify({ content, allowed_mentions: { parse: [] }, flags: 4 })
        : undefined,
    });
    const data = await response.json().catch(() => null);
    if (response.ok) return data;
    if (response.status === 429) {
      const seconds = Number(data?.retry_after ?? response.headers.get("retry-after"));
      throw new DiscordError(
        "Discord is rate limiting this channel. Try again later.",
        429,
        false,
        Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : 60,
      );
    }
    if ([401, 403, 404].includes(response.status))
      throw new DiscordError(
        "Discord cannot access this webhook. Replace the webhook URL.",
        400,
        true,
      );
    if (response.status >= 400 && response.status < 500)
      throw new DiscordError(
        "Check that the webhook points to a Discord text channel.",
        400,
        true,
      );
  } catch (error) {
    if (error instanceof DiscordError) throw error;
  }
  throw new DiscordError("Could not reach Discord. Try again shortly.");
}

export async function verifyWebhook(fetcher, value, team, audience) {
  const match =
    typeof value === "string" &&
    /^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/(\d{16,20})\/([\w-]{32,200})$/.exec(
      value.trim(),
    );
  if (!match) throw new DiscordError("Paste the complete webhook URL copied from Discord.", 400);
  const url = "https://discord.com/api/v10/webhooks/" + match[1] + "/" + match[2];
  const hook = await discord(fetcher, url);
  if (
    hook?.type !== 1 ||
    hook.id !== match[1] ||
    !/^\d{16,20}$/.test(hook.guild_id) ||
    !/^\d{16,20}$/.test(hook.channel_id)
  )
    throw new DiscordError("Choose an incoming webhook in a Discord server.", 400);
  return {
    name: hook.name || "Discord",
    guild: hook.guild_id,
    channel: hook.channel_id,
    encrypted: encrypt(url, team, audience),
  };
}

export function discordText(value) {
  return String(value)
    .replace(/[\r\n\t]/g, " ")
    .replace(/[\\*_~`|<>[\]@:#]/g, "\\$&")
    .replaceAll(".", "․");
}

export async function deliverDiscord(db, fetcher, connection, content) {
  try {
    let url;
    try {
      url = decrypt(connection);
    } catch {
      throw new DiscordError("Webhook key changed. Reconnect this channel.", 409, true);
    }
    await discord(fetcher, url, content);
  } catch (error) {
    if (error instanceof DiscordError) {
      await db.query(
        "UPDATE discord_connections SET last_error=$2, paused=paused OR $3 WHERE id=$1 AND encrypted_url=$4",
        [connection.id, error.message, error.permanent, connection.encrypted_url],
      );
    }
    throw error;
  }
  await db.query(
    "UPDATE discord_connections SET last_sent_at=now(),last_error=NULL WHERE id=$1 AND encrypted_url=$2",
    [connection.id, connection.encrypted_url],
  );
}
