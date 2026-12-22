import { bookingConflict, weeklyStarts } from "../services/practice.service.js";
import { hasTeamManagementAccess } from "../services/permissions.service.js";
import {
  createConversationMessage,
  getOrCreateTeamConversation,
} from "../services/messages.service.js";
import { publishRealtimeEvent } from "../services/realtime.service.js";

const SCRIM_POST_STATUSES = ["open", "closed", "canceled"];
const SCRIM_APPLICATION_STATUSES = ["pending", "accepted", "rejected", "withdrawn"];

function isValidIsoDate(value) {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime());
}

function isThirtyMinuteBoundary(value) {
  const date = new Date(value);
  return (
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0 &&
    [0, 30].includes(date.getUTCMinutes())
  );
}

function toScrimPostDto(row) {
  return {
    id: row.id,
    hostTeamId: row.host_team_id,
    hostTeamName: row.host_team_name,
    hostBusy: row.host_busy,
    seriesId: row.series_id,
    format: row.format,
    scrimId: row.scrim_id ?? null,
    teamCount: row.team_count ?? 1,
    titleId: row.title_id,
    titleName: row.title_name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    notes: row.notes,
    status: row.status,
    createdByAccountId: row.created_by_account_id,
    createdAt: row.created_at,
  };
}

function toScrimApplicationDto(row) {
  return {
    id: row.id,
    scrimPostId: row.scrim_post_id,
    requestingTeamId: row.requesting_team_id,
    requestingTeamName: row.requesting_team_name,
    requestingBusy: row.requesting_busy,
    requestedByAccountId: row.requested_by_account_id,
    message: row.message,
    status: row.status,
    createdAt: row.created_at,
  };
}

async function createScrimConversationMessage(
  db,
  { hostTeamId, requestingTeamId, accountId, body, messageType, metadata, senderTeamId },
) {
  const conversation = await getOrCreateTeamConversation(db, {
    team1Id: hostTeamId,
    team2Id: requestingTeamId,
    createdByAccountId: accountId,
    scrimPostId: metadata.scrimPostId,
    scrimApplicationId: metadata.scrimApplicationId,
  });

  await createConversationMessage(db, {
    conversationId: conversation.id,
    senderTeamId:
      senderTeamId ?? (messageType === "scrim_response" ? hostTeamId : requestingTeamId),
    senderAccountId: accountId,
    body,
    messageType,
    metadata,
  });

  return {
    type: "message:created",
    message: messageType === "scrim_response" ? "Scrim request updated." : "New scrim request.",
    tone: "success",
    teamIds: [hostTeamId, requestingTeamId],
    conversationId: conversation.id,
  };
}

