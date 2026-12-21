-- The order defines proximity within a title. No cross-game level comparison.
ALTER TABLE titles ADD COLUMN IF NOT EXISTS competitive_levels text[] NOT NULL
  DEFAULT ARRAY['Open','Intermediate','Advanced','Elite','Professional'];

CREATE TABLE IF NOT EXISTS team_profiles (
  team_id int PRIMARY KEY REFERENCES teams ON DELETE CASCADE,
  region text NOT NULL DEFAULT '',
  languages text[] NOT NULL DEFAULT '{}',
  servers text[] NOT NULL DEFAULT '{}',
  level text NOT NULL DEFAULT '',
  league text NOT NULL DEFAULT '',
  objectives text NOT NULL DEFAULT '',
  preferences text NOT NULL DEFAULT '',
  formats int[] NOT NULL DEFAULT '{}',
  share_history boolean NOT NULL DEFAULT false,
  share_windows boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS practice_partners (
  team_id int REFERENCES teams ON DELETE CASCADE,
  partner_id int REFERENCES teams ON DELETE CASCADE,
  PRIMARY KEY (team_id,partner_id), CHECK (partner_id<>team_id)
);

-- A switch to a different title must not carry its levels or formats forward.
CREATE OR REPLACE FUNCTION reset_discovery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.title_id<>NEW.title_id THEN
    UPDATE team_profiles SET level='',league='',formats='{}',share_history=false,share_windows=false
    WHERE team_id=NEW.id;
    DELETE FROM practice_partners WHERE team_id=NEW.id OR partner_id=NEW.id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS discovery_title ON teams;
CREATE TRIGGER discovery_title AFTER UPDATE OF title_id ON teams
FOR EACH ROW EXECUTE FUNCTION reset_discovery();

-- Keep the public calendar and the older list endpoint consistent with
-- the history opt-in. Members always retain access to their own matches.
CREATE OR REPLACE FUNCTION scrim_visible(s scrims, viewer_id int)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT FROM scrim_participants sp JOIN team_memberships tm USING(team_id)
   WHERE sp.scrim_id=s.id AND tm.account_id=viewer_id
 ) OR NOT EXISTS (
   SELECT FROM scrim_participants sp JOIN teams t ON t.id=sp.team_id
   LEFT JOIN team_profiles p ON p.team_id=t.id
   WHERE sp.scrim_id=s.id AND (t.visibility='private' OR
     (s.scheduled_at+s.duration<=now() AT TIME ZONE 'UTC'
      AND (s.status<>'confirmed' OR p.share_history IS NOT TRUE)))
 )
$$;
