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
  const { team1Id, team2Id, scheduledAt, durationMinutes = 120, additionalStarts } = req.body ?? {};
  const starts = weeklyStarts(scheduledAt, additionalStarts);
  if (
    !starts ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 30 ||
    durationMinutes > 240 ||
    durationMinutes % 30
  ) {
    return res
      .status(400)
      .json({ message: "Choose a 30–240 minute block and up to eight weekly dates." });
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
      `INSERT INTO scrims (team1_id, team2_id, scheduled_at, status, requested_by_team_id, duration)
       SELECT $1, $2, start_at, 'pending', $4, make_interval(mins => $5)
       FROM unnest($3::timestamp[]) AS start_at
       WHERE EXISTS (SELECT 1 FROM teams a JOIN teams b ON b.title_id = a.title_id WHERE a.id = $1 AND b.id = $2)
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id`,
      [team1Id, team2Id, starts, requestedByTeamId, durationMinutes],
    );

    if (!result.rowCount)
      return res.status(400).json({ message: "Choose teams playing the same game." });
    const scrim = toScrimDto(result.rows[0]);
    await publishScrimEvent("scrim:invite", "Scrim invite received.", scrim);

    return res.status(201).json({ scrim, count: result.rowCount });
  } catch (error) {
    if (error.code === "23P01") return bookingConflict(res);
    console.error("Create scrim failed:", error);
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
    }

    const result = await db.query(
      `SELECT s.id, s.team1_id, s.team2_id, s.scheduled_at, s.scheduled_at + s.duration AS ends_at, s.status, s.requested_by_team_id
       FROM scrims s
       JOIN teams t1 ON t1.id = s.team1_id
       JOIN teams t2 ON t2.id = s.team2_id
       WHERE ($1::INT IS NULL OR s.team1_id = $1 OR s.team2_id = $1)
         AND ($2::TEXT IS NULL OR s.status = $2)
         AND (
           (t1.visibility = 'public' AND t2.visibility = 'public')
           OR EXISTS (
             SELECT 1
             FROM team_memberships tm
             WHERE tm.account_id = $3
               AND (tm.team_id = s.team1_id OR tm.team_id = s.team2_id)
           )
         )
       ORDER BY s.scheduled_at ASC`,
      [teamId, status, req.auth.accountId],
    );

    return res.status(200).json({ scrims: result.rows.map(toScrimDto) });
  } catch (error) {
    console.error("List scrims failed:", error);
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
      "SELECT id, team1_id, team2_id FROM scrims WHERE id = $1",
      [scrimId],
    );

    if (existingResult.rowCount === 0) {
      return res.status(404).json({ message: "Scrim not found." });
    }

    const existingScrim = existingResult.rows[0];
    const effectiveTeam1Id = team1Id ?? existingScrim.team1_id;
    const effectiveTeam2Id = team2Id ?? existingScrim.team2_id;

    if (effectiveTeam1Id === effectiveTeam2Id) {
      return res.status(400).json({ message: "team IDs must differ." });
    }

    const canManageTeam1 = await hasTeamManagementAccess(db, req.auth.accountId, effectiveTeam1Id);
    const canManageTeam2 = await hasTeamManagementAccess(db, req.auth.accountId, effectiveTeam2Id);

    if (!canManageTeam1 && !canManageTeam2) {
      return res.status(403).json({
        message: "Only team owners/managers can modify scrims.",
      });
    }

    const result = await db.query(
      `UPDATE scrims
       SET team1_id = COALESCE($2, team1_id),
           team2_id = COALESCE($3, team2_id),
           scheduled_at = COALESCE($4, scheduled_at)
       WHERE id = $1
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id`,
      [
        scrimId,
        team1Id ?? null,
        team2Id ?? null,
        scheduledAt ? new Date(scheduledAt).toISOString() : null,
      ],
    );

    const scrim = toScrimDto(result.rows[0]);
    await publishScrimEvent("scrim:updated", "Scrim updated.", scrim);

    return res.status(200).json({ scrim });
  } catch (error) {
    if (error.code === "23P01") return bookingConflict(res);
    console.error("Update scrim failed:", error);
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
      "SELECT id, team1_id, team2_id FROM scrims WHERE id = $1",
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
        message: "Only team owners/managers can confirm scrims.",
      });
    }

    const result = await db.query(
      `UPDATE scrims
       SET status = 'confirmed'
       WHERE id = $1 AND status = 'pending'
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id`,
      [scrimId],
    );

    if (!result.rowCount)
      return res.status(409).json({ message: "This invitation is no longer pending." });
    const scrim = toScrimDto(result.rows[0]);
    await publishScrimEvent("scrim:confirmed", "Scrim confirmed.", scrim);

    return res.status(200).json({ scrim });
  } catch (error) {
    if (error.code === "23P01") return bookingConflict(res);
    console.error("Confirm scrim failed:", error);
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
      "SELECT id, team1_id, team2_id FROM scrims WHERE id = $1",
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

    const result = await db.query(
      `UPDATE scrims
       SET status = 'canceled'
       WHERE id = $1
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id`,
      [scrimId],
    );

    const scrim = toScrimDto(result.rows[0]);
    await publishScrimEvent("scrim:canceled", "Scrim canceled.", scrim);

    return res.status(200).json({ scrim });
  } catch (error) {
    console.error("Cancel scrim failed:", error);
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

    const isMemberOfTeam1 = await hasMembershipOnTeam(
      db,
      req.auth.accountId,
      existingScrim.team1_id,
    );
    const isMemberOfTeam2 = await hasMembershipOnTeam(
      db,
      req.auth.accountId,
      existingScrim.team2_id,
    );

    if (!isMemberOfTeam1 && !isMemberOfTeam2) {
      return res.status(403).json({
        message: "Only members of invited teams can respond to scrim invites.",
      });
    }

    if (existingScrim.requested_by_team_id) {
      const responderTeamIds = [
        ...(isMemberOfTeam1 ? [existingScrim.team1_id] : []),
        ...(isMemberOfTeam2 ? [existingScrim.team2_id] : []),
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
       SET status = $2
       WHERE id = $1 AND status = 'pending'
       RETURNING id, team1_id, team2_id, scheduled_at, scheduled_at + duration AS ends_at, status, requested_by_team_id`,
      [scrimId, nextStatus],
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
    console.error("Respond to scrim invite failed:", error);
    return res.status(500).json({ message: "Internal server error." });
  }
}
