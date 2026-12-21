-- Scheduling is independent of who can manage the team. NULL follows the team role.
ALTER TABLE team_memberships ADD COLUMN IF NOT EXISTS lineup_role text
    CHECK (lineup_role IN ('starter', 'sub', 'staff'));

-- Older direct invites did not store an end. Recover the exact duration where
-- the original marketplace booking is known, otherwise use the old form default.
ALTER TABLE scrims ADD COLUMN IF NOT EXISTS duration interval CHECK (duration > interval '0');
UPDATE scrims s SET duration = p.ends_at - p.starts_at
FROM scrim_posts p JOIN scrim_applications a ON a.scrim_post_id = p.id
WHERE s.duration IS NULL AND a.status = 'accepted' AND p.host_team_id = s.team1_id
  AND a.requesting_team_id = s.team2_id AND s.scheduled_at = p.starts_at;
UPDATE scrims SET duration = interval '2 hours' WHERE duration IS NULL;
ALTER TABLE scrims ALTER COLUMN duration SET DEFAULT interval '2 hours',
                   ALTER COLUMN duration SET NOT NULL;

CREATE INDEX IF NOT EXISTS scrims_confirmed_home ON scrims(team1_id, scheduled_at) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS scrims_confirmed_away ON scrims(team2_id, scheduled_at) WHERE status = 'confirmed';

CREATE OR REPLACE FUNCTION team_is_booked(team integer, first_at timestamp, last_at timestamp, skip_id integer DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM scrims s
        WHERE s.status = 'confirmed' AND s.id IS DISTINCT FROM skip_id
          AND (s.team1_id = team OR s.team2_id = team)
          AND s.scheduled_at < last_at AND s.scheduled_at + s.duration > first_at
    );
$$;

-- Both confirmation routes, edits, and marketplace decisions use the same lock
-- order. Recheck after waiting so simultaneous requests cannot claim a team twice.
CREATE OR REPLACE FUNCTION guard_scrim_time() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'canceled' THEN RETURN NEW; END IF;
    PERFORM pg_advisory_xact_lock(417012, least(NEW.team1_id, NEW.team2_id));
    PERFORM pg_advisory_xact_lock(417012, greatest(NEW.team1_id, NEW.team2_id));
    IF team_is_booked(NEW.team1_id, NEW.scheduled_at, NEW.scheduled_at + NEW.duration, NEW.id)
       OR team_is_booked(NEW.team2_id, NEW.scheduled_at, NEW.scheduled_at + NEW.duration, NEW.id) THEN
        RAISE EXCEPTION 'A team already has a confirmed scrim during this time.'
          USING ERRCODE = '23P01';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS check_scrim_time ON scrims;
CREATE TRIGGER check_scrim_time BEFORE INSERT OR UPDATE OF team1_id, team2_id, scheduled_at, duration, status
ON scrims FOR EACH ROW EXECUTE FUNCTION guard_scrim_time();
