import { publishRealtimeEvent } from "../services/realtime.service.js";
import { hasMembershipOnTeam } from "../services/permissions.service.js";

const DEFAULT_AVAILABILITY_DAYS = 7;
const MAX_AVAILABILITY_DAYS = 14;

function toCalendarScrimDto(scrimRow) {
  const iso = new Date(scrimRow.scheduled_at).toISOString();

  const dto = {
    id: scrimRow.id,
    scheduledAt: iso,
    endsAt: scrimRow.ends_at,
    opponentBusy: scrimRow.opponent_busy,
    offer: scrimRow.offer,
    seriesId: scrimRow.series_id,
    postId: scrimRow.post_id,
    hostTeamId: scrimRow.host_team_id,
    participants: scrimRow.participants,
    format: scrimRow.format,
    opponent: {
      id: scrimRow.opponent_team_id,
      name: scrimRow.opponent_team_name,
    },
    status: scrimRow.status,
  };

  if (scrimRow.requested_by_team_id !== undefined && scrimRow.requested_by_team_id !== null) {
    dto.requestedByTeamId = scrimRow.requested_by_team_id;
  }

  return dto;
}

function parseDateParam(value, fallback) {
  if (!value) {
    return fallback;
  }

  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function toAvailabilitySlotDto(row) {
  const accountIds = row.available_account_ids ?? [];
  const memberCount = Number(row.member_count ?? 0);
  const availableCount = Number(row.available_count ?? 0);

  return {
    startsAt: new Date(row.slot_start).toISOString(),
    availableAccountIds: accountIds,
    unavailableAccountIds: row.unavailable_account_ids ?? [],
    availableCount,
    memberCount,
    allAvailable: memberCount > 0 && availableCount === memberCount,
  };
}

function normalizeAvailabilitySlots(slots, windowStart, windowEnd) {
  if (!Array.isArray(slots)) {
    return null;
  }

  const normalized = [];
  const seen = new Set();
  for (const slot of slots) {
    if (typeof slot !== "string") return null;
    const parsed = new Date(slot);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }

    if (parsed < windowStart || parsed >= windowEnd) {
      return null;
    }

    const iso = parsed.toISOString();
    if (!seen.has(iso)) {
      seen.add(iso);
      normalized.push(iso);
    }
  }

  return normalized;
}

async function ensureTeamMember(db, accountId, teamId) {
  const teamResult = await db.query("SELECT id FROM teams WHERE id = $1", [teamId]);
  if (teamResult.rowCount === 0) {
    return { ok: false, status: 404, message: "Team not found." };
  }

  const isMember = await hasMembershipOnTeam(db, accountId, teamId);
  if (!isMember) {
    return { ok: false, status: 403, message: "Only team members can manage availability." };
  }

  return { ok: true };
}

