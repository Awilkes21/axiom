import { bookingConflict, weeklyStarts } from "../services/practice.service.js";
import { hasMembershipOnTeam, hasTeamManagementAccess } from "../services/permissions.service.js";
import { publishRealtimeEvent } from "../services/realtime.service.js";

const SCRIM_STATUSES = ["pending", "confirmed", "canceled"];
const SCRIM_INVITE_DECISIONS = ["accepted", "rejected"];

function isValidIsoDate(value) {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime());
}

function toScrimDto(scrimRow) {
  const dto = {
    id: scrimRow.id,
    team1Id: scrimRow.team1_id,
    team2Id: scrimRow.team2_id,
    scheduledAt: scrimRow.scheduled_at,
    endsAt: scrimRow.ends_at,
    seriesId: scrimRow.series_id,
    format: scrimRow.format,
    postId: scrimRow.post_id,
    participants: scrimRow.participants,
    status: scrimRow.status,
  };

  if (scrimRow.requested_by_team_id !== undefined && scrimRow.requested_by_team_id !== null) {
    dto.requestedByTeamId = scrimRow.requested_by_team_id;
  }

  return dto;
}

async function publishScrimEvent(type, message, scrim) {
  await publishRealtimeEvent({
    type,
    message,
    teamIds: [scrim.team1Id, scrim.team2Id],
    scrim,
  });
}

async function getScrimForResponse(db, scrimId) {
  const result = await db.query(
    "SELECT id, team1_id, team2_id, scheduled_at, status, requested_by_team_id FROM scrims WHERE id = $1",
    [scrimId],
  );

  return result.rows[0] ?? null;
}

