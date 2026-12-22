import { hasTeamManagementAccess } from "../services/permissions.service.js";
import {
  offerError,
  announceOffer,
  applyTerms,
  propose,
  recordOfferReply,
  reject,
} from "../services/offers.service.js";

export async function activity(req, res) {
  const team = Number(req.params.id),
    db = req.app.locals.pool;
  if (!Number.isInteger(team)) return res.status(400).json({ message: "Choose a team." });
  if (!(await hasTeamManagementAccess(db, req.auth.accountId, team)))
    return res.status(403).json({ message: "Only team managers can review requests." });
  const active = req.query.pending === "1";
  const offers = await db.query(
    `SELECT o.id,o.proposer,o.approvals,o.note,o.changes,o.created_at AS "createdAt",o.expires_at AS "expiresAt",
   CASE WHEN status='pending' AND expires_at<=now() AT TIME ZONE 'UTC' THEN 'expired' ELSE status END AS status,
   (SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY id) FROM teams WHERE id=ANY(o.participants)) teams
   FROM practice_offers o WHERE participants @> ARRAY[$1]::int[]
   AND ((status='pending' AND expires_at>now() AT TIME ZONE 'UTC') OR (NOT $2 AND created_at>now()-interval '30 days')) ORDER BY created_at DESC`,
    [team, active],
  );
  const requests = await db.query(
    `SELECT a.id,a.message,a.requesting_team_id AS "requestingTeamId",p.id AS "postId",p.host_team_id AS "hostTeamId",
   CASE WHEN p.status='canceled' OR s.status='canceled' THEN 'canceled' ELSE a.status END AS status,
   p.starts_at AS start,p.ends_at AS end,p.format,p.notes,t.name AS opponent,
   team_is_booked(a.requesting_team_id,p.starts_at,p.ends_at,s.id) OR team_is_booked(p.host_team_id,p.starts_at,p.ends_at,s.id) AS busy
   FROM scrim_applications a JOIN scrim_posts p ON p.id=a.scrim_post_id
   JOIN teams t ON t.id=CASE WHEN p.host_team_id=$1 THEN a.requesting_team_id ELSE p.host_team_id END
   LEFT JOIN scrims s ON s.post_id=p.id
   WHERE (p.host_team_id=$1 OR a.requesting_team_id=$1) AND p.starts_at>now() AT TIME ZONE 'UTC'
   AND (NOT $2 OR (a.status='pending' AND p.status='open'))
   ORDER BY p.starts_at,a.id`,
    [team, active],
  );
  return res.json({ offers: offers.rows, requests: requests.rows });
}

export async function negotiate(req, res) {
  const { teamId, kind, id, start, durationMinutes, formatId, note, previousId, decision } =
    req.body ?? {};
  const offerId = Number(req.params.offerId);
  const db = await req.app.locals.pool.connect();
  let committed = false;
  try {
    await db.query("BEGIN");
    if (
      !Number.isInteger(teamId) ||
      !(await hasTeamManagementAccess(db, req.auth.accountId, teamId))
    )
      reject("Only managers can negotiate for this team.", 403);
    if (!req.params.offerId) {
      if (!["scrims", "applications"].includes(kind) || !Number.isInteger(id) || id <= 0)
        reject("Choose an invitation or application.", 400);
      const spec = {
        start,
        durationMinutes,
        formatId,
        [kind === "scrims" ? "scrimId" : "applicationId"]: id,
      };
      const offer = await propose(db, teamId, [spec], note, previousId);
      await db.query("COMMIT");
      committed = true;
      await announceOffer(offer, "New practice offer. Review it in My activity.");
      return res.status(201).json({ id: offer.id });
    }
    if (!Number.isInteger(offerId) || !["accept", "decline", "withdraw"].includes(decision))
      reject("Choose a valid response.", 400);
    const offer = (
      await db.query(
        `SELECT * FROM practice_offers WHERE id=$1 AND status='pending'
   AND expires_at>now() AT TIME ZONE 'UTC' FOR UPDATE`,
        [offerId],
      )
    ).rows[0];
    if (!offer) reject("This offer is no longer pending.");
    if (
      !offer.participants.includes(teamId) ||
      (decision === "withdraw" ? offer.proposer !== teamId : offer.approvals.includes(teamId))
    )
      reject("This response is not available to your team.", 403);
    if (decision === "accept") offer.approvals.push(teamId);
    const status =
      decision === "withdraw"
        ? "withdrawn"
        : decision === "decline"
          ? "declined"
          : offer.participants.every((t) => offer.approvals.includes(t))
            ? "accepted"
            : "pending";
    await db.query("UPDATE practice_offers SET status=$2,approvals=$3 WHERE id=$1", [
      offerId,
      status,
      offer.approvals,
    ]);
    if (decision !== "withdraw") await recordOfferReply(db,teamId,offer.changes);
    if (status === "accepted") await applyTerms(db, offer.changes);
    await db.query("COMMIT");
    committed = true;
    await announceOffer(
      offer,
      status === "pending"
        ? "Approval recorded."
        : status === "accepted"
          ? "All teams agreed. Schedule updated."
          : "Practice offer " + status + ".",
    );
    return res.json({ status });
  } catch (error) {
    return offerError(error, res);
  } finally {
    try {
      if (!committed) await db.query("ROLLBACK");
    } finally {
      db.release();
    }
  }
}
