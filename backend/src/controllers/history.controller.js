import { hasTeamManagementAccess } from "../services/permissions.service.js";

// Read completed bookings from the calendar, including visiting lobby teams.
// A successful application with a linked booking is represented by that booking.
const historySql = `
WITH clock AS (SELECT now() AT TIME ZONE 'UTC' AS utc),
events AS (
 SELECT 'scrims' AS kind,s.id,
   CASE WHEN s.invite_declined THEN 'declined'
        WHEN s.status='pending' THEN 'expired'
        WHEN s.status='confirmed' AND s.scheduled_at+s.duration<=utc THEN 'completed'
        ELSE s.status::text END AS status,
   CASE WHEN s.status='pending' THEN s.scheduled_at
        WHEN s.status='confirmed' AND s.scheduled_at+s.duration<=utc THEN s.scheduled_at+s.duration
        ELSE s.updated_at END AS happened,
   s.scheduled_at AS start,s.scheduled_at+s.duration AS finish,s.format,
   ARRAY(SELECT team_id FROM scrim_participants WHERE scrim_id=s.id AND team_id<>$1) AS opponents,
   NULL::text AS note,NULL::jsonb AS changes
 FROM scrim_participants v JOIN scrims s ON s.id=v.scrim_id CROSS JOIN clock
 WHERE v.team_id=$1 AND (s.status<>'pending' OR s.scheduled_at<=utc)
 UNION ALL
 SELECT 'applications',a.id,
   CASE WHEN a.status='rejected' THEN 'declined'
        WHEN a.status='pending' AND p.status='canceled' THEN 'canceled'
        WHEN a.status='pending' THEN 'expired'
        ELSE a.status END,
   CASE WHEN a.status='pending' THEN least(x.starts_at,utc) ELSE a.updated_at END,
   x.starts_at,x.ends_at,x.format,
   ARRAY[CASE WHEN p.host_team_id=$1 THEN a.requesting_team_id ELSE p.host_team_id END],
   a.message,NULL
 FROM scrim_applications a JOIN application_terms x ON x.application_id=a.id
 JOIN scrim_posts p ON p.id=a.scrim_post_id CROSS JOIN clock
 WHERE (p.host_team_id=$1 OR a.requesting_team_id=$1)
   AND (a.status<>'pending' OR p.status='canceled' OR x.starts_at<=utc)
   AND (a.status<>'accepted' OR NOT EXISTS (SELECT FROM scrims s WHERE s.post_id=p.id))
 UNION ALL
 SELECT 'offers',o.id,CASE WHEN o.status='pending' OR (o.status='superseded' AND o.resolved_at>=o.expires_at) THEN 'expired' ELSE o.status END,
   CASE WHEN o.status='pending' OR (o.status='superseded' AND o.resolved_at>=o.expires_at) THEN o.expires_at ELSE coalesce(o.resolved_at,o.created_at AT TIME ZONE 'UTC') END,
   (o.changes->0->>'start')::timestamp,(o.changes->0->>'end')::timestamp,o.changes->0->'format',
   array_remove(o.participants,$1),o.note,o.changes
 FROM practice_offers o CROSS JOIN clock
 WHERE o.participants @> ARRAY[$1]::int[] AND (o.status<>'pending' OR o.expires_at<=utc)
), page AS (
 SELECT * FROM events WHERE $2='all' OR kind=$2 OR status=$2
 OR ($2='reports' AND kind='scrims' AND status='completed' AND EXISTS (
   SELECT FROM scrim_reports r WHERE r.scrim_id=events.id AND r.reporter_id=$1
   AND NOT EXISTS(SELECT FROM team_memberships m WHERE m.team_id=r.opponent_id AND m.account_id=$5)))
 ORDER BY happened DESC,kind,id DESC LIMIT $3 OFFSET $4
)
SELECT p.kind,p.id,p.status,p.happened,p.start,p.finish AS "end",p.format,p.note,p.changes,
 (SELECT to_jsonb(l)-'team_id'-'scrim_id' FROM practice_logs l
  WHERE p.kind='scrims' AND p.status='completed' AND l.team_id=$1 AND l.scrim_id=p.id
  AND EXISTS(SELECT FROM team_memberships m WHERE m.account_id=$5 AND m.team_id=$1 AND m.role IN ('admin','manager'))) AS log,
 (SELECT string_agg(t.name,', ' ORDER BY t.name) FROM teams t WHERE t.id=ANY(p.opponents)) AS opponent,
 CASE WHEN cardinality(p.opponents)=1 THEN p.opponents[1] END AS "opponentId",
 CASE WHEN p.kind='scrims' AND p.status='completed' THEN (
 SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,
   'review',CASE WHEN v.scrim_id IS NOT NULL THEN jsonb_build_object(
      'recommend',v.recommend,'punctual',v.punctual,'communication',v.communication,'note',v.note) END,
   'report',CASE WHEN r.id IS NOT NULL THEN jsonb_build_object(
      'id',r.id,'status',r.status,'reason',r.reason,'details',r.details) END
 ) ORDER BY t.name,t.id) FROM teams t
 LEFT JOIN scrim_reviews v ON v.scrim_id=p.id AND v.reviewer_id=$1 AND v.opponent_id=t.id
 LEFT JOIN scrim_reports r ON r.scrim_id=p.id AND r.reporter_id=$1 AND r.opponent_id=t.id
 WHERE t.id=ANY(p.opponents) AND NOT EXISTS(
  SELECT FROM team_memberships m WHERE m.account_id=$5 AND m.team_id=t.id)
 ) END AS feedback
FROM page p ORDER BY p.happened DESC,p.kind,p.id DESC`;

export async function history(req, res) {
  const team = Number(req.params.id),
    db = req.app.locals.pool;
  const filter = req.query.filter ?? "all",
    offset = Number(req.query.offset ?? 0);
  if (
    !Number.isInteger(team) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !["all", "scrims", "applications", "offers", "completed", "reports"].includes(filter)
  )
    return res.status(400).json({ message: "Choose a valid team and history page." });
  if (!(await hasTeamManagementAccess(db, req.auth.accountId, team)))
    return res.status(403).json({ message: "Only team managers can review history." });
  res.set("Cache-Control", "no-store");
  const size = 24;
  const { rows } = await db.query(historySql, [
    team,
    filter,
    size + 1,
    offset,
    req.auth.accountId,
  ]);
  return res.json({ entries: rows.slice(0, size), more: rows.length > size });
}