export async function createScrimHandler(req, res) {
  const { team1Id, team2Id, scheduledAt, durationMinutes, additionalStarts } = req.body ?? {};
  const starts = weeklyStarts(scheduledAt, additionalStarts);
  if (
    !starts ||
    (durationMinutes !== undefined &&
      (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440))
  ) {
    return res
      .status(400)
      .json({ message: "Choose a 1–1440 minute block and up to eight weekly dates." });
  }

  if (
    !Number.isInteger(team1Id) ||
    !Number.isInteger(team2Id) ||
    !isValidIsoDate(scheduledAt) ||
    team1Id === team2Id
  ) {
    return res.status(400).json({
      message: "team1Id, team2Id, and valid scheduledAt are required. team IDs must differ.",
    });
  }

  try {
    const db = req.app.locals.pool;
    const canManageTeam1 = await hasTeamManagementAccess(db, req.auth.accountId, team1Id);
    const canManageTeam2 = await hasTeamManagementAccess(db, req.auth.accountId, team2Id);

    if (!canManageTeam1 && !canManageTeam2) {
      return res.status(403).json({
        message: "Only team owners/managers can schedule scrims.",
      });
    }

    const requestedByTeamId = canManageTeam1 ? team1Id : team2Id;
    const result = await db.query(
      `INSERT INTO scrims (team1_id, team2_id, scheduled_at, status, requested_by_team_id, duration,series_id)
       SELECT $1, $2, start_at, 'pending', $4, make_interval(mins => coalesce($5,(SELECT (practice_format(host)->>'durationMinutes')::int FROM teams host WHERE host.id=$4))), CASE WHEN cardinality($3)>1 THEN (SELECT gen_random_uuid()) END
       FROM unnest($3::timestamp[]) AS start_at
       WHERE EXISTS (SELECT 1 FROM teams a JOIN teams b ON b.title_id = a.title_id WHERE a.id = $1 AND b.id = $2 AND (practice_format(CASE WHEN a.id=$4 THEN a ELSE b END)->>'teamCount')::int=2)
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id,series_id,format,post_id`,
      [team1Id, team2Id, starts, requestedByTeamId, durationMinutes],
    );

    if (!result.rowCount)
      return res.status(400).json({
        message: "Choose teams playing the same game. Use an opening for multi-team formats.",
      });
    const scrim = toScrimDto(result.rows[0]);
    await publishScrimEvent("scrim:invite", "Scrim invite received.", scrim);

    return res.status(201).json({ scrim, count: result.rowCount });
  } catch (error) {
    if (error.code === "23P01") return bookingConflict(res);
    console.error("Create scrim failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function listScrimsHandler(req, res) {
  const teamId = req.query.teamId ? Number(req.query.teamId) : null;
  const status = req.query.status ? String(req.query.status) : null;

  if (teamId !== null && !Number.isInteger(teamId)) {
    return res.status(400).json({ message: "teamId must be an integer." });
  }

  if (status !== null && !SCRIM_STATUSES.includes(status)) {
    return res.status(400).json({ message: "status must be pending, confirmed, or canceled." });
  }

  try {
    const db = req.app.locals.pool;
    if (teamId !== null) {
      const teamResult = await db.query("SELECT id, visibility FROM teams WHERE id = $1", [
        teamId,
      ]);
      if (teamResult.rowCount === 0) {
        return res.status(404).json({ message: "Team not found." });
      }

      if (teamResult.rows[0].visibility === "private") {
        const isMember = await hasMembershipOnTeam(db, req.auth.accountId, teamId);
        if (!isMember) {
          return res.status(403).json({ message: "This team is private." });
        }
      }
    }

    const result = await db.query(
      `SELECT s.id, s.team1_id, s.team2_id, s.scheduled_at, s.scheduled_at + s.duration AS ends_at, s.status, s.requested_by_team_id,s.series_id,s.format,s.post_id,
          (SELECT array_agg(team_id) FROM scrim_participants WHERE scrim_id=s.id) AS participants
       FROM scrims s
       WHERE ($1::INT IS NULL OR EXISTS(SELECT FROM scrim_participants p WHERE p.team_id=$1 AND p.scrim_id=s.id))
         AND ($2::TEXT IS NULL OR s.status = $2)
         AND scrim_visible(s,$3)
       ORDER BY s.scheduled_at ASC`,
      [teamId, status, req.auth.accountId],
    );

    return res.status(200).json({ scrims: result.rows.map(toScrimDto) });
  } catch (error) {
    console.error("List scrims failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function updateScrimHandler(req, res) {
  const scrimId = Number(req.params.scrimId);
  const { team1Id, team2Id, scheduledAt } = req.body ?? {};

  if (!Number.isInteger(scrimId)) {
    return res.status(400).json({ message: "scrimId must be an integer." });
  }

  if (team1Id === undefined && team2Id === undefined && scheduledAt === undefined) {
    return res.status(400).json({ message: "At least one field is required." });
  }

  if (team1Id !== undefined && !Number.isInteger(team1Id)) {
    return res.status(400).json({ message: "team1Id must be an integer." });
  }

  if (team2Id !== undefined && !Number.isInteger(team2Id)) {
    return res.status(400).json({ message: "team2Id must be an integer." });
  }

  if (team1Id !== undefined && team2Id !== undefined && team1Id === team2Id) {
    return res.status(400).json({ message: "team IDs must differ." });
  }

  if (scheduledAt !== undefined && !isValidIsoDate(scheduledAt)) {
    return res.status(400).json({ message: "scheduledAt must be a valid date string." });
  }

  try {
    const db = req.app.locals.pool;
    const existingResult = await db.query(
      "SELECT id, team1_id, team2_id,post_id,series_id,status,requested_by_team_id FROM scrims WHERE id = $1",
      [scrimId],
    );

    if (existingResult.rowCount === 0) {
      return res.status(404).json({ message: "Scrim not found." });
    }

    const existingScrim = existingResult.rows[0];
    if (existingScrim.status === "confirmed" || existingScrim.post_id || existingScrim.series_id)
      return res
        .status(409)
        .json({ message: "Use the practice editor for bookings and recurring dates." });
    const effectiveTeam1Id = team1Id ?? existingScrim.team1_id;
    const effectiveTeam2Id = team2Id ?? existingScrim.team2_id;

    if (effectiveTeam1Id === effectiveTeam2Id) {
      return res.status(400).json({ message: "team IDs must differ." });
    }

    const canManageTeam1 = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      effectiveTeam1Id,
    );
    const canManageTeam2 = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      effectiveTeam2Id,
    );

    if (
      !(canManageTeam1 && effectiveTeam1Id === existingScrim.team1_id) &&
      !(canManageTeam2 && effectiveTeam2Id === existingScrim.team2_id)
    ) {
      return res.status(403).json({
        message: "Only team owners/managers can modify scrims.",
      });
    }

    const requester = existingScrim.requested_by_team_id;
    if (
      requester &&
      !(
        (canManageTeam1 &&
          requester === existingScrim.team1_id &&
          effectiveTeam1Id === requester) ||
        (canManageTeam2 && requester === existingScrim.team2_id && effectiveTeam2Id === requester)
      )
    )
      return res
        .status(403)
        .json({ message: "Only the organizer can edit an invite. Send a counteroffer instead." });

    const result = await db.query(
      `UPDATE scrims
       SET team1_id = COALESCE($2, team1_id),
           team2_id = COALESCE($3, team2_id),
           scheduled_at = COALESCE($4, scheduled_at)
       WHERE id = $1 AND status='pending'
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id,series_id,format,post_id`,
      [
        scrimId,
        team1Id ?? null,
        team2Id ?? null,
        scheduledAt ? new Date(scheduledAt).toISOString() : null,
      ],
    );

    if (!result.rowCount) return res.status(409).json({ message: "The booking changed." });
    const scrim = toScrimDto(result.rows[0]);
    await publishScrimEvent("scrim:updated", "Scrim updated.", scrim);

    return res.status(200).json({ scrim });
  } catch (error) {
    if (error.code === "23P01") return bookingConflict(res);
    console.error("Update scrim failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function confirmScrimHandler(req, res) {
  const scrimId = Number(req.params.scrimId);
  if (!Number.isInteger(scrimId)) {
    return res.status(400).json({ message: "scrimId must be an integer." });
  }

  try {
    const db = req.app.locals.pool;
    const existingResult = await db.query(
      "SELECT id, team1_id, team2_id,format,status,post_id,requested_by_team_id FROM scrims WHERE id = $1",
      [scrimId],
    );

    if (existingResult.rowCount === 0) {
      return res.status(404).json({ message: "Scrim not found." });
    }

    const existingScrim = existingResult.rows[0];
    if (existingScrim.status && existingScrim.status !== "pending")
      return res.status(409).json({ message: "Only pending invitations can be confirmed." });
    const canManageTeam1 = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      existingScrim.team1_id,
    );
    const canManageTeam2 = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      existingScrim.team2_id,
    );

    if (
      !(canManageTeam1 && existingScrim.requested_by_team_id !== existingScrim.team1_id) &&
      !(canManageTeam2 && existingScrim.requested_by_team_id !== existingScrim.team2_id)
    ) {
      return res.status(403).json({
        message: "Only invited team owners/managers can confirm scrims.",
      });
    }

    const result = await db.query(
      `UPDATE scrims
       SET status = 'confirmed'
       WHERE id = $1 AND status = 'pending' AND scheduled_at>now() AT TIME ZONE 'UTC'
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id,series_id,format,post_id`,
      [scrimId],
    );

    if (!result.rowCount)
      return res.status(409).json({ message: "This invitation is no longer pending." });
    const scrim = toScrimDto(result.rows[0]);
    await publishScrimEvent("scrim:confirmed", "Scrim confirmed.", scrim);

    return res.status(200).json({ scrim });
  } catch (error) {
    if (error.code === "23P01") return bookingConflict(res);
    if (error.code === "P1201")
      return res.status(409).json({ message: "Review the active offer in My activity first." });
    console.error("Confirm scrim failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function cancelScrimHandler(req, res) {
  const scrimId = Number(req.params.scrimId);
  if (!Number.isInteger(scrimId)) {
    return res.status(400).json({ message: "scrimId must be an integer." });
  }

  try {
    const db = req.app.locals.pool;
    const existingResult = await db.query(
      "SELECT id, team1_id, team2_id,format,status,post_id FROM scrims WHERE id = $1",
      [scrimId],
    );

    if (existingResult.rowCount === 0) {
      return res.status(404).json({ message: "Scrim not found." });
    }

    const existingScrim = existingResult.rows[0];
    const canManageTeam1 = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      existingScrim.team1_id,
    );
    const canManageTeam2 = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      existingScrim.team2_id,
    );

    if (!canManageTeam1 && !canManageTeam2) {
      return res.status(403).json({
        message: "Only team owners/managers can cancel scrims.",
      });
    }

    if (existingScrim.post_id && existingScrim.format?.teamCount > 2)
      return res
        .status(409)
        .json({ message: "Only the organizer can cancel a lobby through its opening." });
    // Old clients can omit teamId only when the actor manages one side.
    const acting =
      req.body?.teamId ??
      (canManageTeam1 === canManageTeam2
        ? null
        : canManageTeam1
          ? existingScrim.team1_id
          : existingScrim.team2_id);
    if (!(
      (canManageTeam1 && acting === existingScrim.team1_id) ||
      (canManageTeam2 && acting === existingScrim.team2_id)
    ))
      return res
        .status(403)
        .json({ message: "Select the team you manage to cancel this booking." });
    const result = await db.query(
      `WITH changed AS (
       UPDATE scrims SET status='canceled',
        invite_declined=(status='pending' AND requested_by_team_id IS NOT NULL AND requested_by_team_id<>$2)
       WHERE id=$1 AND status IN ('pending','confirmed') AND scheduled_at>now() AT TIME ZONE 'UTC'
         AND $2 IN (team1_id,team2_id)
         AND (post_id IS NULL OR (format->>'teamCount')::int<=2)
       RETURNING id,team1_id,team2_id,scheduled_at,scheduled_at+duration AS ends_at,status,requested_by_team_id,series_id,format,post_id,canceled_booking
      ), attributed AS (
       UPDATE practice_commitments c SET canceled=true FROM changed
       WHERE changed.canceled_booking AND c.scrim_id=changed.id AND c.team_id=$2
      ) SELECT * FROM changed`,
      [scrimId, acting],
    );
    if (!result.rowCount)
      return res.status(409).json({ message: "Only upcoming bookings can be canceled." });

    const scrim = toScrimDto(result.rows[0]);
    await publishScrimEvent("scrim:canceled", "Scrim canceled.", scrim);

    return res.status(200).json({ scrim });
  } catch (error) {
    console.error("Cancel scrim failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function respondToScrimInviteHandler(req, res) {
  const scrimId = Number(req.params.scrimId);
  const { decision } = req.body ?? {};

  if (!Number.isInteger(scrimId)) {
    return res.status(400).json({ message: "scrimId must be an integer." });
  }

  if (!SCRIM_INVITE_DECISIONS.includes(decision)) {
    return res.status(400).json({ message: "decision must be accepted or rejected." });
  }

  try {
    const db = req.app.locals.pool;
    const existingScrim = await getScrimForResponse(db, scrimId);

    if (!existingScrim) {
      return res.status(404).json({ message: "Scrim not found." });
    }

    const managesTeam1 = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      existingScrim.team1_id,
    );
    const managesTeam2 = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      existingScrim.team2_id,
    );

    if (!managesTeam1 && !managesTeam2) {
      return res.status(403).json({
        message: "Only managers of invited teams can respond to scrim invites.",
      });
    }

    if (existingScrim.requested_by_team_id) {
      const responderTeamIds = [
        ...(managesTeam1 ? [existingScrim.team1_id] : []),
        ...(managesTeam2 ? [existingScrim.team2_id] : []),
      ];
      const canRespondForOpponent = responderTeamIds.some(
        (responderTeamId) => responderTeamId !== existingScrim.requested_by_team_id,
      );

      if (!canRespondForOpponent) {
        return res.status(403).json({
          message: "Requesting team cannot respond to its own scrim invite.",
        });
      }
    }

    if (existingScrim.status !== "pending") {
      return res.status(409).json({ message: "Only pending scrim invites can be answered." });
    }

    const nextStatus = decision === "accepted" ? "confirmed" : "canceled";
    const result = await db.query(
      `UPDATE scrims
       SET status = $2, invite_declined=$3
       WHERE id = $1 AND status = 'pending' AND scheduled_at>now() AT TIME ZONE 'UTC'
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id,series_id,format,post_id`,
      [scrimId, nextStatus, decision === "rejected"],
    );

    if (!result.rowCount)
      return res.status(409).json({ message: "This invitation is no longer pending." });
    const scrim = toScrimDto(result.rows[0]);
    const eventType = decision === "accepted" ? "scrim:invite:accepted" : "scrim:invite:rejected";
    const message = decision === "accepted" ? "Scrim invite accepted." : "Scrim invite rejected.";
    await publishScrimEvent(eventType, message, scrim);

    return res.status(200).json({ scrim });
  } catch (error) {
    if (error.code === "23P01") return bookingConflict(res);
    if (error.code === "P1201")
      return res.status(409).json({ message: "Review the active offer in My activity first." });
    console.error("Respond to scrim invite failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}
