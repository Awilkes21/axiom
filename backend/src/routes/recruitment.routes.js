import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../middleware/requireAuth.js";
import { hasTeamManagementAccess } from "../services/permissions.service.js";

const router = Router();
router.use("/recruitment", requireAuth);
const changes = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => String(req.auth.accountId),
  message: { message: "Too many recruitment changes. Try again in 15 minutes." },
});
const id = (n) => Number.isInteger(n) && n > 0 && n <= 2147483647;
const valid = (s, max) => typeof s === "string" && s.length <= max && !s.includes("\0");
const invalid = (res) => res.status(400).json({ message: "Check your recruitment details." });
const forbidden = (res) =>
  res.status(403).json({ message: "Only admins and managers of this team can do that." });
const missing = (res) =>
  res.status(404).json({ message: "This listing is no longer available." });
const handle = (fn) => (req, res, next) =>
  fn(req, res, req.app.locals.pool, req.auth.accountId).catch((error) => {
    if (error.code === "23505")
      return res.status(409).json({ message: "An application or invitation already exists." });
    if (error.code === "23503") return missing(res);
    next(error);
  });
const columns = `l.id,l.account_id AS "accountId",l.team_id AS "teamId",l.title_id AS "titleId",
 l.roles,l.region,l.level,l.schedule,l.description,l.looking,l.updated_at AS "updatedAt",
 COALESCE(t.name,NULLIF(trim(a.display_name),''),'Player '||l.account_id) AS name`;
const source = `recruitment_listings l LEFT JOIN accounts a ON a.id=l.account_id
 LEFT JOIN teams t ON t.id=l.team_id AND t.visibility='public' AND l.title_id=t.title_id`;
const visible = `(l.account_id IS NOT NULL OR t.id IS NOT NULL)`;
// Return only eligible teams managed by the viewer.
const eligibleTeams = `ARRAY(SELECT m.team_id FROM team_memberships m JOIN teams mt ON mt.id=m.team_id
 WHERE m.account_id=$1 AND m.role IN ('admin','manager') AND mt.title_id=l.title_id
 AND NOT EXISTS(SELECT FROM team_memberships p WHERE p.team_id=m.team_id AND p.account_id=l.account_id)
 AND NOT EXISTS(SELECT FROM team_invitations i WHERE i.team_id=m.team_id AND i.invited_account_id=l.account_id AND i.status='pending')
 ) AS "invitable"`;
const status = `CASE
 WHEN EXISTS(SELECT FROM team_memberships m WHERE m.team_id=l.team_id AND m.account_id=$1) THEN 'member'
 WHEN EXISTS(SELECT FROM team_invitations i WHERE i.team_id=l.team_id AND i.invited_account_id=$1 AND i.status='pending') THEN 'invited'
 ELSE (SELECT CASE WHEN r.status='invited' THEN 'closed' ELSE r.status END FROM roster_applications r WHERE r.listing_id=l.id AND r.account_id=$1 AND r.status<>'withdrawn')
 END AS "application"`;
const pageSize = 20;
function page(res, rows) {
  res.json({ items: rows.slice(0, pageSize), more: rows.length > pageSize });
}
function offset(req) {
  const n = Number(req.query.page ?? 0);
  return Number.isInteger(n) && n >= 0 && n <= 100000 ? n * pageSize : -1;
}

router.get(
  "/recruitment",
  handle(async (req, res, db, actor) => {
    const { kind, q = "", region = "", roles = "" } = req.query;
    const title = Number(req.query.titleId ?? 0),
      skip = offset(req);
    if (
      !["teams", "players"].includes(kind) ||
      ![q, region, roles].every((s) => valid(s, 100)) ||
      (title !== 0 && !id(title)) ||
      skip < 0
    )
      return invalid(res);
    const { rows } = await db.query(
      `SELECT ${columns},${kind === "players" ? eligibleTeams : status}
   FROM ${source} WHERE ${visible} AND l.looking AND (l.team_id IS NOT NULL)=$2
   AND ($3=0 OR l.title_id=$3)
   AND strpos(lower(concat_ws(' ',a.display_name,t.name,l.level,l.description,l.schedule)),lower($4))>0
   AND strpos(lower(l.region),lower($5))>0 AND strpos(lower(l.roles),lower($6))>0
   ORDER BY l.updated_at DESC,l.id DESC LIMIT $7 OFFSET $8`,
      [actor, kind === "teams", title, q.trim(), region.trim(), roles.trim(), pageSize + 1, skip],
    );
    page(res, rows);
  }),
);

