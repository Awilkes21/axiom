import { hasMembershipOnTeam, hasTeamManagementAccess } from "../services/permissions.service.js";
import { publishRealtimeEvent } from "../services/realtime.service.js";

const profileSql = `SELECT t.id,t.title_id AS "titleId",t.name,t.visibility,practice_format(t) AS format,
 ti.competitive_levels AS levels, coalesce(p.region,'') AS region,coalesce(p.languages,'{}') AS languages,
 coalesce(p.servers,'{}') AS servers,coalesce(p.level,'') AS level,coalesce(p.league,'') AS league,
 coalesce(p.objectives,'') AS objectives,coalesce(p.preferences,'') AS preferences,
 coalesce(p.formats,'{}') AS formats,coalesce(p.share_history,false) AS "shareHistory",
 coalesce(p.share_windows,false) AS "shareWindows", v.reviews, metrics.reliability
 FROM teams t JOIN titles ti ON ti.id=t.title_id LEFT JOIN team_profiles p ON p.team_id=t.id
 LEFT JOIN opponent_reviews v ON v.opponent_id=t.id AND v.title_id=t.title_id
 LEFT JOIN team_reliability metrics ON metrics.team_id=t.id`;

export async function teamProfile(req, res) {
  const id = Number(req.params.id),
    db = req.app.locals.pool;
  if (!Number.isInteger(id)) return res.status(400).json({ message: "Choose a team." });
  const team = (await db.query(profileSql + " WHERE t.id=$1", [id])).rows[0];
  if (
    !team ||
    (team.visibility === "private" && !(await hasMembershipOnTeam(db, req.auth.accountId, id)))
  )
    return res.status(404).json({ message: "Team unavailable." });
  if (req.method === "PUT") {
    if (!(await hasTeamManagementAccess(db, req.auth.accountId, id)))
      return res.status(403).json({ message: "Only managers can edit the competitive profile." });
    const {
      region,
      languages,
      servers,
      level,
      league,
      objectives,
      preferences,
      formats,
      shareHistory,
      shareWindows,
    } = req.body ?? {};
    const valid = (s, max) => typeof s === "string" && s.length <= max;
    const tags = (a) =>
      Array.isArray(a) && a.length <= 15 && a.every((s) => valid(s, 60) && s.trim());
    if (
      !valid(region, 60) ||
      !tags(languages) ||
      !tags(servers) ||
      !valid(league, 100) ||
      !valid(objectives, 300) ||
      !valid(preferences, 300) ||
      (level !== "" && !team.levels.includes(level)) ||
      typeof shareHistory !== "boolean" ||
      typeof shareWindows !== "boolean" ||
      !Array.isArray(formats) ||
      !formats.every(Number.isInteger)
    )
      return res.status(400).json({
        message: "Check level, preferences and lists (up to 15 entries of 60 characters).",
      });
    const clean = (a) => [...new Set(a.map((s) => s.trim()))];
    const result = await db.query(
      `INSERT INTO team_profiles(team_id,region,languages,servers,level,league,objectives,preferences,formats,share_history,share_windows)
  SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11 WHERE (SELECT count(*) FROM title_formats WHERE title_id=$12 AND id=ANY($9::int[]))=cardinality($9)
  ON CONFLICT(team_id) DO UPDATE SET region=excluded.region,languages=excluded.languages,servers=excluded.servers,
   level=excluded.level,league=excluded.league,objectives=excluded.objectives,preferences=excluded.preferences,
   formats=excluded.formats,share_history=excluded.share_history,share_windows=excluded.share_windows`,
      [
        id,
        region.trim(),
        clean(languages),
        clean(servers),
        level,
        league.trim(),
        objectives.trim(),
        preferences.trim(),
        formats,
        shareHistory,
        shareWindows,
        team.titleId,
      ],
    );
    if (!result.rowCount)
      return res.status(400).json({ message: "Choose formats for this game." });
    await publishRealtimeEvent({ type: "lineup:updated", teamId: id });
    return res.json({ saved: true });
  }
  // Both sides must consent. Suppress an entire lobby if even one team opts out.
  const history =
    team.shareHistory && team.visibility === "public"
      ? (
          await db.query(
            `
   SELECT s.id,s.scheduled_at AS "scheduledAt", s.format,
   array_agg(t.name ORDER BY t.name) FILTER(WHERE t.id<>$1) AS opponents
   FROM scrims s JOIN scrim_participants a ON a.scrim_id=s.id
   JOIN teams t ON t.id=a.team_id LEFT JOIN team_profiles p ON p.team_id=t.id
   WHERE s.status='confirmed' AND s.scheduled_at+s.duration<=now() AT TIME ZONE 'UTC'
   AND EXISTS(SELECT FROM scrim_participants v WHERE v.scrim_id=s.id AND v.team_id=$1)
   GROUP BY s.id HAVING bool_and(t.visibility='public' AND p.share_history IS TRUE)
   ORDER BY s.scheduled_at DESC LIMIT 8`,
            [id],
          )
        ).rows
      : [];
  return res.json({ team, history });
}

