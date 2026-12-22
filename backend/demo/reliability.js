// Synthetic scheduling events in the opt-in demo only. Keep the preview useful
// without estimating reply dates or cancellation actors for legacy records.
export async function seedReliability(db) {
  await db.query(
    "ALTER TABLE axiom_demo_seed ADD COLUMN IF NOT EXISTS reliability boolean NOT NULL DEFAULT false",
  );
  const {
    rows: [state],
  } = await db.query(
    "UPDATE axiom_demo_seed SET reliability=true WHERE id=1 AND NOT reliability RETURNING clubs",
  );
  if (!state) return;
  const clubs = state.clubs[0];
  for (const [index, team] of clubs.slice(0, 3).entries()) {
    for (const [i, minutes] of [12, 45, 22, 35, 130, 64, 10, 18].entries()) {
      const other = clubs[3 + (i % 4)];
      const {
        rows: [invitation],
      } = await db.query(
        `WITH slot AS (SELECT (now() AT TIME ZONE 'UTC')::date + time '19:00' - make_interval(days=>$3) AS start)
        INSERT INTO scrims(team1_id,team2_id,requested_by_team_id,scheduled_at,status)
        SELECT $1,$2,$1,start,'pending' FROM slot
        WHERE EXISTS(SELECT FROM teams a JOIN teams b USING(title_id) WHERE a.id=$1 AND b.id=$2 AND a.title_id=$4)
          AND NOT EXISTS(SELECT FROM discord_connections WHERE team_id IN ($1,$2))
          AND NOT team_is_booked($1,start,start+interval '2 hours')
          AND NOT team_is_booked($2,start,start+interval '2 hours')
        RETURNING id`,
        [other.id, team.id, 56 + index * 9 + i, team.title],
      );
      if (!invitation) continue;
      const id = invitation.id;
      await db.query(
        "UPDATE practice_requests SET received_at=starts_at-interval '1 day' WHERE scrim_id=$1",
        [id],
      );
      if (i < index) continue;
      await db.query("UPDATE scrims SET status='confirmed' WHERE id=$1", [id]);
      await db.query(
        "UPDATE practice_requests SET replied_at=received_at+make_interval(mins=>$2) WHERE scrim_id=$1",
        [id, minutes * (1 + index)],
      );
      if (i === 5 && index !== 1) {
        await db.query("UPDATE scrims SET status='canceled' WHERE id=$1", [id]);
        await db.query(
          "UPDATE practice_commitments SET canceled=true WHERE scrim_id=$1 AND team_id=$2",
          [id, team.id],
        );
      }
    }
  }
}