router.get(
  "/recruitment/mine",
  handle(async (req, res, db, actor) => {
    const { rows: managed } = await db.query(
      `SELECT m.team_id AS id,
    (SELECT count(*)::int FROM roster_applications r WHERE r.team_id=m.team_id AND r.status='pending') AS pending
    FROM team_memberships m WHERE m.account_id=$1 AND m.role IN ('admin','manager')`,
      [actor],
    );
    const { rows: listings } = await db.query(
      `SELECT ${columns} FROM ${source} WHERE ${visible}
    AND (l.account_id=$1 OR l.team_id=ANY($2::int[])) ORDER BY l.updated_at DESC`,
      [actor, managed.map((m) => m.id)],
    );
    res.json({ managed, listings });
  }),
);

router.get(
  "/recruitment/players/:account",
  handle(async (req, res, db, actor) => {
    const account = Number(req.params.account);
    if (!id(account)) return invalid(res);
    const { rows } = await db.query(
      `SELECT ${columns},${eligibleTeams} FROM ${source} WHERE l.account_id=$2 ORDER BY l.updated_at DESC`,
      [actor, account],
    );
    if (!rows.length) return missing(res);
    res.json({ listings: rows });
  }),
);

router.get(
  "/recruitment/teams/:team",
  handle(async (req, res, db, actor) => {
    const team = Number(req.params.team);
    if (!id(team)) return invalid(res);
    const { rows } = await db.query(
      `SELECT ${columns},${status} FROM ${source} WHERE ${visible} AND l.team_id=$2`,
      [actor, team],
    );
    res.json({ listing: rows[0] ?? null });
  }),
);

// The owner comes from the authenticated account or a locked management membership.
router.post(
  "/recruitment/listings",
  changes,
  handle(async (req, res, db, actor) => {
    const {
      teamId = null,
      titleId,
      roles,
      region,
      level = "",
      schedule = "",
      description,
      looking = true,
    } = req.body ?? {};
    if (
      !id(titleId) ||
      (teamId !== null && !id(teamId)) ||
      !valid(roles, 100) ||
      !roles.trim() ||
      !valid(region, 60) ||
      !region.trim() ||
      !valid(level, 60) ||
      !valid(schedule, 120) ||
      !valid(description, 800) ||
      !description.trim() ||
      typeof looking !== "boolean" ||
      (teamId && !looking)
    )
      return invalid(res);
    const owner = teamId
      ? `SELECT NULL::int,t.id,t.title_id FROM teams t
   JOIN team_memberships m ON m.team_id=t.id
   WHERE t.id=$2 AND t.title_id=$3 AND t.visibility='public' AND m.account_id=$1
     AND m.role IN ('admin','manager') FOR SHARE OF t,m`
      : `SELECT $1::int,$2::int,id FROM titles WHERE id=$3`;
    const { rows } = await db.query(
      `WITH owner(account_id,team_id,title_id) AS (${owner})
   INSERT INTO recruitment_listings(account_id,team_id,title_id,roles,region,level,schedule,description,looking)
   SELECT account_id,team_id,title_id,$4,$5,$6,$7,$8,$9 FROM owner
   ON CONFLICT (${teamId ? "team_id" : "account_id,title_id"}) DO UPDATE SET
     roles=excluded.roles,region=excluded.region,level=excluded.level,schedule=excluded.schedule,
     description=excluded.description,looking=excluded.looking,updated_at=now()
   RETURNING id`,
      [
        actor,
        teamId,
        titleId,
        roles.trim(),
        region.trim(),
        level.trim(),
        schedule.trim(),
        description.trim(),
        looking,
      ],
    );
    if (!rows.length)
      return res.status(teamId ? 403 : 400).json({
        message: teamId
          ? "Choose a public team you manage for this game."
          : "Choose a game from the catalog.",
      });
    res.json(rows[0]);
  }),
);

router.delete(
  "/recruitment/listings/:listing",
  changes,
  handle(async (req, res, db, actor) => {
    const listing = Number(req.params.listing);
    if (!id(listing)) return invalid(res);
    const { rowCount } = await db.query(
      `DELETE FROM recruitment_listings l WHERE id=$1 AND (account_id=$2 OR
   EXISTS (SELECT FROM team_memberships WHERE team_id=l.team_id AND account_id=$2 AND role IN ('admin','manager') FOR SHARE))`,
      [listing, actor],
    );
    if (!rowCount) return missing(res);
    res.json({ removed: true });
  }),
);