export async function partner(req, res) {
  const id = Number(req.params.id),
    other = Number(req.params.other),
    db = req.app.locals.pool;
  if (!Number.isInteger(id) || !Number.isInteger(other) || id === other)
    return res.status(400).json({ message: "Choose another team." });
  if (!(await hasTeamManagementAccess(db, req.auth.accountId, id)))
    return res.status(403).json({ message: "Only managers can edit favorites." });
  if (req.method === "DELETE") {
    await db.query("DELETE FROM practice_partners WHERE team_id=$1 AND partner_id=$2", [
      id,
      other,
    ]);
  } else {
    const result = await db.query(
      `INSERT INTO practice_partners SELECT a.id,b.id FROM teams a JOIN teams b USING(title_id)
    WHERE a.id=$1 AND b.id=$2 AND b.visibility='public'
    AND NOT EXISTS (SELECT FROM team_memberships WHERE team_id=b.id AND account_id=$3)
    ON CONFLICT(team_id,partner_id) DO UPDATE SET partner_id=excluded.partner_id`,
      [id, other, req.auth.accountId],
    );
    if (!result.rowCount)
      return res.status(400).json({ message: "Choose a public team in your game." });
  }
  await publishRealtimeEvent({ type: "lineup:updated", teamId: id });
  return res.json({ favorite: req.method !== "DELETE" });
}

const step = 1800000;
// Only send derived windows to the browser. Check player identity throughout
// the block, since different players may cover adjacent half-hours.
function coverage(rows, bookings) {
  const hours = new Map(rows.map((r) => [+r.slot, new Set(r.players)]));
  return (time, duration, size) => {
    if (bookings.some((r) => +r.start < time + duration && +r.end > time)) return false;
    const players = hours.get(time);
    if (!players || players.size < size) return false;
    let count = 0;
    player: for (const player of players) {
      for (let t = time + step; t < time + duration; t += step)
        if (!hours.get(t)?.has(player)) continue player;
      if (++count >= size) return true;
    }
    return false;
  };
}

