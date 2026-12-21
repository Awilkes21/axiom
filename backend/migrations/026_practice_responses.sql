-- Explicit rows are exceptions to the weekly template. A null answer clears
-- the response at that instant without converting it to an explicit refusal.
ALTER TABLE team_availability ADD COLUMN IF NOT EXISTS available boolean DEFAULT true;
CREATE TABLE IF NOT EXISTS weekly_availability (
  team_id int NOT NULL,
  account_id int NOT NULL,
  time_zone text NOT NULL,
  starts_at timestamp NOT NULL,
  answers jsonb NOT NULL CHECK (jsonb_typeof(answers)='object'),
  PRIMARY KEY(team_id,account_id),
  FOREIGN KEY(account_id,team_id) REFERENCES team_memberships(account_id,team_id) ON DELETE CASCADE
);
-- UTC instants are displayed as local wall times in the author's chosen zone.
CREATE OR REPLACE FUNCTION week_key(slot timestamp, zone_name text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT to_char(slot AT TIME ZONE 'UTC' AT TIME ZONE zone_name,'ID-HH24:MI')
$$;
CREATE OR REPLACE FUNCTION roster_answers(team int, first_at timestamp, last_at timestamp)
RETURNS TABLE (slot_start timestamp, account_id int, available boolean) LANGUAGE sql STABLE AS $$
  WITH usual AS (
    SELECT s AS slot_start, w.account_id, (w.answers ->> week_key(s,w.time_zone))::boolean AS available
    FROM weekly_availability w CROSS JOIN generate_series(
      to_timestamp(ceil(extract(epoch FROM first_at)/1800)*1800) AT TIME ZONE 'UTC',
      last_at, interval '30 minutes') AS s
    WHERE w.team_id=team AND s>=w.starts_at AND s<last_at
  ), exceptions AS (
    SELECT a.slot_start,a.account_id,a.available
    FROM team_availability a JOIN team_memberships m USING(team_id,account_id)
    WHERE a.team_id=team AND a.slot_start>=first_at AND a.slot_start<last_at
  )
  SELECT coalesce(e.slot_start,u.slot_start),coalesce(e.account_id,u.account_id),
         CASE WHEN e.account_id IS NULL THEN u.available ELSE e.available END
  FROM usual u FULL JOIN exceptions e USING(slot_start,account_id)
$$;