router.post(
  "/recruitment/listings/:listing/apply",
  changes,
  handle(async (req, res, db, actor) => {
    const listing = Number(req.params.listing),
      note = req.body?.note;
    if (!id(listing) || !valid(note, 600) || !note.trim()) return invalid(res);
    const { rows } = await db.query(
      `INSERT INTO roster_applications(listing_id,team_id,title_id,team_name,account_id,note)
   SELECT l.id,t.id,t.title_id,t.name,$2,$3 FROM recruitment_listings l JOIN teams t ON t.id=l.team_id
   WHERE l.id=$1 AND t.visibility='public' AND l.title_id=t.title_id
     AND NOT EXISTS(SELECT FROM team_memberships WHERE team_id=t.id AND account_id=$2)
     AND NOT EXISTS(SELECT FROM team_invitations WHERE team_id=t.id AND invited_account_id=$2 AND status='pending')
   FOR SHARE OF t,l ON CONFLICT DO NOTHING RETURNING id`,
      [listing, actor, note.trim()],
    );
    if (!rows.length)
      return res.status(409).json({
        message:
          "Check whether this opening is still active or you already have an application, invitation or roster spot.",
      });
    res.status(201).json(rows[0]);
  }),
);

router.get(
  "/recruitment/applications",
  handle(async (req, res, db, actor) => {
    const team = Number(req.query.teamId ?? 0),
      skip = offset(req);
    if ((team !== 0 && !id(team)) || skip < 0) return invalid(res);
    if (team && !(await hasTeamManagementAccess(db, actor, team))) return forbidden(res);
    const { rows } = await db.query(
      `SELECT r.id,r.account_id AS "accountId",r.team_id AS "teamId",r.team_name AS "teamName",
    r.title_id AS "titleId",COALESCE(NULLIF(trim(a.display_name),''),'Player '||a.id) AS name,
    r.note,r.created_at AS "createdAt",l.roles,
    EXISTS(SELECT FROM recruitment_listings p WHERE p.account_id=a.id) AS "hasProfile",
    CASE WHEN r.status='invited' THEN CASE i.status WHEN 'accepted' THEN 'joined' WHEN 'pending' THEN 'invited'
     WHEN 'declined' THEN 'invite declined' ELSE 'canceled' END ELSE r.status END AS status
    FROM roster_applications r JOIN accounts a ON a.id=r.account_id
    LEFT JOIN recruitment_listings l ON r.listing_id=l.id LEFT JOIN team_invitations i ON i.id=r.invitation_id
    WHERE ($2=0 AND r.account_id=$1) OR (r.team_id=$2 AND r.status<>'withdrawn' AND EXISTS
      (SELECT FROM team_memberships WHERE team_id=$2 AND account_id=$1 AND role IN ('manager','admin')))
    ORDER BY (r.status='pending') DESC,r.created_at DESC,r.id DESC LIMIT $3 OFFSET $4`,
      [actor, team, pageSize + 1, skip],
    );
    page(res, rows);
  }),
);

router.patch(
  "/recruitment/applications/:application",
  changes,
  handle(async (req, res, db, actor) => {
    const application = Number(req.params.application),
      { decision, role = "player" } = req.body ?? {};
    if (
      !id(application) ||
      !["invite", "decline", "withdraw"].includes(decision) ||
      !["player", "coach", "sub"].includes(role)
    )
      return invalid(res);
    const accessible = `SELECT r.id,r.team_id,r.account_id FROM roster_applications r
   JOIN recruitment_listings l ON l.id=r.listing_id
   JOIN team_memberships m ON m.team_id=r.team_id
   WHERE r.id=$1 AND r.status='pending' AND m.account_id=$2 AND m.role IN ('admin','manager')
   FOR UPDATE OF r FOR SHARE OF m,l`;
    let result;
    if (decision === "withdraw") {
      result = await db.query(
        "UPDATE roster_applications SET status='withdrawn' WHERE id=$1 AND account_id=$2 AND status='pending'",
        [application, actor],
      );
    } else if (decision === "decline") {
      result = await db.query(
        `WITH eligible AS (${accessible}) UPDATE roster_applications SET status='declined' WHERE id IN (SELECT id FROM eligible)`,
        [application, actor],
      );
    } else {
      result = await db.query(
        `WITH eligible AS (${accessible}) INSERT INTO team_invitations(team_id,invited_account_id,invited_by_account_id,role)
     SELECT team_id,account_id,$2,$3::team_role FROM eligible e
     WHERE NOT EXISTS(SELECT FROM team_memberships m WHERE m.team_id=e.team_id AND m.account_id=e.account_id)`,
        [application, actor, role],
      );
    }
    if (!result.rowCount)
      return res.status(409).json({
        message:
          "This application is no longer pending or you don’t have permission to change it.",
      });
    res.json({ ok: true });
  }),
);
export default router;
