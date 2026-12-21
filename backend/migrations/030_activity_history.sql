-- Each submission keeps its ID and its original terms. Withdrawing or declining
-- releases the slot for a new application without changing the old decision.
CREATE UNIQUE INDEX IF NOT EXISTS current_scrim_application
  ON scrim_applications(scrim_post_id, requesting_team_id)
  WHERE status IN ('pending','accepted');
ALTER TABLE scrim_applications DROP CONSTRAINT IF EXISTS scrim_applications_scrim_post_id_requesting_team_id_key;
CREATE INDEX IF NOT EXISTS applications_by_team ON scrim_applications(requesting_team_id);
ALTER TABLE scrims ADD COLUMN IF NOT EXISTS invite_declined boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS application_terms (
  application_id int PRIMARY KEY REFERENCES scrim_applications ON DELETE CASCADE,
  starts_at timestamp NOT NULL,
  ends_at timestamp NOT NULL,
  format jsonb NOT NULL
);
CREATE OR REPLACE FUNCTION snapshot_application() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO application_terms
  SELECT NEW.id,starts_at,ends_at,format FROM scrim_posts WHERE id=NEW.scrim_post_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS snapshot_application ON scrim_applications;
CREATE TRIGGER snapshot_application AFTER INSERT ON scrim_applications
FOR EACH ROW EXECUTE FUNCTION snapshot_application();

-- Earlier releases retained only the latest terms for an opening.
INSERT INTO application_terms
SELECT a.id,p.starts_at,p.ends_at,p.format
FROM scrim_applications a JOIN scrim_posts p ON p.id=a.scrim_post_id
ON CONFLICT DO NOTHING;

ALTER TABLE practice_offers ADD COLUMN IF NOT EXISTS resolved_at timestamp;
CREATE OR REPLACE FUNCTION record_offer_resolution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='pending' AND NEW.status<>'pending' THEN
    NEW.resolved_at=now() AT TIME ZONE 'UTC';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS record_offer_resolution ON practice_offers;
CREATE TRIGGER record_offer_resolution BEFORE UPDATE OF status ON practice_offers
FOR EACH ROW EXECUTE FUNCTION record_offer_resolution();
