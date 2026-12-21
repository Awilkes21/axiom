// Add history only for the opt-in demo, never for user-created teams.
// Create the votes with their bookings so running this twice cannot restore
// a review that a demo manager has since changed or removed.
export async function seedFeedback(db) {
  const {
    rows: [state],
  } = await db.query("SELECT start_day::text AS start,clubs FROM axiom_demo_seed WHERE id=1");
  if (!state) return;
  const [host, ...others] = state.clubs[0];
  for (const i of [0, 2, 3]) {
    const guest = others[i];
    await db.query(
      `WITH slot AS (
 SELECT ($1::date - $2::int) + time '23:00' AS start
 ), practice AS (
 INSERT INTO scrims(team1_id,team2_id,requested_by_team_id,scheduled_at,status)
 SELECT $3,$4,$3,start,'confirmed' FROM slot
 WHERE start+interval '2 hours'< now() AT TIME ZONE 'UTC'
 AND EXISTS(SELECT FROM teams a JOIN teams b USING(title_id) WHERE a.id=$3 AND b.id=$4 AND a.title_id=$5)
 AND EXISTS(SELECT FROM team_memberships WHERE team_id=$4 AND account_id=$6 AND role IN ('admin','manager'))
 AND NOT team_is_booked($3,start,start+interval '2 hours')
 AND NOT team_is_booked($4,start,start+interval '2 hours')
 AND NOT EXISTS(SELECT FROM scrims WHERE team1_id=$3 AND team2_id=$4 AND scheduled_at=start)
 RETURNING id
 )
 INSERT INTO scrim_reviews(scrim_id,reviewer_id,opponent_id,title_id,author_id,recommend,punctual,communication)
 SELECT id,$4,$3,$5,$6,true,$7,true FROM practice`,
      [state.start, i + 5, host.id, guest.id, host.title, guest.lead, i !== 2],
    );
  }
}
