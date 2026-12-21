import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { hasTeamManagementAccess } from "../services/permissions.service.js";
import {
  DiscordError,
  discordEnabled,
  discordText,
  verifyWebhook,
  deliverDiscord,
} from "../services/discord.service.js";

const router = Router();
const path = "/teams/:teamId/discord";
const options = {
  schedule: ["confirmed", "changed", "canceled"],
  managers: ["invitation", "application", "offer"],
};
const leads = [15, 30, 60, 120, 1440];

function valid(list, choices) {
  return (
    Array.isArray(list) &&
    list.length <= choices.length &&
    new Set(list).size === list.length &&
    list.every((item) => choices.includes(item))
  );
}

function manage(handler) {
  return async (req, res) => {
    const db = req.app.locals.pool,
      team = Number(req.params.teamId),
      audience = req.params.audience;
    if (
      !Number.isInteger(team) ||
      team < 1 ||
      team > 2147483647 ||
      (audience && !Object.hasOwn(options, audience))
    )
      return res.status(400).json({ message: "Choose a valid team and notification channel." });
    res.set("Cache-Control", "no-store");
    try {
      if (!(await hasTeamManagementAccess(db, req.auth.accountId, team)))
        return res.status(403).json({ message: "Only team managers can manage Discord." });
      if (!discordEnabled() && !["GET", "DELETE"].includes(req.method))
        return res.status(503).json({ message: "Discord is not configured on this server." });
      await handler(
        { db, team, audience, fetcher: req.app.locals.discordFetch ?? fetch, body: req.body },
        res,
      );
    } catch (error) {
      if (error instanceof DiscordError)
        return res.status(error.status).json({ message: error.message });
      if (error.code === "23505")
        return res
          .status(409)
          .json({ message: "Use a separate Discord channel for manager alerts." });
      return res.status(500).json({ message: "Unable to update Discord settings. Try again." });
    }
  };
}

async function settings({ db, team }, res) {
  const { rows } = await db.query(
    `SELECT audience,name,guild_id AS "guildId",channel_id AS "channelId",events,reminders,
 paused,last_error AS "lastError",last_sent_at AS "lastSentAt" FROM discord_connections WHERE team_id=$1`,
    [team],
  );
  res.json({ enabled: discordEnabled(), connections: rows });
}

router.get(path, requireAuth, manage(settings));

router.put(
  path + "/:audience",
  requireAuth,
  manage(async (ctx, res) => {
    const { db, team, audience, body, fetcher } = ctx;
    const { url, events, reminders = [] } = body ?? {};
    if (
      !valid(events, options[audience]) ||
      !valid(reminders, audience === "schedule" ? leads : []) ||
      !(events.length + reminders.length)
    )
      return res.status(400).json({ message: "Choose at least one valid notification." });
    if (url !== undefined) {
      const hook = await verifyWebhook(fetcher, url, team, audience);
      await db.query(
        `INSERT INTO discord_connections(team_id,audience,events,reminders,name,guild_id,channel_id,encrypted_url)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8)
 ON CONFLICT(team_id,audience) DO UPDATE SET
 events=excluded.events,reminders=excluded.reminders,name=excluded.name,guild_id=excluded.guild_id,
 channel_id=excluded.channel_id,encrypted_url=excluded.encrypted_url,paused=false,last_error=NULL,last_sent_at=NULL`,
        [team, audience, events, reminders, hook.name, hook.guild, hook.channel, hook.encrypted],
      );
    } else {
      const result = await db.query(
        "UPDATE discord_connections SET events=$3,reminders=$4 WHERE team_id=$1 AND audience=$2",
        [team, audience, events, reminders],
      );
      if (!result.rowCount)
        return res.status(400).json({ message: "Provide a Discord webhook URL." });
    }
    await settings(ctx, res);
  }),
);

router.delete(
  path + "/:audience",
  requireAuth,
  manage(async (ctx, res) => {
    await ctx.db.query("DELETE FROM discord_connections WHERE team_id=$1 AND audience=$2", [
      ctx.team,
      ctx.audience,
    ]);
    await settings(ctx, res);
  }),
);

router.post(
  path + "/:audience/test",
  requireAuth,
  manage(async (ctx, res) => {
    const { db, team, audience, fetcher } = ctx;
    const connection = (
      await db.query(
        "SELECT c.*,t.name AS team FROM discord_connections c JOIN teams t ON t.id=c.team_id WHERE c.team_id=$1 AND c.audience=$2",
        [team, audience],
      )
    ).rows[0];
    if (!connection || connection.paused)
      throw new DiscordError("Connect a valid webhook first.", 409);
    const label = audience === "schedule" ? "Team schedule" : "Manager alerts";
    await deliverDiscord(
      db,
      fetcher,
      connection,
      "**Axiom · " + label + "**\nTest message for " + discordText(connection.team) + ".",
    );
    await settings(ctx, res);
  }),
);
export default router;
