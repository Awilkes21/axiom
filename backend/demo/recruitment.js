// Opt-in demo data only. Mark it once so removing a profile or declining an
// application in the preview sticks when the practice schedule is refreshed.
export async function seedRecruitment(db) {
  await db.query(
    "ALTER TABLE axiom_demo_seed ADD COLUMN IF NOT EXISTS recruitment boolean NOT NULL DEFAULT false",
  );
  const {
    rows: [state],
  } = await db.query(
    "UPDATE axiom_demo_seed SET recruitment=true WHERE id=1 AND NOT recruitment RETURNING clubs",
  );
  if (!state) return;
  const schedules = [
    "Tue & Thu, 8–10 PM ET",
    "Weekends after 3 PM PT",
    "Mon, Wed & Fri evenings CT",
    "Sun & Wed, 7–10 PM ET",
  ];
  const needs = [
    "We’re building a regular lineup for the next split. Join us for a two-map trial and a short review with our coach.",
    "Looking for a sixth player for league nights. We rotate during practice and share match footage after each block.",
    "Our core has played together for two seasons. We want someone comfortable making calls and reviewing close rounds.",
    "We have a spot in our weekend group. Bring a replay we can review together before the first session.",
  ];
  const experience = [
    "Two seasons in a regional league. I’m looking for a consistent team that reviews games together.",
    "Former captain of a university squad. Happy to call or play a supporting role.",
    "Played in weekly cups and helped lead our last playoff run. Available for a trial this weekend.",
    "Returning after a season off. Looking for a starting spot with regular practice.",
  ];
  for (const [g, clubs] of state.clubs.entries()) {
    const {
      rows: [game],
    } = await db.query("SELECT positions FROM titles WHERE id=$1", [clubs[0].title]);
    if (!game) continue;
    for (let i = 0; i < 4; i++) {
      const role = game.positions?.[(i + g) % game.positions.length] || "Flex";
      const region = ["NA East", "NA West", "NA Central", "NA East"][i];
      const common = [
        role,
        region,
        ["Advanced", "Intermediate", "Elite", "Open"][i],
        schedules[i],
      ];
      const {
        rows: [post],
      } = await db.query(
        `INSERT INTO recruitment_listings(team_id,title_id,roles,region,level,schedule,description,updated_at)
    SELECT id,title_id,$2,$3,$4,$5,$6,now()-$7::int*interval '1 hour' FROM teams
    WHERE id=$1 AND visibility='public' AND title_id=$8 ON CONFLICT DO NOTHING RETURNING id`,
        [clubs[i].id, ...common, needs[(i + g) % 4], g + i * 6, clubs[i].title],
      );
      const {
        rows: [person],
      } = await db.query(
        `INSERT INTO recruitment_listings(account_id,title_id,roles,region,level,schedule,description,updated_at)
     SELECT a.id,$2,$3,$4,$5,$6,$7,now()-$8::int*interval '1 hour' FROM accounts a JOIN team_memberships m ON m.account_id=a.id
     WHERE m.team_id=$1 AND m.role='player' AND a.email LIKE '%@axiom.test' ORDER BY m.id LIMIT 1
     ON CONFLICT DO NOTHING RETURNING account_id`,
        [clubs[i + 3].id, clubs[i].title, ...common, experience[(g + i) % 4], g + i * 6],
      );
      if (g === 0 && i === 0 && person && post) {
        await db.query(
          `INSERT INTO roster_applications(listing_id,team_id,title_id,team_name,account_id,note)
       SELECT $1,id,title_id,name,$3,'I can make both sessions. Could we try a block next Tuesday?' FROM teams WHERE id=$2`,
          [post.id, clubs[i].id, person.account_id],
        );
      }
    }
  }
}
