import { publishRealtimeEvent } from "./realtime.service.js";

export function reject(message, status = 409) {
  throw Object.assign(new Error(message), { status });
}

export function offerError(error, res) {
  if (error.status) return res.status(error.status).json({ message: error.message });
  if (error.code === "P1201")
    return res
      .status(409)
      .json({ message: "Review the active counteroffer in My activity first." });
  if (["23P01", "40P01"].includes(error.code))
    return res
      .status(409)
      .json({ message: "A team has a booking conflict. The original schedule is unchanged." });
  console.error("Practice offer failed", error?.code ?? "unexpected");
  return res.status(500).json({ message: "Could not save this offer." });
}

export async function announceOffer(offer, message) {
  return publishRealtimeEvent({ type: "scrim:updated", teamIds: offer.participants, message });
}

// Resolve terms on the server. A client cannot substitute teams, change titles,
// or include a booking it does not participate in.
async function source(db, spec) {
  let { postId, scrimId, applicationId } = spec;
  if (applicationId) {
    postId = (
      await db.query("SELECT scrim_post_id FROM scrim_applications WHERE id=$1", [applicationId])
    ).rows[0]?.scrim_post_id;
  } else if (scrimId && !postId) {
    postId = (await db.query("SELECT post_id FROM scrims WHERE id=$1", [scrimId])).rows[0]
      ?.post_id;
  }
  const post =
    postId &&
    (await db.query("SELECT * FROM scrim_posts WHERE id=$1 FOR UPDATE", [postId])).rows[0];
  if (postId && (!post || post.status === "canceled")) reject("Opening no longer available.");
  const match = (
    await db.query(
      post
        ? "SELECT *,extract(epoch from duration)/60 AS minutes FROM scrims WHERE post_id=$1 FOR UPDATE"
        : "SELECT *,extract(epoch from duration)/60 AS minutes FROM scrims WHERE id=$1 FOR UPDATE",
      [postId || scrimId],
    )
  ).rows[0];
  if ((scrimId && match?.id !== scrimId) || match?.status === "canceled" || (!post && !match))
    reject("Practice no longer available.");
  const host = post?.host_team_id ?? match?.requested_by_team_id ?? match?.team1_id;
  const participants = match
    ? (
        await db.query(
          "SELECT team_id FROM scrim_participants WHERE scrim_id=$1 ORDER BY team_id",
          [match.id],
        )
      ).rows.map((r) => r.team_id)
    : [host];
  if (applicationId) {
    const application = (
      await db.query(
        "SELECT * FROM scrim_applications WHERE id=$1 AND status='pending' FOR UPDATE",
        [applicationId],
      )
    ).rows[0];
    if (!application || post?.status !== "open") reject("Application no longer pending.");
    participants.push(application.requesting_team_id);
  }
  const from = post?.starts_at ?? match.scheduled_at;
  const original = post?.format ?? match.format;
  return {
    postId: post?.id,
    scrimId: match?.id,
    applicationId,
    participants,
    host,
    from: from.toISOString(),
    original,
    duration: post ? (post.ends_at - from) / 60000 : Number(match.minutes),
    status: match?.status ?? "open",
  };
}

async function checkTime(db, change) {
  const { participants, scrimId, start, end } = change;
  const busy = await db.query(
    `SELECT FROM unnest($1::int[]) team WHERE team_is_booked(team,$2,$3,$4)`,
    [participants, start, end, scrimId ?? null],
  );
  if (busy.rowCount) reject("A team is already booked at this time. Choose another start.");
}

// Countering an incoming request is a response, even if terms are never agreed.
// Only the original recipient can stop the clock. A later revision cannot reset it.
export async function recordOfferReply(db, teamId, changes) {
  const invitations = changes
    .filter((c) => c.status === "pending" && !c.applicationId)
    .map((c) => c.scrimId);
  const applications = changes.filter((c) => c.applicationId).map((c) => c.applicationId);
  if (!invitations.length && !applications.length) return;
  await db.query(
    `UPDATE practice_requests SET replied_at=statement_timestamp() AT TIME ZONE 'UTC'
     WHERE team_id=$1 AND replied_at IS NULL AND (scrim_id=ANY($2::int[]) OR application_id=ANY($3::int[]))`,
    [teamId, invitations, applications],
  );
}

