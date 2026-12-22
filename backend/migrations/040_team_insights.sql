-- Each side owns an independent log. No shared outcome, game API or public projection.
CREATE TABLE practice_logs (
  team_id int NOT NULL REFERENCES teams ON DELETE CASCADE,
  scrim_id int NOT NULL REFERENCES scrims ON DELETE CASCADE,
  outcome text NOT NULL CHECK (outcome IN ('played','win','draw','loss','placement','missed','notes')),
  placement integer CHECK (placement > 0),
  minutes integer CHECK (minutes BETWEEN 1 AND 1440),
  score varchar(60) NOT NULL DEFAULT '',
  note varchar(2000) NOT NULL DEFAULT '',
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY(team_id,scrim_id),
  CHECK ((outcome='placement')=(placement IS NOT NULL)),
  CHECK (outcome NOT IN ('missed','notes') OR (minutes IS NULL AND score='')),
  CHECK (outcome<>'notes' OR length(trim(note))>0)
);
CREATE INDEX practice_logs_scrim ON practice_logs(scrim_id);

-- Earlier cancellations can't reliably be distinguished from withdrawn invites.
-- Track confirmed -> canceled transitions from this migration forward.
ALTER TABLE scrims ADD COLUMN canceled_booking boolean NOT NULL DEFAULT false;
CREATE FUNCTION flag_booking_cancellation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.canceled_booking := NEW.status='canceled' AND (OLD.status='confirmed' OR OLD.canceled_booking);
  RETURN NEW;
END $$;
CREATE TRIGGER record_booking_cancellation BEFORE UPDATE OF status ON scrims
  FOR EACH ROW EXECUTE FUNCTION flag_booking_cancellation();
