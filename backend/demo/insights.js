// Only the practice database has this marker. Never recreate a log someone removed.
export async function seedInsights(db) {
  await db.query(
    "ALTER TABLE axiom_demo_seed ADD COLUMN IF NOT EXISTS insights boolean NOT NULL DEFAULT false",
  );
  const {
    rows: [state],
  } = await db.query(
    "UPDATE axiom_demo_seed SET insights=true WHERE id=1 AND NOT insights RETURNING clubs",
  );
  if (!state) return;
  const [home, ...rivals] = state.clubs[0];

  // Keep fixtures away from changed lineups, live integrations and occupied times.
  async function book(a, b, days) {
    const {
      rows: [booking],
    } = await db.query(
      `WITH slot AS (
         SELECT (now() AT TIME ZONE 'UTC')::date + time '22:00' - make_interval(days=>$3) AS start
       )
       INSERT INTO scrims(team1_id,team2_id,requested_by_team_id,scheduled_at,status)
       SELECT $1,$2,$1,start,'confirmed' FROM slot
       WHERE EXISTS(SELECT FROM teams a JOIN teams b USING(title_id) WHERE a.id=$1 AND b.id=$2 AND a.title_id=$4)
         AND EXISTS(SELECT FROM team_memberships WHERE team_id=$1 AND account_id=$5 AND role IN ('admin','manager'))
         AND EXISTS(SELECT FROM team_memberships WHERE team_id=$2 AND account_id=$6 AND role IN ('admin','manager'))
         AND NOT EXISTS(SELECT FROM discord_connections WHERE team_id IN ($1,$2))
         AND NOT team_is_booked($1,start,start+interval '2 hours')
         AND NOT team_is_booked($2,start,start+interval '2 hours')
       RETURNING id`,
      [a.id, b.id, days, a.title, a.lead, b.lead],
    );
    return booking?.id;
  }
  async function review(id, a, b, note) {
    await db.query(
      `INSERT INTO scrim_reviews(scrim_id,reviewer_id,opponent_id,title_id,author_id,recommend,punctual,communication,note)
       VALUES ($1,$2,$3,$4,$5,true,true,true,$6)`,
      [id, a.id, b.id, a.title, a.lead, note],
    );
  }
  const days = [
    1, 3, 4, 6, 10, 11, 13, 14, 17, 19, 22, 26, 29, 30, 34, 37, 41, 44, 51, 54, 66, 84, 98, 120,
    160,
  ];
  const results = ["played", "win", "loss", "win", "draw", "played", "win", "loss"];
  for (const [i, ago] of days.entries()) {
    const rival = rivals[[0, 0, 2, 3, 1, 4, 5, 2][i % 8]];
    const id = await book(home, rival, ago);
    if (!id || i === 0) continue;
    if (i === 4 || i === 15) {
      await db.query("UPDATE scrims SET status='canceled' WHERE id=$1", [id]);
      continue;
    }
    const outcome = i === 7 ? "missed" : results[i % 8];
    const score = { win: "2–1", loss: "0–2", draw: "1–1" }[outcome] ?? "";
    const note =
      i === 1
        ? "Early calls improved our rotations. Repeat the last two setups on Thursday."
        : i === 2
          ? "Review the first five rounds together before the next block."
          : "";
    await db.query(
      `INSERT INTO practice_logs(team_id,scrim_id,outcome,minutes,score,note) VALUES ($1,$2,$3,$4,$5,$6)`,
      [home.id, id, outcome, outcome === "missed" ? null : [75, 90, 60, 105][i % 4], score, note],
    );
    if (i === 1) await review(id, home, rival, "Ready early and happy to run extra rounds.");
  }
  for (const i of [2, 3]) {
    const id = await book(rivals[i], rivals[0], i + 70);
    if (id) await review(id, rivals[i], rivals[0], "");
  }
}
