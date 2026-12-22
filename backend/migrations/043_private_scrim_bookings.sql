-- Keep actual bookings private at every stage. Marketplace openings use a
-- separate listing policy so organizers can still find teams.
CREATE OR REPLACE FUNCTION scrim_visible(s scrims, viewer_id int)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT FROM scrim_participants sp JOIN team_memberships tm USING(team_id)
   WHERE sp.scrim_id=s.id AND tm.account_id=viewer_id
 )
$$;