export async function propose(db, teamId, specs, note = "", previousId = null) {
  if (typeof note !== "string" || note.length > 500)
    reject("Use a note of up to 500 characters.", 400);
  const changes = [],
    refs = [],
    teams = new Set();
  let expiration = Infinity;
  for (const spec of specs) {
    const { start, durationMinutes: minutes, formatId } = spec;
    const time = typeof start === "string" ? Date.parse(start) : NaN;
    if (
      !Number.isFinite(time) ||
      time <= Date.now() ||
      time % 1800000 !== 0 ||
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > 1440
    )
      reject("Choose a future half-hour start and a duration of 1–1440 minutes.", 400);
    const change = await source(db, spec);
    if (!change.participants.includes(teamId))
      reject("Only a participating team can negotiate.", 403);
    if (
      change.applicationId &&
      !previousId &&
      change.host !== teamId &&
      change.participants.at(-1) !== teamId
    )
      reject("Only the organizer or applicant may start this negotiation.", 403);
    expiration = Math.min(expiration, time, Date.parse(change.from));
    if (expiration <= Date.now()) reject("This date has already started.");
    let format = change.original;
    if (formatId != null && formatId !== format.id) {
      if (!Number.isInteger(formatId)) reject("Select a valid format.", 400);
      format = (
        await db.query(
          `SELECT f.id,f.name,f.lineup_size AS "lineupSize",f.team_count AS "teamCount",f.duration_minutes AS "durationMinutes"
       FROM title_formats f JOIN teams t USING(title_id) WHERE f.id=$1 AND t.id=$2`,
          [formatId, change.host],
        )
      ).rows[0];
      if (
        !format ||
        format.teamCount < change.participants.length ||
        (!change.postId && format.teamCount !== 2)
      )
        reject("Choose a format for this game that fits the participating teams.", 400);
    }
    change.participants.forEach((t) => teams.add(t));
    if (change.postId) refs.push("scrim_posts:" + change.postId);
    if (change.scrimId) refs.push("scrims:" + change.scrimId);
    if (change.applicationId) refs.push("scrim_applications:" + change.applicationId);
    Object.assign(change, {
      format,
      start: new Date(time).toISOString(),
      end: new Date(time + minutes * 60000).toISOString(),
    });
    await checkTime(db, change);
    changes.push(change);
  }
  if (teams.size < 2) reject("There is no opponent to negotiate with.");
  const existing = (
    await db.query(
      "SELECT * FROM practice_offers WHERE refs && $1 AND status='pending' AND expires_at>now() AT TIME ZONE 'UTC' FOR UPDATE",
      [refs],
    )
  ).rows;
  if (previousId !== null) {
    if (
      existing.length !== 1 ||
      existing[0].id !== previousId ||
      existing[0].changes.length !== 1 ||
      existing[0].approvals.includes(teamId) ||
      refs.length !== existing[0].refs.length ||
      refs.some((ref) => !existing[0].refs.includes(ref))
    )
      reject("This offer changed. Refresh My activity.");
    await db.query("UPDATE practice_offers SET status='superseded' WHERE id=$1", [previousId]);
  } else if (existing.length) reject("An offer is already pending. Review it in My activity.");
  const terms = previousId ? existing[0].changes[0] : null;
  if (
    changes.every((c) =>
      terms
        ? terms.start === c.start && terms.end === c.end && terms.format.id === c.format.id
        : c.from === c.start &&
          c.duration === (Date.parse(c.end) - Date.parse(c.start)) / 60000 &&
          c.original.id === c.format.id,
    )
  )
    reject("Change the start, duration or format to send an offer.", 400);
  const result = await db.query(
    `INSERT INTO practice_offers(proposer,participants,approvals,refs,changes,note,previous_id,expires_at)
 VALUES($1,$2,ARRAY[$1]::int[],$3,$4,$5,$6,$7) RETURNING id,participants`,
    [
      teamId,
      [...teams],
      refs,
      JSON.stringify(changes),
      note.trim(),
      previousId,
      new Date(expiration).toISOString(),
    ],
  );
  await recordOfferReply(db, teamId, changes);
  return result.rows[0];
}

// Called inside the last approver's transaction. Any error also rolls back
// their approval, including a conflict on the final date in a series.
export async function applyTerms(db, changes) {
  for (const c of changes) {
    const { postId, scrimId, applicationId, start, end, format } = c;
    await checkTime(db, c);
    if (postId) {
      const changed =
        c.start !== c.from ||
        c.duration !== (Date.parse(end) - Date.parse(start)) / 60000 ||
        c.original.id !== format.id;
      const full = c.participants.length >= format.teamCount;
      const post = await db.query(
        `UPDATE scrim_posts SET starts_at=$2,ends_at=$3,format=$4,status=$5
     WHERE id=$1 AND status<>'canceled'`,
        [postId, start, end, format, full ? "closed" : "open"],
      );
      if (!post.rowCount) reject("The opening changed.");
      if (applicationId) {
        const accepted = await db.query(
          "UPDATE scrim_applications SET status='accepted' WHERE id=$1 AND status='pending'",
          [applicationId],
        );
        if (!accepted.rowCount) reject("The application changed.");
      }
      if (changed || full)
        await db.query(
          "UPDATE scrim_applications SET status=$2 WHERE scrim_post_id=$1 AND status='pending'",
          [postId, changed ? "withdrawn" : "rejected"],
        );
    }
    if (scrimId) {
      const result = await db.query(
        `UPDATE scrims SET scheduled_at=$2,duration=$3::timestamp-$2::timestamp,format=$4,status='confirmed'
       WHERE id=$1 AND status<>'canceled'`,
        [scrimId, start, end, format],
      );
      if (!result.rowCount) reject("The booking changed.");
    }
    if (applicationId) {
      const guest = c.participants.at(-1);
      if (scrimId)
        await db.query("INSERT INTO scrim_guests(scrim_id,team_id) VALUES($1,$2)", [
          scrimId,
          guest,
        ]);
      else
        await db.query(
          `INSERT INTO scrims(team1_id,team2_id,scheduled_at,status,requested_by_team_id,duration,series_id,post_id,format)
       SELECT host_team_id,$1,starts_at,'confirmed',$1,ends_at-starts_at,series_id,id,format FROM scrim_posts WHERE id=$2`,
          [guest, postId],
        );
    }
  }
}
