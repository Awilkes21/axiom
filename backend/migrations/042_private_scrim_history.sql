-- Calendar and list endpoints share this policy, including multi-team lobbies.
-- Only participating teams can see a booking once it starts.
CREATE OR REPLACE FUNCTION scrim_visible(s scrims, viewer_id int)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT FROM scrim_participants sp JOIN team_memberships tm USING(team_id)
   WHERE sp.scrim_id=s.id AND tm.account_id=viewer_id
 ) OR (
   s.status='confirmed' AND s.scheduled_at>now() AT TIME ZONE 'UTC'
   AND NOT EXISTS (
     SELECT FROM scrim_participants sp JOIN teams t ON t.id=sp.team_id
     WHERE sp.scrim_id=s.id AND t.visibility<>'public'
   )
 )
$$;

CREATE OR REPLACE FUNCTION reset_discovery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.title_id<>NEW.title_id THEN
    UPDATE team_profiles SET level='',league='',formats='{}',share_windows=false
    WHERE team_id=NEW.id;
    DELETE FROM practice_partners WHERE team_id=NEW.id OR partner_id=NEW.id;
  END IF;
  RETURN NEW;
END $$;

-- Retire all prior opt-ins without deleting any scrims or profiles.
ALTER TABLE team_profiles DROP COLUMN share_history;
