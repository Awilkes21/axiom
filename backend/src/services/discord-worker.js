import { logger } from "./logger.service.js";
import { deliverDiscord, discordEnabled, discordText, DiscordError } from "./discord.service.js";

const labels = {
  confirmed: "Scrim confirmed",
  changed: "Scrim updated",
  canceled: "Scrim canceled",
  reminder: "Practice reminder",
  application: "New application",
  invitation: "Scrim invitation",
  offer: "New proposal",
};

const stamp = (date, style) =>
  "<t:" + Math.floor(new Date(date).getTime() / 1000) + ":" + style + ">";

function message(job, details) {
  const { start, finish, opponents, format, additional, counter } = details;
  const heading = counter ? "Counteroffer" : labels[job.kind];
  const lines = [
    `**${heading}** · ${discordText(job.team)} · ${discordText(job.title)}`,
    opponents.slice(0, 4).map(discordText).join(", ") +
      (opponents.length > 4 ? " +" + (opponents.length - 4) : "") +
      " · " +
      discordText(format?.name || "Open format"),
    stamp(start, "F") +
      " – " +
      stamp(finish, "t") +
      (job.kind === "reminder" ? " (" + stamp(start, "R") + ")" : ""),
  ];
  if (job.previous_start && +job.previous_start !== +start)
    lines.push("Previously " + stamp(job.previous_start, "F"));
  if (additional)
    lines.push("Plus " + additional + " more " + (additional === 1 ? "date" : "dates"));
  const origin = process.env.FRONTEND_ORIGIN;
  if (origin?.startsWith("https://")) {
    const path =
      job.audience === "managers"
        ? "/scrims/marketplace?view=activity"
        : "/scrims?start=" + new Date(start).toISOString() + "&scrimId=" + job.scrim_id;
    lines.push(
      "[Open in Axiom](" + origin.replace(/\/$/, "") + path + "&teamId=" + job.team_id + ")",
    );
  }
  return lines.join("\n");
}

// Read live terms, not user notes or lineup data. Discard superseded offers,
// withdrawn applications, former lobby participants and stale schedule jobs.
async function details(db, job) {
  const params = [job.offer_id ?? job.application_id ?? job.scrim_id, job.team_id];
  if (job.kind === "offer") {
    const offer = (
      await db.query(
        `SELECT o.changes,t.name,o.previous_id FROM practice_offers o JOIN teams t ON t.id=o.proposer
 WHERE o.id=$1 AND $2=ANY(o.participants) AND NOT ($2=ANY(o.approvals))
 AND o.status='pending' AND o.expires_at>now() AT TIME ZONE 'UTC'`,
        params,
      )
    ).rows[0];
    if (!offer) return;
    const first = offer.changes[0];
    return {
      opponents: [offer.name],
      start: first.start,
      finish: first.end,
      format: first.format,
      additional: offer.changes.length - 1,
      counter: !!offer.previous_id,
    };
  }
  if (job.kind === "application") {
    return (
      await db.query(
        `SELECT ARRAY[t.name] AS opponents,p.starts_at AS start,p.ends_at AS finish,p.format
 FROM scrim_applications a JOIN scrim_posts p ON p.id=a.scrim_post_id JOIN teams t ON t.id=a.requesting_team_id
 WHERE a.id=$1 AND p.host_team_id=$2 AND a.status='pending' AND p.status='open'
 AND p.starts_at>now() AT TIME ZONE 'UTC'`,
        params,
      )
    ).rows[0];
  }
  const status = { invitation: "pending", canceled: "canceled" }[job.kind] ?? "confirmed";
  return (
    await db.query(
      `SELECT s.scheduled_at AS start,s.scheduled_at+s.duration AS finish,s.format,
 ARRAY(SELECT t.name FROM scrim_participants p JOIN teams t ON t.id=p.team_id
 WHERE p.scrim_id=s.id AND p.team_id<>$2 ORDER BY t.id) AS opponents
 FROM scrims s JOIN scrim_participants mine ON mine.scrim_id=s.id
 JOIN discord_jobs j ON j.id=$4 AND NOT j.done AND j.expected_start=s.scheduled_at
 WHERE s.id=$1 AND mine.team_id=$2 AND s.status=$3
 AND (j.lead_minutes IS NULL OR s.scheduled_at-make_interval(mins=>j.lead_minutes)
       >= (now() AT TIME ZONE 'UTC')-interval '5 minutes')
 AND s.scheduled_at>now() AT TIME ZONE 'UTC'`,
      [...params, status, job.job_id],
    )
  ).rows[0];
}

