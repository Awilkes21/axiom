-- Retain the original pair columns and API while exposing a normalized,
-- unlimited participant set for calendars and overlap checks.
CREATE TABLE IF NOT EXISTS scrim_guests (
  scrim_id int REFERENCES scrims ON DELETE CASCADE,
  team_id int REFERENCES teams ON DELETE CASCADE,
  PRIMARY KEY(scrim_id,team_id)
);
CREATE INDEX IF NOT EXISTS guest_schedule ON scrim_guests(team_id,scrim_id);
CREATE OR REPLACE VIEW scrim_participants AS
  SELECT id AS scrim_id,team1_id AS team_id FROM scrims
  UNION ALL SELECT id,team2_id FROM scrims
  UNION ALL SELECT scrim_id,team_id FROM scrim_guests;

CREATE OR REPLACE FUNCTION team_is_booked(team integer, first_at timestamp, last_at timestamp, skip_id integer DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM scrims s JOIN scrim_participants p ON p.scrim_id=s.id
    WHERE s.status='confirmed' AND s.id IS DISTINCT FROM skip_id AND p.team_id=team
      AND s.scheduled_at<last_at AND s.scheduled_at+s.duration>first_at
  )
$$;

CREATE OR REPLACE FUNCTION guard_scrim_time() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE participant int;
BEGIN
  IF NEW.status='canceled' THEN RETURN NEW; END IF;
  FOR participant IN SELECT NEW.team1_id UNION SELECT NEW.team2_id
     UNION SELECT g.team_id FROM scrim_guests g WHERE g.scrim_id=NEW.id ORDER BY 1
  LOOP
    PERFORM pg_advisory_xact_lock(417012,participant);
    IF team_is_booked(participant, NEW.scheduled_at, NEW.scheduled_at + NEW.duration, NEW.id) THEN
      RAISE EXCEPTION 'A team already has a confirmed scrim during this time.' USING ERRCODE='23P01';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION guard_guest() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event scrims;
BEGIN
  SELECT * INTO STRICT event FROM scrims WHERE id=NEW.scrim_id FOR UPDATE;
  IF event.status<>'confirmed' OR NEW.team_id IN(event.team1_id,event.team2_id)
    OR (SELECT count(*) FROM scrim_participants WHERE scrim_id=event.id) >= (event.format->>'teamCount')::int
    OR NOT EXISTS(SELECT 1 FROM teams a JOIN teams b USING(title_id) WHERE a.id=event.team1_id AND b.id=NEW.team_id)
  THEN RAISE EXCEPTION 'Invalid lobby participant.' USING ERRCODE='23514'; END IF;
  PERFORM pg_advisory_xact_lock(417012,NEW.team_id);
  IF team_is_booked(NEW.team_id,event.scheduled_at,event.scheduled_at+event.duration) THEN
    RAISE EXCEPTION 'A team already has a confirmed scrim during this time.' USING ERRCODE='23P01';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS check_guest_time ON scrim_guests;
CREATE TRIGGER check_guest_time BEFORE INSERT OR UPDATE ON scrim_guests FOR EACH ROW EXECUTE FUNCTION guard_guest();
