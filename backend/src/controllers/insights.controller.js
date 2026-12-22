import { hasTeamRoleAccess } from "../services/permissions.service.js";
import { uuid } from "../services/identity.service.js";

const roles = ["admin", "manager", "coach"];
const denied = { message: "Only team admins, managers and coaches can access practice logs." };
const id = (x) => Number.isInteger(x) && x > 0 && x <= 2147483647;

// The query also checks current membership, independently of any previous page load.
export async function insights(req, res) {
  const db = req.app.locals.pool,
    actor = req.auth.accountId,
    team = Number(req.params.id);
  const from = Date.parse(req.query.start),
    to = Date.parse(req.query.end);
  if (
    !id(team) ||
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    from >= to ||
    to - from > 225 * 86400000
  )
    return res.status(400).json({ message: "Choose a valid practice period." });
  if (!(await hasTeamRoleAccess(db, actor, team, roles))) return res.status(403).json(denied);
  const { rows } = await db.query(
    `SELECT s.id,s.scheduled_at AS start,s.scheduled_at+s.duration AS "end",s.format,
    s.canceled_booking AS canceled,to_jsonb(l)-'team_id'-'scrim_id' AS log,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,
      'review',CASE WHEN v.scrim_id IS NOT NULL AND m.role IN ('admin','manager')
       AND NOT EXISTS (SELECT FROM team_memberships x WHERE x.account_id=$2 AND x.team_id=t.id)
       THEN jsonb_build_object('recommend',v.recommend,'communication',v.communication,'punctual',v.punctual,'note',v.note) END
    ) ORDER BY t.name,t.id)
     FROM scrim_participants p JOIN teams t ON t.id=p.team_id
     LEFT JOIN scrim_reviews v ON v.scrim_id=s.id AND v.reviewer_id=$1 AND v.opponent_id=t.id
     WHERE p.scrim_id=s.id AND p.team_id<>$1),'[]'::jsonb) AS opponents
   FROM scrim_participants a JOIN scrims s ON s.id=a.scrim_id
   JOIN team_memberships m ON m.team_id=a.team_id AND m.account_id=$2 AND m.role=ANY($5::team_role[])
   LEFT JOIN practice_logs l ON l.team_id=a.team_id AND l.scrim_id=s.id AND s.status='confirmed'
   WHERE a.team_id=$1 AND (s.status='confirmed' OR s.canceled_booking)
   AND s.scheduled_at>=$3 AND s.scheduled_at<$4 AND s.scheduled_at+s.duration<=now() AT TIME ZONE 'UTC'
   ORDER BY s.scheduled_at DESC,s.id DESC`,
    [team, actor, new Date(from).toISOString(), new Date(to).toISOString(), roles],
  );
  res.set("Cache-Control", "no-store");
  res.json({ sessions: rows });
}

// Lock the booking and membership while verifying the participant, duration and role.
// A revision belongs to one team's log. Stale tabs cannot overwrite a coach's edit.
const eligible = `SELECT s.id FROM scrims s JOIN team_memberships m ON m.team_id=$1
 WHERE s.id=$2 AND m.account_id=$3 AND m.role=ANY($4::team_role[])
 AND s.status='confirmed' AND s.scheduled_at+s.duration<=now() AT TIME ZONE 'UTC'
 AND EXISTS(SELECT FROM scrim_participants p WHERE p.scrim_id=s.id AND p.team_id=$1)
 AND ($5::int IS NULL OR $5<=(s.format->>'teamCount')::int)
 FOR SHARE OF m,s`;
const text = (s, length) => typeof s === "string" && s.length <= length && !s.includes("\0");
export async function practiceLog(req, res) {
  const db = req.app.locals.pool,
    team = Number(req.params.id),
    scrim = Number(req.params.scrim),
    actor = req.auth.accountId;
  const {
    outcome,
    score = "",
    note = "",
    minutes = null,
    placement = null,
    revision = null,
  } = req.body ?? {};
  const remove = req.method === "DELETE";
  if (!id(team) || !id(scrim) || (revision !== null && !uuid(revision)) || (remove && !revision))
    return res.status(400).json({ message: "Invalid log reference." });
  if (!(await hasTeamRoleAccess(db, actor, team, roles))) return res.status(403).json(denied);
  if (
    !remove &&
    (!["played", "win", "draw", "loss", "placement", "missed", "notes"].includes(outcome) ||
      !text(score, 60) ||
      !text(note, 2000) ||
      (outcome === "notes" && !note.trim()) ||
      (outcome === "played" && score !== "") ||
      (["missed", "notes"].includes(outcome) && (minutes !== null || score !== "")) ||
      (minutes !== null && (!id(minutes) || minutes > 1440)) ||
      (outcome === "placement" ? !id(placement) : placement !== null))
  )
    return res.status(400).json({ message: "Check the outcome, placement, duration and notes." });
  const keys = [team, scrim, actor, roles, remove ? null : placement];
  let result;
  if (remove) {
    result = await db.query(
      `DELETE FROM practice_logs WHERE team_id=$1 AND scrim_id=$2 AND revision=$6 AND EXISTS(${eligible})`,
      [...keys, revision],
    );
  } else {
    const values = [...keys, outcome, minutes, score.trim(), note.trim()];
    result = revision
      ? await db.query(
          `UPDATE practice_logs SET placement=$5,outcome=$6,minutes=$7,score=$8,note=$9,revision=gen_random_uuid()
      WHERE team_id=$1 AND scrim_id=$2 AND revision=$10 AND EXISTS(${eligible})`,
          [...values, revision],
        )
      : await db.query(
          `INSERT INTO practice_logs(team_id,scrim_id,placement,outcome,minutes,score,note)
      SELECT $1,$2,$5,$6,$7,$8,$9 WHERE EXISTS(${eligible}) ON CONFLICT DO NOTHING`,
          values,
        );
  }
  if (!result.rowCount)
    return res.status(409).json({
      message:
        "This log changed or the booking is ineligible. Refresh and check the placement and booking time.",
    });
  res.json({ saved: !remove });
}
