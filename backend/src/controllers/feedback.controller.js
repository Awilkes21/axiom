import { isModerator, hasTeamManagementAccess } from "../services/permissions.service.js";

const validId = (value) => Number.isInteger(value) && value > 0 && value <= 2147483647;
const reasons = ["no_show", "conduct", "rules", "spam", "other"];

// Check the full participant set, including lobby guests. Being a manager
// of one team never allows a member to review their own other team.
const booking = `SELECT a.name AS reporter,b.name AS opponent,g.name AS game,s.scheduled_at,b.title_id
 FROM scrims s JOIN scrim_participants mine ON mine.scrim_id=s.id
 JOIN scrim_participants other ON other.scrim_id=s.id
 JOIN teams a ON a.id=mine.team_id JOIN teams b ON b.id=other.team_id
 JOIN titles g ON g.id=b.title_id
 WHERE s.id=$1 AND mine.team_id=$2 AND other.team_id=$3
 AND s.status='confirmed' AND s.scheduled_at+s.duration<=now() AT TIME ZONE 'UTC'
 AND NOT EXISTS (SELECT FROM team_memberships WHERE team_id=$3 AND account_id=$4)`;

export async function feedback(req, res) {
  const team = Number(req.params.id),
    scrim = Number(req.params.scrim),
    opponent = Number(req.params.opponent);
  if (![team, scrim, opponent].every(validId) || team === opponent)
    return res.status(400).json({ message: "Choose an opponent from this scrim." });
  const db = req.app.locals.pool,
    account = req.auth.accountId;
  if (!(await hasTeamManagementAccess(db, account, team)))
    return res.status(403).json({ message: "Only team managers can submit feedback." });
  const params = [scrim, team, opponent, account];
  const { recommend, punctual, communication, note = "", details, reason } = req.body ?? {};
  let result;
  if (req.method === "POST") {
    if (
      !reasons.includes(reason) ||
      typeof details !== "string" ||
      details.trim().length < 10 ||
      details.length > 1500
    )
      return res
        .status(400)
        .json({ message: "Choose a reason and describe what happened in 10–1,500 characters." });
    result = await db.query(
      `WITH booking AS (${booking})
 INSERT INTO scrim_reports(scrim_id,reporter_id,opponent_id,author_id,reporter,opponent,game,scheduled_at,reason,details)
 SELECT $1,$2,$3,$4,reporter,opponent,game,scheduled_at,$5,$6 FROM booking
 ON CONFLICT DO NOTHING RETURNING id,status`,
      [...params, reason, details.trim()],
    );
    if (!result.rowCount)
      return res.status(409).json({
        message: "This scrim is ineligible or your team already reported this opponent.",
      });
    return res.status(201).json(result.rows[0]);
  }
  if (req.method === "DELETE") {
    result = await db.query(
      `DELETE FROM scrim_reviews WHERE scrim_id=$1 AND reviewer_id=$2 AND opponent_id=$3
 AND EXISTS (${booking})`,
      params,
    );
  } else {
    if (
      ![recommend, punctual, communication].every((value) => typeof value === "boolean") ||
      typeof note !== "string" ||
      note.length > 500
    )
      return res.status(400).json({
        message: "Answer all three questions and limit your team note to 500 characters.",
      });
    result = await db.query(
      `WITH booking AS (${booking})
 INSERT INTO scrim_reviews(scrim_id,reviewer_id,opponent_id,author_id,title_id,recommend,punctual,communication,note)
 SELECT $1,$2,$3,$4,title_id,$5,$6,$7,$8 FROM booking
 ON CONFLICT(scrim_id,reviewer_id,opponent_id) DO UPDATE SET
 recommend=excluded.recommend,punctual=excluded.punctual,communication=excluded.communication,
 note=excluded.note,author_id=excluded.author_id,updated_at=now()`,
      [...params, recommend, punctual, communication, note.trim()],
    );
  }
  if (!result.rowCount)
    return res
      .status(409)
      .json({ message: "Feedback is unavailable. Check your completed scrims." });
  res.json({ saved: true });
}

// A platform moderator cannot inspect or decide a case involving their team.
const independent = `author_id<>$1 AND NOT EXISTS(
 SELECT FROM team_memberships m WHERE m.account_id=$1 AND m.team_id IN (r.reporter_id,r.opponent_id))`;

export async function moderate(req, res) {
  const account = req.auth.accountId,
    db = req.app.locals.pool;
  res.set("Cache-Control", "no-store");
  if (!isModerator(account))
    return res.status(403).json({ message: "Moderator access required." });
  if (req.method === "GET") {
    const closed = req.query.closed === "true",
      offset = Number(req.query.offset ?? 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 2147483647)
      return res.status(400).json({ message: "Invalid page." });
    const { rows } = await db.query(
      `SELECT id,scrim_id AS "scrimId",reporter_id AS "reporterId",opponent_id AS "opponentId",
 reporter,opponent,game,scheduled_at AS start,reason,details,status,decision,created_at AS "createdAt"
 FROM scrim_reports r WHERE ${independent} AND (status IN ('resolved','dismissed'))=$2
 ORDER BY CASE WHEN $2 THEN -id ELSE id END LIMIT 21 OFFSET $3`,
      [account, closed, offset],
    );
    return res.json({ reports: rows.slice(0, 20), more: rows.length > 20 });
  }
  const id = Number(req.params.id);
  const { status, previous, decision = "" } = req.body ?? {};
  if (
    !validId(id) ||
    !["open", "reviewing"].includes(previous) ||
    !["reviewing", "dismissed", "resolved"].includes(status) ||
    status === previous ||
    typeof decision !== "string" ||
    decision.length > 500 ||
    (status !== "reviewing" && !decision.trim())
  )
    return res
      .status(400)
      .json({ message: "Choose a valid status and record a decision before closing a report." });
  const result = await db.query(
    `UPDATE scrim_reports r SET moderator_id=$1,status=$2,decision=$3,updated_at=now()
 WHERE id=$4 AND status=$5 AND ${independent}`,
    [account, status, decision.trim(), id, previous],
  );
  if (!result.rowCount)
    return res.status(409).json({
      message: "This report is no longer available or its status changed. Refresh the queue.",
    });
  return res.json({ status });
}
