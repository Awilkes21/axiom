-- Each revision is immutable. Keep the original booking in force until
-- every participant approves the same terms.
CREATE TABLE IF NOT EXISTS practice_offers (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proposer int NOT NULL REFERENCES teams ON DELETE CASCADE,
  participants int[] NOT NULL,
  approvals int[] NOT NULL,
  refs text[] NOT NULL,
  changes jsonb NOT NULL,
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','declined','withdrawn','superseded')),
  previous_id int REFERENCES practice_offers ON DELETE SET NULL,
  expires_at timestamp NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS offer_participants ON practice_offers USING gin(participants);
CREATE INDEX IF NOT EXISTS active_offer_refs ON practice_offers USING gin(refs) WHERE status='pending';

-- A legacy endpoint may still cancel or decline a request. Never let a
-- response to the original terms silently accept a live counteroffer.
CREATE OR REPLACE FUNCTION invalidate_offers() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ref text := TG_TABLE_NAME || ':' || OLD.id;
BEGIN
  IF TG_OP='UPDATE' AND (
      (TG_TABLE_NAME='scrims' AND OLD.status='pending' AND NEW.status='confirmed')
      OR (TG_TABLE_NAME='scrim_applications' AND NEW.status='accepted')
  ) AND EXISTS(SELECT FROM practice_offers WHERE refs @> ARRAY[ref] AND status='pending'
    AND expires_at>now() AT TIME ZONE 'UTC') THEN
    RAISE EXCEPTION 'Review the current offer first.' USING ERRCODE='P1201';
  END IF;
  UPDATE practice_offers SET status='superseded'
    WHERE refs @> ARRAY[ref] AND status='pending';
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

-- A new booking against an opening (including a partial lobby) changes
-- who must approve any previously proposed terms.
CREATE OR REPLACE FUNCTION invalidate_opening_offers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.post_id IS NOT NULL THEN
   UPDATE practice_offers SET status='superseded'
     WHERE status='pending' AND refs @> ARRAY['scrim_posts:'||NEW.post_id];
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS invalidate_opening_offers ON scrims;
CREATE TRIGGER invalidate_opening_offers AFTER INSERT ON scrims
FOR EACH ROW EXECUTE FUNCTION invalidate_opening_offers();
DO $$ DECLARE source text;
BEGIN
  FOREACH source IN ARRAY ARRAY['scrims','scrim_posts','scrim_applications'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS invalidate_offers ON %I',source);
    EXECUTE format('CREATE TRIGGER invalidate_offers BEFORE UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION invalidate_offers()',source);
  END LOOP;
END $$;
