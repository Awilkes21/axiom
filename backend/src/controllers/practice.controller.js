import { propose, announceOffer, offerError } from "../services/offers.service.js";
import { hasTeamManagementAccess } from "../services/permissions.service.js";
import { publishRealtimeEvent } from "../services/realtime.service.js";
import { bookingConflict } from "../services/practice.service.js";

// A lobby stays open for a replacement. The original pair columns remain
// populated for older clients while at least one other team is booked.
export async function leaveLobby(req, res) {
  const id = Number(req.params.scrimId),
    team = req.body?.teamId;
  if (!Number.isInteger(id) || !Number.isInteger(team))
    return res.status(400).json({ message: "Choose a lobby and team." });
  let db;
  try {
    db = await req.app.locals.pool.connect();
    await db.query("BEGIN");
    if (!(await hasTeamManagementAccess(db, req.auth.accountId, team)))
      return res.status(403).json({ message: "Only managers can withdraw their team." });
    const row = (
      await db.query(
        `SELECT p.id AS post,s.team1_id,s.team2_id FROM scrim_posts p JOIN scrims s ON s.post_id=p.id
     WHERE s.id=$1 AND s.status='confirmed' AND p.starts_at>now() AT TIME ZONE 'UTC'
       AND (s.format->>'teamCount')::int>2 FOR UPDATE OF p,s`,
        [id],
      )
    ).rows[0];
    if (!row || row.team1_id === team)
      return res
        .status(409)
        .json({ message: "Only visiting teams can leave an upcoming lobby." });
    const ids = (
      await db.query(
        "SELECT team_id FROM scrim_participants WHERE scrim_id=$1 ORDER BY team_id",
        [id],
      )
    ).rows.map((r) => r.team_id);
    if (!ids.includes(team))
      return res.status(409).json({ message: "Your team is no longer booked." });
    const remaining = ids.filter((t) => t !== team && t !== row.team1_id);
    await db.query(
      "UPDATE practice_commitments SET canceled=true WHERE scrim_id=$1 AND team_id=$2",
      [id, team],
    );
    await db.query(
      "UPDATE scrim_applications SET status='withdrawn' WHERE scrim_post_id=$1 AND requesting_team_id=$2 AND status='accepted'",
      [row.post, team],
    );
    await db.query("UPDATE scrim_posts SET status='open' WHERE id=$1", [row.post]);
    if (!remaining.length) {
      await db.query(
        "UPDATE scrims SET status='canceled',post_id=NULL,series_id=NULL WHERE id=$1",
        [id],
      );
    } else {
      const second = row.team2_id === team ? remaining[0] : row.team2_id;
      await db.query("DELETE FROM scrim_guests WHERE scrim_id=$1 AND team_id IN ($2,$3)", [
        id,
        team,
        second,
      ]);
      await db.query("UPDATE scrims SET team2_id=$2,requested_by_team_id=$2 WHERE id=$1", [
        id,
        second,
      ]);
    }
    await db.query("COMMIT");
    db.release();
    db = null;
    await publishRealtimeEvent({
      type: "scrim:updated",
      message: "A team left the lobby.",
      teamIds: ids,
    });
    return res.json({ left: true });
  } catch (error) {
    console.error("Leave lobby failed", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Could not leave lobby." });
  } finally {
    if (db)
      try {
        await db.query("ROLLBACK");
      } finally {
        db.release();
      }
  }
}

// Lock openings before bookings, in the same order as an application decision.
// An accepted opening and its calendar entry are one occurrence.
async function occurrences(db, post, id, write) {
  const anchor = (
    await db.query(
      post
        ? "SELECT host_team_id owner,series_id FROM scrim_posts WHERE id=$1"
        : "SELECT coalesce(requested_by_team_id,team1_id) owner,series_id FROM scrims WHERE id=$1 AND post_id IS NULL",
      [id],
    )
  ).rows[0];
  if (!anchor) return;
  const group = "(id=$1 OR series_id=$2) AND status<>'canceled'";
  const lock = write ? " FOR UPDATE" : "";
  const params = [id, anchor.series_id, anchor.owner];
  const rows = (
    await db.query(
      post
        ? `SELECT id, title_id AS "titleId",format,starts_at AS start,ends_at AS end,status,xmin::text AS revision FROM scrim_posts
 WHERE ${group} AND host_team_id=$3 AND starts_at>now() AT TIME ZONE 'UTC' ORDER BY id${lock}`
        : `SELECT id,(SELECT title_id FROM teams WHERE id=$3) AS "titleId",format,scheduled_at AS start,scheduled_at+duration AS end,status,xmin::text AS revision,id AS booking
 FROM scrims WHERE ${group} AND post_id IS NULL AND coalesce(requested_by_team_id,team1_id)=$3
 AND scheduled_at>now() AT TIME ZONE 'UTC' ORDER BY id${lock}`,
      params,
    )
  ).rows;
  if (post) {
    const bookings = (
      await db.query(
        `SELECT id,post_id,status,xmin::text AS revision FROM scrims WHERE post_id=ANY($1::int[]) ORDER BY id${lock}`,
        [rows.map((r) => r.id)],
      )
    ).rows;
    for (const r of rows) {
      const booked = bookings.find((b) => b.post_id === r.id);
      if (booked) {
        r.booking = booked.id;
        r.revision += "." + booked.revision;
        r.status = booked.status;
      }
    }
  }
  const dates = rows.filter((r) => r.status !== "canceled").sort((a, b) => a.start - b.start);
  if (dates.some((r) => r.id === id)) return { owner: anchor.owner, dates };
}

export async function managePractice(req, res) {
  const { kind } = req.params;
  const id = Number(req.params.id),
    post = kind === "posts",
    write = req.method === "PATCH";
  if (!["posts", "scrims"].includes(kind) || !Number.isSafeInteger(id) || id < 1)
    return res.status(400).json({ message: "Invalid practice date." });
  const { action, scope, dates, durationMinutes } = req.body ?? {};
  const cancel = action === "cancel";
  if (
    write &&
    (!["one", "series"].includes(scope) ||
      !["edit", "cancel"].includes(action) ||
      !Array.isArray(dates) ||
      (!cancel &&
        (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440)))
  )
    return res.status(400).json({ message: "Choose a valid action, scope and duration." });
  let db;
  try {
    db = await req.app.locals.pool.connect();
    await db.query("BEGIN");
    const current = await occurrences(db, post, id, write);
    if (!current) return res.status(404).json({ message: "This date is no longer upcoming." });
    if (!(await hasTeamManagementAccess(db, req.auth.accountId, current.owner)))
      return res.status(403).json({ message: "Only the organizer can manage this schedule." });
    if (!write) return res.json({ dates: current.dates, teamId: current.owner });
    const targets = current.dates.filter((r) => scope === "series" || r.id === id);
    if (
      targets.length !== dates.length ||
      targets.some((r) => !dates.some((d) => d?.id === r.id && d.revision === r.revision))
    ) {
      return res
        .status(409)
        .json({ message: "The schedule changed. Reopen the editor to review the latest dates." });
    }
    const teams = new Set([current.owner]);
    const changes = targets.map((r) => ({ ...r, next: dates.find((d) => d.id === r.id).start }));
    if (!cancel) {
      const starts = changes
        .map((r) => (typeof r.next === "string" ? Date.parse(r.next) : NaN))
        .sort((a, b) => a - b);
      if (
        starts.some(
          (s, i) =>
            !Number.isFinite(s) ||
            s <= Date.now() ||
            s % 1800000 !== 0 ||
            (i && s - starts[i - 1] < durationMinutes * 60000),
        )
      )
        return res
          .status(400)
          .json({ message: "Choose future half-hour starts with no overlapping dates." });
      // Move the last occurrence first when shifting a series forward.
      if (Date.parse(changes[0].next) > changes[0].start.getTime()) changes.reverse();
    }
    if (!cancel && changes.some((r) => r.status === "confirmed")) {
      const offer = await propose(
        db,
        current.owner,
        changes.map((r) => ({
          start: r.next,
          durationMinutes,
          formatId: req.body.formatId,
          postId: post ? r.id : undefined,
          scrimId: r.booking,
        })),
      );
      await db.query("COMMIT");
      db.release();
      db = null;
      await announceOffer(offer, "Schedule change proposed. Review it in My activity.");
      return res.json({ count: changes.length, offerId: offer.id });
    }
    for (const r of changes) {
      const start = cancel ? r.start : new Date(r.next);
      if (!cancel && +start === +r.start && r.end - start === durationMinutes * 60000) continue;
      if (post) {
        if (cancel)
          await db.query("UPDATE scrim_posts SET status='canceled' WHERE id=$1", [r.id]);
        else {
          const result = await db.query(
            `UPDATE scrim_posts SET starts_at=$2,ends_at=$2::timestamp+make_interval(mins=>$3)
           WHERE id=$1 AND NOT team_is_booked(host_team_id,$2,$2::timestamp+make_interval(mins=>$3),$4)`,
            [r.id, start.toISOString(), durationMinutes, r.booking ?? null],
          );
          if (!result.rowCount) return bookingConflict(res);
        }
        const withdrawn = await db.query(
          "UPDATE scrim_applications SET status='withdrawn' WHERE scrim_post_id=$1 AND status='pending' RETURNING requesting_team_id",
          [r.id],
        );
        withdrawn.rows.forEach((a) => teams.add(a.requesting_team_id));
      }
      if (r.booking) {
        const participants = await db.query(
          "SELECT team_id FROM scrim_participants WHERE scrim_id=$1",
          [r.booking],
        );
        participants.rows.forEach((p) => teams.add(p.team_id));
        if (cancel) {
          await db.query("UPDATE scrims SET status='canceled' WHERE id=$1", [r.booking]);
          if (r.status === "confirmed")
            await db.query(
              "UPDATE practice_commitments SET canceled=true WHERE scrim_id=$1 AND team_id=$2",
              [r.booking, current.owner],
            );
        } else
          await db.query(
            "UPDATE scrims SET scheduled_at=$2,duration=make_interval(mins=>$3) WHERE id=$1",
            [r.booking, start.toISOString(), durationMinutes],
          );
      }
    }
    await db.query("COMMIT");
    db.release();
    db = null;
    await publishRealtimeEvent({
      type: cancel ? "scrim:canceled" : "scrim:updated",
      teamIds: [...teams],
      message: cancel ? "Practice canceled." : "Practice rescheduled.",
    });
    return res.json({ count: targets.length });
  } catch (error) {
    if (error.status || ["23P01", "40P01"].includes(error.code)) return offerError(error, res);
    console.error("Manage practice failed", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Could not update practice." });
  } finally {
    if (db)
      try {
        await db.query("ROLLBACK");
      } finally {
        db.release();
      }
  }
}