export async function discover(req, res) {
  const id = Number(req.params.id),
    db = req.app.locals.pool;
  const from = Math.max(Date.now(), Date.parse(req.query.start ?? new Date().toISOString()));
  if (!Number.isInteger(id) || !Number.isFinite(from))
    return res.status(400).json({ message: "Choose a team and start date." });
  if (!(await hasMembershipOnTeam(db, req.auth.accountId, id)))
    return res.status(403).json({ message: "Only members can view team recommendations." });
  const end = from + 14 * 86400000;
  const { rows } = await db.query(
    `WITH profiles AS (${profileSql}
    WHERE t.title_id=(SELECT title_id FROM teams WHERE id=$1)
      AND (t.id=$1 OR (t.visibility='public' AND NOT EXISTS(SELECT FROM team_memberships m WHERE m.team_id=t.id AND m.account_id=$2))))
    SELECT p.*, f.team_id IS NOT NULL AS favorite, coalesce(h.total,0) AS history
    FROM profiles p LEFT JOIN practice_partners f ON f.team_id=$1 AND f.partner_id=p.id
    LEFT JOIN (SELECT b.team_id,count(*)::int AS total FROM scrim_participants a
      JOIN scrim_participants b USING(scrim_id) JOIN scrims s ON s.id=a.scrim_id
      WHERE a.team_id=$1 AND b.team_id<>$1 AND s.status='confirmed'
       AND s.scheduled_at+s.duration<=now() AT TIME ZONE 'UTC' GROUP BY b.team_id) h ON h.team_id=p.id
    ORDER BY p.name`,
    [id, req.auth.accountId],
  );
  const mine = rows.find((t) => t.id === id);
  const others = rows.filter((t) => t.id !== id);
  const visible = rows.filter((t) => t.id === id || t.shareWindows).map((t) => t.id);
  const params = [visible, new Date(from).toISOString(), new Date(end).toISOString()];
  const hours = (
    await db.query(
      `SELECT t.id,a.slot_start AS slot,array_agg(a.account_id) AS players
 FROM unnest($1::int[]) t(id) CROSS JOIN LATERAL roster_answers(t.id,$2,$3) a
 JOIN team_memberships m ON m.team_id=t.id AND m.account_id=a.account_id
 WHERE a.available AND (m.lineup_role IN ('starter','sub') OR (m.lineup_role IS NULL AND m.role IN ('player','sub')))
 GROUP BY t.id,a.slot_start ORDER BY a.slot_start`,
      params,
    )
  ).rows;
  const busy = (
    await db.query(
      `SELECT p.team_id AS id,s.scheduled_at AS start,s.scheduled_at+s.duration AS end
 FROM scrim_participants p JOIN scrims s ON s.id=p.scrim_id
 WHERE p.team_id=ANY($1::int[]) AND s.status='confirmed' AND s.scheduled_at<$3 AND s.scheduled_at+s.duration>$2`,
      params,
    )
  ).rows;
  // Don't suggest a second invitation for a time this pair is already
  // discussing. Other pending invitations remain soft conflicts.
  const invitations = (
    await db.query(
      `SELECT CASE WHEN team1_id=$1 THEN team2_id ELSE team1_id END AS id,
  scheduled_at AS start,scheduled_at+duration AS end FROM scrims
  WHERE status='pending' AND $1 IN (team1_id,team2_id)
    AND scheduled_at<$3 AND scheduled_at+duration>$2`,
      [id, params[1], params[2]],
    )
  ).rows;
  const posts = (
    await db.query(
      `SELECT host_team_id AS id,id AS post,starts_at,ends_at,format
 FROM scrim_posts WHERE host_team_id=ANY($1::int[]) AND status='open' AND starts_at>=$2 AND ends_at<=$3`,
      params,
    )
  ).rows;
  const index = (rows) => {
    const groups = new Map();
    for (const row of rows) {
      if (!groups.has(row.id)) groups.set(row.id, []);
      groups.get(row.id).push(row);
    }
    return groups;
  };
  const byTeam = index(hours),
    bookings = index(busy),
    openings = index(posts),
    outstanding = index(invitations);
  const checks = new Map(
    visible.map((t) => [t, coverage(byTeam.get(t) ?? [], bookings.get(t) ?? [])]),
  );
  const duration = mine.format.durationMinutes * 60000;
  const available = hours.filter(
    (r) => r.id === id && checks.get(id)(+r.slot, duration, mine.format.lineupSize),
  );
  for (const other of others) {
    const check = checks.get(other.id);
    other.windows = [];
    other.readyPosts = [];
    if (!check) continue;
    other.readyPosts = (openings.get(other.id) ?? [])
      .filter(
        (p) =>
          check(+p.starts_at, p.ends_at - p.starts_at, p.format.lineupSize) &&
          checks.get(id)(+p.starts_at, p.ends_at - p.starts_at, p.format.lineupSize),
      )
      .map((p) => p.post);
    const pending = outstanding.get(other.id) ?? [];
    let next = 0;
    for (const { slot } of available) {
      if (
        +slot < next ||
        pending.some((r) => +r.start < +slot + duration && +r.end > +slot) ||
        !check(+slot, duration, mine.format.lineupSize)
      )
        continue;
      other.windows.push(slot);
      next = +slot + duration;
    }
  }
  // Offer unclaimed blocks only. Confirmed bookings were removed by coverage().
  const reserved = [
    ...invitations,
    ...(openings.get(id) ?? []).map((p) => ({ start: p.starts_at, end: p.ends_at })),
  ];
  const openWindows = available
    .filter(({ slot }) => !reserved.some((r) => +r.start < +slot + duration && +r.end > +slot))
    .map(({ slot }) => slot);
  return res.json({ mine, teams: others, openWindows });
}
