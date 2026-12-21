-- A destination owns its pending deliveries. Disconnecting deletes both.
CREATE TABLE IF NOT EXISTS discord_connections (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id int NOT NULL REFERENCES teams ON DELETE CASCADE,
  audience text NOT NULL CHECK (audience IN ('schedule', 'managers')),
  guild_id text NOT NULL,
  channel_id text NOT NULL,
  name text NOT NULL,
  encrypted_url text NOT NULL,
  events text[] NOT NULL,
  reminders int[] NOT NULL,
  paused boolean NOT NULL DEFAULT false,
  last_error text,
  last_sent_at timestamptz,
  UNIQUE(team_id, audience),
  UNIQUE(team_id, channel_id)
);

CREATE TABLE IF NOT EXISTS discord_jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  connection_id int NOT NULL REFERENCES discord_connections ON DELETE CASCADE,
  kind text NOT NULL,
  scrim_id int REFERENCES scrims ON DELETE CASCADE,
  application_id int REFERENCES scrim_applications ON DELETE CASCADE,
  offer_id int REFERENCES practice_offers ON DELETE CASCADE,
  expected_start timestamp,
  previous_start timestamp,
  lead_minutes int,
  due_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  attempts int NOT NULL DEFAULT 0,
  done boolean NOT NULL DEFAULT false,
  UNIQUE(connection_id, scrim_id, expected_start, lead_minutes)
);
CREATE INDEX IF NOT EXISTS discord_pending_channel ON discord_jobs(connection_id,id) WHERE NOT done;
CREATE INDEX IF NOT EXISTS discord_ready ON discord_jobs(due_at, id) WHERE NOT done;

-- Never replay a previous channel's backlog when replacing a webhook.
CREATE OR REPLACE FUNCTION discard_discord_backlog() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM discord_jobs WHERE connection_id=OLD.id AND NOT done;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS discord_replaced ON discord_connections;
CREATE TRIGGER discord_replaced AFTER UPDATE OF encrypted_url ON discord_connections
FOR EACH ROW EXECUTE FUNCTION discard_discord_backlog();

-- Record only references, in the same transaction as the underlying decision.
CREATE OR REPLACE FUNCTION queue_discord_scrim() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  event text;
BEGIN
  IF NEW.status='pending' AND (TG_OP='INSERT' OR
      (OLD.team1_id,OLD.team2_id,OLD.scheduled_at,OLD.duration) IS DISTINCT FROM
      (NEW.team1_id,NEW.team2_id,NEW.scheduled_at,NEW.duration)) THEN
    event := 'invitation';
  ELSIF NEW.status='confirmed' AND (TG_OP='INSERT' OR OLD.status='pending') THEN
    event := 'confirmed';
  ELSIF OLD.status='confirmed' AND NEW.status='canceled' THEN
    event := 'canceled';
  ELSIF OLD.status='confirmed' AND NEW.status='confirmed'
    AND (OLD.scheduled_at,OLD.duration,OLD.format) IS DISTINCT FROM
        (NEW.scheduled_at,NEW.duration,NEW.format) THEN
    event := 'changed';
  ELSE
    RETURN NEW;
  END IF;

  -- Keep a single current revision for rapid edits to the same booking.
  IF TG_OP='UPDATE' THEN
    UPDATE discord_jobs SET done=true WHERE scrim_id=NEW.id AND NOT done
      AND kind IN ('invitation','changed');
  END IF;
  INSERT INTO discord_jobs(connection_id,kind,scrim_id,expected_start,previous_start)
  SELECT c.id,event,NEW.id,NEW.scheduled_at,
    CASE WHEN event='changed' THEN OLD.scheduled_at END
  FROM scrim_participants p JOIN discord_connections c USING(team_id)
  WHERE p.scrim_id=NEW.id AND NOT c.paused AND event=ANY(c.events)
    AND (event<>'invitation' OR p.team_id<>coalesce(NEW.requested_by_team_id,NEW.team1_id));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS discord_scrim ON scrims;
CREATE TRIGGER discord_scrim AFTER INSERT OR UPDATE ON scrims
FOR EACH ROW EXECUTE FUNCTION queue_discord_scrim();

CREATE OR REPLACE FUNCTION queue_discord_guest() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO discord_jobs(connection_id,kind,scrim_id,expected_start)
  SELECT c.id,'confirmed',s.id,s.scheduled_at
  FROM discord_connections c JOIN scrims s ON s.id=NEW.scrim_id
  WHERE c.team_id=NEW.team_id AND NOT c.paused AND 'confirmed'=ANY(c.events);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS discord_guest ON scrim_guests;
CREATE TRIGGER discord_guest AFTER INSERT ON scrim_guests
FOR EACH ROW EXECUTE FUNCTION queue_discord_guest();

CREATE OR REPLACE FUNCTION queue_discord_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'pending' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='practice_offers' THEN
    INSERT INTO discord_jobs(connection_id,kind,offer_id)
    SELECT id,'offer',NEW.id FROM discord_connections
    WHERE team_id=ANY(NEW.participants) AND team_id<>NEW.proposer
      AND NOT paused AND 'offer'=ANY(events);
  ELSE
    INSERT INTO discord_jobs(connection_id,kind,application_id)
    SELECT c.id,'application',NEW.id FROM scrim_posts p
    JOIN discord_connections c ON c.team_id=p.host_team_id
    WHERE p.id=NEW.scrim_post_id AND NOT c.paused AND 'application'=ANY(c.events);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS discord_application ON scrim_applications;
CREATE TRIGGER discord_application AFTER INSERT ON scrim_applications
FOR EACH ROW EXECUTE FUNCTION queue_discord_review();
DROP TRIGGER IF EXISTS discord_offer ON practice_offers;
CREATE TRIGGER discord_offer AFTER INSERT ON practice_offers
FOR EACH ROW EXECUTE FUNCTION queue_discord_review();