export async function createScrimPostHandler(req, res) {
  const { hostTeamId, startsAt, endsAt, notes, additionalStarts } = req.body ?? {};

  if (!Number.isInteger(hostTeamId) || !isValidIsoDate(startsAt) || !isValidIsoDate(endsAt)) {
    return res.status(400).json({
      message: "hostTeamId, startsAt, and endsAt are required.",
    });
  }

  const length = (Date.parse(endsAt) - Date.parse(startsAt)) / 60000;
  if (!Number.isInteger(length) || length < 1 || length > 1440) {
    return res.status(400).json({ message: "Choose a duration from 1 to 1440 minutes." });
  }

  const starts = weeklyStarts(startsAt, additionalStarts);
  if (!starts) return res.status(400).json({ message: "Choose up to eight weekly dates." });
  if (!isThirtyMinuteBoundary(startsAt)) {
    return res.status(400).json({ message: "startsAt must be on the hour or half-hour." });
  }

  try {
    const db = req.app.locals.pool;
    const canManage = await hasTeamManagementAccess(db, req.auth.accountId, hostTeamId);
    if (!canManage) {
      return res.status(403).json({
        message: "Only team owners/managers can post scrim requests.",
      });
    }

    const teamResult = await db.query("SELECT id, title_id FROM teams WHERE id = $1", [
      hostTeamId,
    ]);
    if (teamResult.rowCount === 0) {
      return res.status(404).json({ message: "Host team not found." });
    }

    const titleId = teamResult.rows[0].title_id;
    const result = await db.query(
      `INSERT INTO scrim_posts
       (host_team_id, title_id, starts_at, ends_at, notes, status, created_by_account_id,series_id)
       SELECT $1, $2, start_at, start_at + ($4::timestamp - $7::timestamp), $5, 'open', $6, CASE WHEN cardinality($3)>1 THEN (SELECT gen_random_uuid()) END
       FROM unnest($3::timestamp[]) AS start_at
       WHERE NOT EXISTS (
         SELECT 1 FROM unnest($3::timestamp[]) AS d
         WHERE team_is_booked($1, d, d + ($4::timestamp - $7::timestamp))
       )
       RETURNING id, host_team_id, title_id, starts_at, ends_at, notes, status, created_by_account_id, created_at`,
      [
        hostTeamId,
        titleId,
        starts,
        new Date(endsAt).toISOString(),
        notes ?? null,
        req.auth.accountId,
        starts[0],
      ],
    );

    if (!result.rowCount) return bookingConflict(res);
    const row = result.rows[0];
    const decorated = await db.query(
      `SELECT
         sp.id,sp.series_id,sp.format, sp.host_team_id, t.name AS host_team_name,
         sp.title_id, ti.name AS title_name,
         sp.starts_at, sp.ends_at, sp.notes, sp.status,
         sp.created_by_account_id, sp.created_at
       FROM scrim_posts sp
       JOIN teams t ON t.id = sp.host_team_id
       JOIN titles ti ON ti.id = sp.title_id
       WHERE sp.id = $1`,
      [row.id],
    );

    return res
      .status(201)
      .json({ post: toScrimPostDto(decorated.rows[0]), count: result.rowCount });
  } catch (error) {
    console.error("Create scrim post failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function listScrimPostsHandler(req, res) {
  const status = req.query.status ? String(req.query.status) : "open";
  const titleId = req.query.titleId ? Number(req.query.titleId) : null;
  const hostTeamId = req.query.hostTeamId ? Number(req.query.hostTeamId) : null;

  if (!SCRIM_POST_STATUSES.includes(status)) {
    return res.status(400).json({ message: "status must be open, closed, or canceled." });
  }

  if (titleId !== null && !Number.isInteger(titleId)) {
    return res.status(400).json({ message: "titleId must be an integer." });
  }

  if (hostTeamId !== null && !Number.isInteger(hostTeamId)) {
    return res.status(400).json({ message: "hostTeamId must be an integer." });
  }

  try {
    const db = req.app.locals.pool;
    const result = await db.query(
      `SELECT
         sp.id,sp.series_id,sp.format, sp.host_team_id, t.name AS host_team_name,
         sp.title_id, ti.name AS title_name,
         sp.starts_at, sp.ends_at, sp.notes, sp.status,
         sp.created_by_account_id, sp.created_at,
         CASE WHEN scrim_visible(s,$4) THEN s.id END AS scrim_id,
         1+(SELECT count(*)::int FROM scrim_applications a WHERE a.scrim_post_id=sp.id AND a.status='accepted') AS team_count,
         team_is_booked(sp.host_team_id, sp.starts_at, sp.ends_at,s.id) AS host_busy
       FROM scrim_posts sp LEFT JOIN scrims s ON s.post_id=sp.id
       JOIN teams t ON t.id = sp.host_team_id
       JOIN titles ti ON ti.id = sp.title_id
       WHERE ($1::text IS NULL OR sp.status = $1)
         AND ($2::int IS NULL OR sp.title_id = $2)
         AND ($3::int IS NULL OR sp.host_team_id = $3)
         AND ((sp.status='open' AND sp.starts_at>now() AT TIME ZONE 'UTC')
              OR EXISTS (SELECT FROM team_memberships m
                         WHERE m.team_id=sp.host_team_id AND m.account_id=$4))
       ORDER BY sp.starts_at ASC`,
      [status ?? null, titleId, hostTeamId, req.auth.accountId],
    );

    return res.status(200).json({ posts: result.rows.map(toScrimPostDto) });
  } catch (error) {
    console.error("List scrim posts failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function createScrimApplicationHandler(req, res) {
  const postId = Number(req.params.postId);
  const { requestingTeamId, message } = req.body ?? {};

  if (!Number.isInteger(postId) || !Number.isInteger(requestingTeamId)) {
    return res.status(400).json({ message: "postId and requestingTeamId are required." });
  }

  try {
    const db = req.app.locals.pool;
    const canManageRequestingTeam = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      requestingTeamId,
    );
    if (!canManageRequestingTeam) {
      return res.status(403).json({
        message: "Only team owners/managers can request scrims.",
      });
    }

    const postResult = await db.query(
      `SELECT id, host_team_id, title_id, starts_at, status,xmin::text AS revision,
       team_is_booked(host_team_id, starts_at, ends_at,(SELECT id FROM scrims WHERE post_id=scrim_posts.id)) OR team_is_booked($2, starts_at, ends_at) AS busy
       FROM scrim_posts WHERE id = $1`,
      [postId, requestingTeamId],
    );
    if (postResult.rowCount === 0) {
      return res.status(404).json({ message: "Scrim post not found." });
    }

    const post = postResult.rows[0];
    if (post.status !== "open") {
      return res.status(400).json({ message: "Scrim post is not open." });
    }

    if (post.busy) return bookingConflict(res);
    if (post.host_team_id === requestingTeamId) {
      return res.status(400).json({ message: "Host team cannot apply to its own post." });
    }

    const requestingTeamResult = await db.query("SELECT id, title_id FROM teams WHERE id = $1", [
      requestingTeamId,
    ]);
    if (requestingTeamResult.rowCount === 0) {
      return res.status(404).json({ message: "Requesting team not found." });
    }

    if (requestingTeamResult.rows[0].title_id !== post.title_id) {
      return res.status(400).json({ message: "Requesting team must match the post title/game." });
    }

    const existingResult = await db.query(
      `SELECT id, status
       FROM scrim_applications
       WHERE scrim_post_id = $1 AND requesting_team_id = $2 AND status IN ('pending','accepted')
       LIMIT 1`,
      [postId, requestingTeamId],
    );

    if (existingResult.rowCount > 0)
      return res.status(409).json({ message: "Application already exists for this team." });

    const result = await db.query(
      `WITH active AS (SELECT id FROM scrim_posts WHERE id=$1 AND status='open' AND starts_at>now() AT TIME ZONE 'UTC' AND xmin::text=$5 FOR UPDATE)
       INSERT INTO scrim_applications
       (scrim_post_id, requesting_team_id, requested_by_account_id, message, status)
       SELECT id, $2,$3,$4,'pending' FROM active ON CONFLICT DO NOTHING
       RETURNING id, scrim_post_id, requesting_team_id, requested_by_account_id, message, status, created_at`,
      [postId, requestingTeamId, req.auth.accountId, message ?? null, post.revision],
    );
    if (!result.rowCount)
      return res.status(409).json({ message: "Opening changed. Refresh before applying." });

    const decorated = await db.query(
      `SELECT
         sa.id, sa.scrim_post_id, sa.requesting_team_id, t.name AS requesting_team_name,
         sa.requested_by_account_id, sa.message, sa.status, sa.created_at
       FROM scrim_applications sa
       JOIN teams t ON t.id = sa.requesting_team_id
       WHERE sa.id = $1`,
      [result.rows[0].id],
    );

    await publishRealtimeEvent(
      await createScrimConversationMessage(db, {
        hostTeamId: post.host_team_id,
        requestingTeamId,
        accountId: req.auth.accountId,
        body: (message ?? "").trim() || "Requested a scrim.",
        messageType: "scrim_request",
        metadata: {
          scrimPostId: postId,
          scrimApplicationId: result.rows[0].id,
          startsAt: post.starts_at,
        },
      }),
    );

    return res.status(201).json({ application: toScrimApplicationDto(decorated.rows[0]) });
  } catch (error) {
    if (error?.code === "23505") {
      return res.status(409).json({ message: "Application already exists for this team." });
    }

    console.error("Create scrim application failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function listScrimPostApplicationsHandler(req, res) {
  const postId = Number(req.params.postId);
  const status = req.query.status ? String(req.query.status) : null;

  if (!Number.isInteger(postId)) {
    return res.status(400).json({ message: "postId must be an integer." });
  }

  if (status !== null && !SCRIM_APPLICATION_STATUSES.includes(status)) {
    return res.status(400).json({
      message: "status must be pending, accepted, rejected, or withdrawn.",
    });
  }

  try {
    const db = req.app.locals.pool;
    const postResult = await db.query("SELECT id, host_team_id FROM scrim_posts WHERE id = $1", [
      postId,
    ]);
    if (postResult.rowCount === 0) {
      return res.status(404).json({ message: "Scrim post not found." });
    }

    const canManage = await hasTeamManagementAccess(
      db,
      req.auth.accountId,
      postResult.rows[0].host_team_id,
    );
    if (!canManage) {
      return res.status(403).json({
        message: "Only host team owners/managers can view applications.",
      });
    }

    const result = await db.query(
      `SELECT
         sa.id, sa.scrim_post_id, sa.requesting_team_id, t.name AS requesting_team_name,
         sa.requested_by_account_id, sa.message, sa.status, sa.created_at,
         team_is_booked(sa.requesting_team_id, sp.starts_at, sp.ends_at) AS requesting_busy
       FROM scrim_applications sa
       JOIN teams t ON t.id = sa.requesting_team_id
       JOIN scrim_posts sp ON sp.id = sa.scrim_post_id
       WHERE sa.scrim_post_id = $1
         AND ($2::text IS NULL OR sa.status = $2)
       ORDER BY sa.created_at ASC`,
      [postId, status],
    );

    return res.status(200).json({ applications: result.rows.map(toScrimApplicationDto) });
  } catch (error) {
    console.error("List scrim applications failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function listMyScrimApplicationsHandler(req, res) {
  try {
    const db = req.app.locals.pool;
    const result = await db.query(
      `SELECT
         sa.id, sa.scrim_post_id, sa.requesting_team_id, t.name AS requesting_team_name,
         sa.requested_by_account_id, sa.message, sa.status, sa.created_at
       FROM scrim_applications sa
       JOIN teams t ON t.id = sa.requesting_team_id
       WHERE EXISTS (
         SELECT 1
         FROM team_memberships tm
         WHERE tm.account_id = $1
           AND tm.team_id = sa.requesting_team_id
           AND tm.role = ANY($2::team_role[])
       )
       ORDER BY sa.created_at DESC,sa.id DESC`,
      [req.auth.accountId, ["admin", "manager"]],
    );

    return res.status(200).json({ applications: result.rows.map(toScrimApplicationDto) });
  } catch (error) {
    console.error("List my scrim applications failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function decideScrimApplicationHandler(req, res) {
  const applicationId = Number(req.params.applicationId);
  const { decision } = req.body ?? {};

  if (!Number.isInteger(applicationId) || !["accepted", "rejected"].includes(decision)) {
    return res.status(400).json({ message: "applicationId and decision are required." });
  }

  let db;
  try {
    db = await req.app.locals.pool.connect();
    await db.query("BEGIN");
    const applicationResult = await db.query(
      `SELECT
         sa.id, sa.scrim_post_id, sa.requesting_team_id, sa.status AS application_status,
         sp.host_team_id, sp.starts_at, sp.ends_at, sp.status AS post_status,sp.format,sp.starts_at<=now() AT TIME ZONE 'UTC' AS expired
       FROM scrim_applications sa
       JOIN scrim_posts sp ON sp.id = sa.scrim_post_id
       WHERE sa.id = $1 FOR UPDATE OF sp`,
      [applicationId],
    );

    if (applicationResult.rowCount === 0) {
      return res.status(404).json({ message: "Application not found." });
    }

    const record = applicationResult.rows[0];
    const canManage = await hasTeamManagementAccess(db, req.auth.accountId, record.host_team_id);
    if (!canManage) {
      return res.status(403).json({
        message: "Only host team owners/managers can review applications.",
      });
    }

    if (record.expired) return res.status(409).json({ message: "This request has expired." });
    if (record.post_status !== "open") {
      return res.status(400).json({ message: "Scrim post is not open." });
    }

    if (record.application_status !== "pending") {
      return res.status(400).json({ message: "Only pending applications can be decided." });
    }

    const updateApplicationResult = await db.query(
      `WITH decision AS (UPDATE scrim_applications
       SET status = $2
       WHERE id = $1 AND status = 'pending'
       RETURNING id, scrim_post_id, requesting_team_id, requested_by_account_id, message, status, created_at
       ), response AS (
         UPDATE practice_requests r SET replied_at=statement_timestamp() AT TIME ZONE 'UTC'
         FROM decision WHERE r.application_id=decision.id AND r.replied_at IS NULL
       ) SELECT * FROM decision`,
      [applicationId, decision],
    );

    if (!updateApplicationResult.rowCount)
      return res.status(409).json({ message: "Application already reviewed." });
    let participantIds = [record.host_team_id, record.requesting_team_id];
    if (decision === "accepted") {
      const capacity = record.format?.teamCount ?? 2;
      const lobby =
        capacity > 2 &&
        (
          await db.query(
            "SELECT id FROM scrims WHERE post_id=$1 AND status='confirmed' FOR UPDATE",
            [record.scrim_post_id],
          )
        ).rows[0];
      const filled =
        capacity === 2 ||
        (
          await db.query(
            "SELECT count(*)::int+1 AS teams FROM scrim_applications WHERE scrim_post_id=$1 AND status='accepted'",
            [record.scrim_post_id],
          )
        ).rows[0].teams >= capacity;
      if (filled) {
        await db.query(
          `UPDATE scrim_applications
         SET status = 'rejected'
         WHERE scrim_post_id = $1
           AND id <> $2
           AND status = 'pending'`,
          [record.scrim_post_id, applicationId],
        );

        await db.query("UPDATE scrim_posts SET status = 'closed' WHERE id = $1", [
          record.scrim_post_id,
        ]);
      }
      if (lobby) {
        await db.query("INSERT INTO scrim_guests(scrim_id,team_id) VALUES($1,$2)", [
          lobby.id,
          record.requesting_team_id,
        ]);
        participantIds = (
          await db.query("SELECT team_id FROM scrim_participants WHERE scrim_id=$1", [lobby.id])
        ).rows.map((p) => p.team_id);
        // Invalidate a manager's older preview of the lobby's attendance.
        await db.query("UPDATE scrim_posts SET updated_at=now() WHERE id=$1", [
          record.scrim_post_id,
        ]);
      } else
        await db.query(
          `INSERT INTO scrims (team1_id, team2_id, scheduled_at, status, requested_by_team_id, duration,series_id,post_id,format)
         SELECT host_team_id, $1, starts_at, 'confirmed', $1, ends_at - starts_at,series_id,id,format
         FROM scrim_posts WHERE id = $2`,
          [record.requesting_team_id, record.scrim_post_id],
        );
    }

    const notification = await createScrimConversationMessage(db, {
      hostTeamId: record.host_team_id,
      requestingTeamId: record.requesting_team_id,
      accountId: req.auth.accountId,
      body:
        decision === "accepted" ? "Accepted the scrim request." : "Declined the scrim request.",
      messageType: "scrim_response",
      metadata: {
        scrimPostId: record.scrim_post_id,
        scrimApplicationId: applicationId,
        decision,
        startsAt: record.starts_at,
      },
    });

    const decorated = await db.query(
      `SELECT
         sa.id, sa.scrim_post_id, sa.requesting_team_id, t.name AS requesting_team_name,
         sa.requested_by_account_id, sa.message, sa.status, sa.created_at
       FROM scrim_applications sa
       JOIN teams t ON t.id = sa.requesting_team_id
       WHERE sa.id = $1`,
      [updateApplicationResult.rows[0].id],
    );

    await db.query("COMMIT");
    db.release();
    db = null;
    if (decision === "accepted")
      await publishRealtimeEvent({
        type: "scrim:confirmed",
        message: "Scrim application accepted.",
        tone: "success",
        teamIds: participantIds,
      });
    await publishRealtimeEvent(notification);
    return res.status(200).json({ application: toScrimApplicationDto(decorated.rows[0]) });
  } catch (error) {
    if (error.code === "23P01") return bookingConflict(res);
    if (error.code === "P1201")
      return res.status(409).json({ message: "Review the active offer in My activity first." });
    console.error("Decide scrim application failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  } finally {
    if (db) {
      try {
        await db.query("ROLLBACK");
      } finally {
        db.release();
      }
    }
  }
}

export async function withdrawApplication(req, res) {
  const id = Number(req.params.applicationId),
    team = req.body?.teamId;
  if (!Number.isInteger(id) || !Number.isInteger(team))
    return res.status(400).json({ message: "Choose an application and team." });
  const pool = req.app.locals.pool;
  let db;
  try {
    if (!(await hasTeamManagementAccess(pool, req.auth.accountId, team)))
      return res.status(403).json({ message: "Only the applicant’s managers can withdraw." });
    db = await pool.connect();
    await db.query("BEGIN");
    const request = (
      await db.query(
        `SELECT a.scrim_post_id,p.host_team_id,p.starts_at
     FROM scrim_applications a JOIN scrim_posts p ON p.id=a.scrim_post_id
     WHERE a.id=$1 AND a.requesting_team_id=$2 AND a.status='pending'
       AND p.status='open' AND p.starts_at>now() AT TIME ZONE 'UTC' FOR UPDATE OF p`,
        [id, team],
      )
    ).rows[0];
    if (!request)
      return res
        .status(409)
        .json({ message: "This team has no pending application for that opening." });
    // The application trigger supersedes any offer still referencing this attempt.
    const result = await db.query(
      "UPDATE scrim_applications SET status='withdrawn' WHERE id=$1 AND status='pending'",
      [id],
    );
    if (!result.rowCount)
      return res.status(409).json({ message: "The application has already changed." });
    const event = await createScrimConversationMessage(db, {
      hostTeamId: request.host_team_id,
      requestingTeamId: team,
      accountId: req.auth.accountId,
      body: "Withdrew the scrim request.",
      messageType: "scrim_response",
      senderTeamId: team,
      metadata: {
        scrimPostId: request.scrim_post_id,
        scrimApplicationId: id,
        startsAt: request.starts_at,
        decision: "withdrawn",
      },
    });
    await db.query("COMMIT");
    db.release();
    db = null;
    await publishRealtimeEvent(event);
    return res.json({ withdrawn: true });
  } catch (error) {
    if (error.code === "40P01")
      return res
        .status(409)
        .json({ message: "Another manager is updating this request. Refresh and try again." });
    console.error("Withdraw application failed", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Could not withdraw the application." });
  } finally {
    if (db)
      try {
        await db.query("ROLLBACK");
      } finally {
        db.release();
      }
  }
}