export async function getTeamCalendarScrimsHandler(req, res) {
  const teamId = Number(req.params.teamId);
  const upcoming = req.query.upcoming !== "false";

  if (!Number.isInteger(teamId)) {
    return res.status(400).json({ message: "teamId must be an integer." });
  }

  try {
    const db = req.app.locals.pool;
    const teamResult = await db.query("SELECT id, visibility FROM teams WHERE id = $1", [teamId]);

    if (teamResult.rowCount === 0) {
      return res.status(404).json({ message: "Team not found." });
    }

    if (teamResult.rows[0].visibility === "private") {
      const isMember = await hasMembershipOnTeam(db, req.auth.accountId, teamId);
      if (!isMember) {
        return res.status(403).json({ message: "This team is private." });
      }
    }

    const scrimsResult = await db.query(
      `SELECT
         s.id,
         s.scheduled_at, s.scheduled_at + s.duration AS ends_at,
         s.status,s.requested_by_team_id,s.series_id,s.post_id,s.format,
         CASE WHEN s.post_id IS NOT NULL THEN s.team1_id ELSE coalesce(s.requested_by_team_id,s.team1_id) END AS host_team_id,
         (SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) ORDER BY t.id)
          FROM scrim_participants p JOIN teams t ON t.id=p.team_id WHERE p.scrim_id=s.id) AS participants,
         opponent.id AS opponent_team_id,opponent.name AS opponent_team_name,
         (SELECT CASE WHEN $1=ANY(o.approvals) THEN 'sent' ELSE 'incoming' END
          FROM practice_offers o WHERE o.refs @> ARRAY['scrims:'||s.id] AND o.status='pending'
          AND o.expires_at>now() AT TIME ZONE 'UTC'
          AND EXISTS(SELECT FROM team_memberships m WHERE m.account_id=$3 AND m.team_id=$1)
          LIMIT 1) AS offer,
         s.status='pending' AND team_is_booked(opponent.id, s.scheduled_at, s.scheduled_at+s.duration) AS opponent_busy
       FROM scrims s JOIN scrim_participants viewer ON viewer.scrim_id=s.id
       JOIN teams opponent ON opponent.id=CASE WHEN s.team1_id=$1 THEN s.team2_id ELSE s.team1_id END
       WHERE viewer.team_id=$1 AND scrim_visible(s,$3)
         AND ($2::boolean = false OR s.scheduled_at + s.duration > (NOW() AT TIME ZONE 'UTC'))
       ORDER BY s.scheduled_at ASC`,
      [teamId, upcoming, req.auth.accountId],
    );

    return res.status(200).json({
      teamId,
      upcoming,
      scrims: scrimsResult.rows.map(toCalendarScrimDto),
    });
  } catch (error) {
    console.error("Get team calendar scrims failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function getTeamAvailabilityHandler(req, res) {
  const teamId = Number(req.params.teamId);
  const days = req.query.days ? Number(req.query.days) : DEFAULT_AVAILABILITY_DAYS;

  if (!Number.isInteger(teamId)) {
    return res.status(400).json({ message: "teamId must be an integer." });
  }

  if (!Number.isInteger(days) || days < 1 || days > MAX_AVAILABILITY_DAYS) {
    return res.status(400).json({ message: "days must be an integer from 1 to 14." });
  }

  const windowStart = parseDateParam(req.query.start, new Date());
  if (!windowStart) {
    return res.status(400).json({ message: "start must be a valid date string." });
  }
  const windowEnd = addDays(windowStart, days);

  try {
    const db = req.app.locals.pool;
    const access = await ensureTeamMember(db, req.auth.accountId, teamId);
    if (!access.ok) {
      return res.status(access.status).json({ message: access.message });
    }

    const slotsResult = await db.query(
      `WITH member_count AS (
         SELECT COUNT(DISTINCT account_id)::INT AS count
         FROM team_memberships
         WHERE team_id = $1
       )
       SELECT
         a.slot_start,
         array_agg(a.account_id ORDER BY a.account_id) FILTER (WHERE a.available) AS available_account_ids,
         array_agg(a.account_id ORDER BY a.account_id) FILTER (WHERE NOT a.available) AS unavailable_account_ids,
         count(*) FILTER (WHERE a.available)::int AS available_count, m.count AS member_count
       FROM roster_answers($1,$2,$3) a CROSS JOIN member_count m
       WHERE a.available IS NOT NULL
       GROUP BY a.slot_start,m.count ORDER BY a.slot_start`,
      [teamId, windowStart.toISOString(), windowEnd.toISOString()],
    );
    const own = (
      await db.query(
        `SELECT w.time_zone,
        ARRAY(SELECT a.slot_start AT TIME ZONE 'UTC' FROM team_availability a WHERE a.team_id=$1 AND a.account_id=$2
          AND a.slot_start>=$3 AND a.slot_start<$4) AS overrides,
        ARRAY(SELECT key FROM jsonb_each_text(w.answers) WHERE value='true') AS yes,
        ARRAY(SELECT key FROM jsonb_each_text(w.answers) WHERE value='false') AS no
       FROM (SELECT 1) seed LEFT JOIN weekly_availability w ON w.team_id=$1 AND w.account_id=$2`,
        [teamId, req.auth.accountId, windowStart.toISOString(), windowEnd.toISOString()],
      )
    ).rows[0];
    const slots = slotsResult.rows.map(toAvailabilitySlotDto);
    return res.status(200).json({
      teamId,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      slots,
      mine: slots
        .filter((s) => s.availableAccountIds.includes(req.auth.accountId))
        .map((s) => s.startsAt),
      unavailable: slots
        .filter((s) => s.unavailableAccountIds.includes(req.auth.accountId))
        .map((s) => s.startsAt),
      overrideSlots: own.overrides ?? [],
      weekly: own.time_zone
        ? { available: own.yes, unavailable: own.no, timeZone: own.time_zone }
        : null,
    });
  } catch (error) {
    console.error("Get team availability failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function updateTeamAvailabilityHandler(req, res) {
  const teamId = Number(req.params.teamId);
  const { slots, windowStart: rawWindowStart, windowEnd: rawWindowEnd } = req.body ?? {};

  if (!Number.isInteger(teamId)) {
    return res.status(400).json({ message: "teamId must be an integer." });
  }

  const windowStart = parseDateParam(rawWindowStart, null);
  const windowEnd = parseDateParam(rawWindowEnd, null);
  if (!windowStart || !windowEnd || windowEnd <= windowStart) {
    return res
      .status(400)
      .json({ message: "windowStart and windowEnd must be valid date strings." });
  }

  const { unavailable = [], unknown = [], scope = "replace", timeZone } = req.body;
  const yes = normalizeAvailabilitySlots(slots, windowStart, windowEnd);
  const no = normalizeAvailabilitySlots(unavailable, windowStart, windowEnd);
  const clear = normalizeAvailabilitySlots(unknown, windowStart, windowEnd);
  if (
    !["replace", "changes", "weekly", "inherit"].includes(scope) ||
    !yes ||
    !no ||
    !clear ||
    windowEnd - windowStart > 14 * 86400000
  )
    return res.status(400).json({ message: "Choose valid answers within the displayed window." });
  const all = [...yes, ...no, ...clear];
  if (new Set(all).size !== all.length || all.some((s) => Date.parse(s) % 1800000 !== 0))
    return res.status(400).json({ message: "Choose one answer per half hour." });
  if (scope === "weekly") {
    try {
      if (typeof timeZone !== "string" || !timeZone || windowEnd - windowStart > 8 * 86400000)
        throw new RangeError();
      new Intl.DateTimeFormat("en", { timeZone });
    } catch {
      return res.status(400).json({ message: "Choose a valid week and time zone." });
    }
  }

  try {
    const db = req.app.locals.pool;
    const access = await ensureTeamMember(db, req.auth.accountId, teamId);
    if (!access.ok) {
      return res.status(access.status).json({ message: access.message });
    }

    const params = [
      teamId,
      req.auth.accountId,
      windowStart.toISOString(),
      windowEnd.toISOString(),
    ];
    if (scope === "weekly") {
      if (!yes.length && !no.length) {
        await db.query(
          "DELETE FROM weekly_availability WHERE team_id=$1 AND account_id=$2",
          params.slice(0, 2),
        );
      } else {
        await db.query(
          `INSERT INTO weekly_availability (team_id, account_id, starts_at, time_zone, answers)
           SELECT $1,$2,$3,$4,jsonb_object_agg(week_key(slot,$4),response)
           FROM unnest($5::timestamp[],$6::boolean[]) AS entries(slot,response)
           ON CONFLICT(team_id,account_id) DO UPDATE SET
             time_zone=excluded.time_zone,answers=excluded.answers,starts_at=least(weekly_availability.starts_at,excluded.starts_at)`,
          [
            ...params.slice(0, 3),
            timeZone,
            [...yes, ...no],
            [...yes.map(() => true), ...no.map(() => false)],
          ],
        );
      }
    } else if (scope === "inherit") {
      await db.query(
        `DELETE FROM team_availability WHERE team_id=$1 AND account_id=$2
        AND slot_start>=$3 AND slot_start<$4`,
        params,
      );
    } else {
      // One statement so failures cannot erase previously saved responses.
      await db.query(
        `WITH removed AS (
          DELETE FROM team_availability WHERE team_id=$1 AND account_id=$2 AND $7
            AND slot_start>=$3 AND slot_start<$4 AND NOT (slot_start=ANY($5::timestamp[]))
        )
        INSERT INTO team_availability(team_id,account_id,slot_start,available)
        SELECT $1,$2,slot,response FROM unnest($5::timestamp[],$6::boolean[]) AS entries(slot,response)
        ON CONFLICT(team_id,account_id,slot_start) DO UPDATE SET available=excluded.available`,
        [
          ...params,
          all,
          [...yes.map(() => true), ...no.map(() => false), ...clear.map(() => null)],
          scope === "replace",
        ],
      );
    }
    await publishRealtimeEvent({ type: "availability:updated", teamId });
    return res.status(200).json({
      teamId,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      mine: yes,
      unavailable: no,
      scope,
    });
  } catch (error) {
    console.error("Update team availability failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}