// A short lookback absorbs polling jitter and brief restarts. Keep completed
// reminder keys through the window so overlapping workers cannot enqueue twice.
async function reminders(db) {
  await db.query(`INSERT INTO discord_jobs(connection_id,kind,scrim_id,expected_start,lead_minutes)
 SELECT c.id,'reminder',s.id,s.scheduled_at,lead
 FROM discord_connections c JOIN scrim_participants p USING(team_id)
 JOIN scrims s ON s.id=p.scrim_id CROSS JOIN LATERAL unnest(c.reminders) lead
 WHERE NOT c.paused AND s.status='confirmed' AND s.scheduled_at>now() AT TIME ZONE 'UTC'
 AND s.scheduled_at BETWEEN (now() AT TIME ZONE 'UTC')+make_interval(mins=>lead)-interval '5 minutes'
 AND (now() AT TIME ZONE 'UTC')+make_interval(mins=>lead)
 ON CONFLICT DO NOTHING`);
  await db.query(
    "DELETE FROM discord_jobs WHERE created_at<now()-interval '2 days' OR (done AND created_at<now()-interval '1 hour')",
  );
}

// Lease the oldest pending job per channel. A crashed worker releases its
// lease automatically. No transaction or database lock spans the HTTP call.
async function claim(db) {
  return (
    await db.query(`WITH candidate AS (
 SELECT j.id FROM discord_jobs j JOIN discord_connections c ON c.id=j.connection_id
 WHERE NOT j.done AND NOT c.paused AND j.due_at<=now()
 AND NOT EXISTS(SELECT FROM discord_jobs earlier WHERE earlier.connection_id=j.connection_id
   AND NOT earlier.done AND earlier.id<j.id)
 ORDER BY j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED
 ), leased AS (
 UPDATE discord_jobs j SET due_at=now()+interval '45 seconds',attempts=attempts+1
 FROM candidate WHERE j.id=candidate.id RETURNING j.*
 )
 SELECT l.id AS job_id,l.kind,l.scrim_id,l.application_id,l.offer_id,l.previous_start,
 l.lead_minutes,l.attempts,c.*,t.name AS team,g.name AS title
 FROM leased l JOIN discord_connections c ON c.id=l.connection_id
 JOIN teams t ON t.id=c.team_id JOIN titles g ON g.id=t.title_id`)
  ).rows[0];
}

export async function runDiscordBatch(db, fetcher = fetch) {
  if (!discordEnabled()) return;
  await reminders(db);
  for (let index = 0; index < 30; index++) {
    const job = await claim(db);
    if (!job) return;
    const enabled =
      job.kind === "reminder"
        ? job.reminders.includes(job.lead_minutes)
        : job.events.includes(job.kind);
    try {
      const terms = enabled && (await details(db, job));
      if (terms) await deliverDiscord(db, fetcher, job, message(job, terms));
    } catch (error) {
      if (!(error instanceof DiscordError)) throw error;
      if (!error.permanent && job.attempts < 6) {
        await db.query(
          "UPDATE discord_jobs SET due_at=now()+make_interval(secs=>$2) WHERE id=$1",
          [job.job_id, error.delay || 15 * 2 ** (job.attempts - 1)],
        );
        continue;
      }
    }
    await db.query("UPDATE discord_jobs SET done=true WHERE id=$1", [job.job_id]);
  }
}

export function startDiscordWorker(db) {
  if (!discordEnabled()) {
    logger.warn("Discord notifications disabled. Configure DISCORD_WEBHOOK_KEY to enable them.");
    return;
  }
  async function tick() {
    try {
      await runDiscordBatch(db);
    } catch {
      logger.warn("Discord delivery cycle failed. Check database connectivity and migrations.");
    }
    setTimeout(tick, 15000).unref();
  }
  void tick();
}
