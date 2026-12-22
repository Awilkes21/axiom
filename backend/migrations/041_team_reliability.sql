-- Record the first scheduling response independently of subsequent edits and
-- decisions. Never reconstruct a reply from updated_at on a legacy booking.
CREATE TABLE practice_requests (
  team_id int NOT NULL REFERENCES teams ON DELETE CASCADE,
  sender_id int NOT NULL REFERENCES teams ON DELETE CASCADE,
  scrim_id int UNIQUE REFERENCES scrims ON DELETE CASCADE,
  application_id int UNIQUE REFERENCES scrim_applications ON DELETE CASCADE,
  received_at timestamp NOT NULL DEFAULT (statement_timestamp() AT TIME ZONE 'UTC'),
  starts_at timestamp NOT NULL,
  replied_at timestamp,
  CHECK (num_nonnulls(scrim_id,application_id)=1),
  CHECK (team_id<>sender_id),
  CHECK (replied_at IS NULL OR replied_at>=received_at)
);
CREATE INDEX practice_request_period ON practice_requests(received_at,team_id);

CREATE FUNCTION record_invitation_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='pending' AND (TG_OP='INSERT' OR
       (OLD.team1_id,OLD.team2_id,OLD.requested_by_team_id,OLD.scheduled_at,OLD.duration)
       IS DISTINCT FROM
       (NEW.team1_id,NEW.team2_id,NEW.requested_by_team_id,NEW.scheduled_at,NEW.duration)) THEN
    -- An organizer editing an unanswered invite restarts the clock. A new
    -- opponent must never inherit the old opponent's reply.
    DELETE FROM practice_requests WHERE scrim_id=NEW.id
      AND (replied_at IS NULL OR sender_id<>NEW.requested_by_team_id
           OR team_id NOT IN (NEW.team1_id,NEW.team2_id));
    IF NEW.requested_by_team_id IN (NEW.team1_id,NEW.team2_id) THEN
      INSERT INTO practice_requests(team_id,sender_id,scrim_id,starts_at)
      VALUES (CASE WHEN NEW.team1_id=NEW.requested_by_team_id THEN NEW.team2_id ELSE NEW.team1_id END,
        NEW.requested_by_team_id,NEW.id,NEW.scheduled_at) ON CONFLICT DO NOTHING;
    END IF;
  ELSIF TG_OP='UPDATE' AND OLD.status='pending' AND (NEW.status='confirmed' OR NEW.invite_declined) THEN
    UPDATE practice_requests SET replied_at=statement_timestamp() AT TIME ZONE 'UTC'
      WHERE scrim_id=NEW.id AND replied_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER record_invitation_request AFTER INSERT OR UPDATE ON scrims
  FOR EACH ROW EXECUTE FUNCTION record_invitation_request();

CREATE FUNCTION record_application_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO practice_requests(team_id,sender_id,application_id,starts_at)
    SELECT host_team_id,NEW.requesting_team_id,NEW.id,starts_at FROM scrim_posts WHERE id=NEW.scrim_post_id;
  RETURN NEW;
END $$;
CREATE TRIGGER record_application_request AFTER INSERT ON scrim_applications
  FOR EACH ROW WHEN (NEW.status='pending') EXECUTE FUNCTION record_application_request();

-- One commitment per team and occurrence, even when the second team changes
-- in a lobby. Preserve a departing guest's own cancellation after they leave.
CREATE TABLE practice_commitments (
  scrim_id int NOT NULL REFERENCES scrims ON DELETE CASCADE,
  team_id int NOT NULL REFERENCES teams ON DELETE CASCADE,
  opponent_id int NOT NULL REFERENCES teams ON DELETE CASCADE,
  ends_at timestamp NOT NULL,
  canceled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (scrim_id,team_id),
  CHECK (team_id<>opponent_id)
);
CREATE INDEX commitment_period ON practice_commitments(ends_at,team_id);
INSERT INTO practice_commitments(scrim_id,team_id,opponent_id,ends_at)
 SELECT s.id,p.team_id,CASE WHEN p.team_id=s.team1_id THEN s.team2_id ELSE s.team1_id END,
        s.scheduled_at+s.duration
 FROM scrims s JOIN scrim_participants p ON p.scrim_id=s.id
 WHERE s.status='confirmed' AND s.scheduled_at>now() AT TIME ZONE 'UTC';

CREATE FUNCTION record_commitments() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO practice_commitments(scrim_id,team_id,opponent_id,ends_at)
    SELECT NEW.id,p.team_id,CASE WHEN p.team_id=NEW.team1_id THEN NEW.team2_id ELSE NEW.team1_id END,
           NEW.scheduled_at+NEW.duration
    FROM scrim_participants p WHERE p.scrim_id=NEW.id
    ON CONFLICT(scrim_id,team_id) DO UPDATE
      SET ends_at=excluded.ends_at,opponent_id=excluded.opponent_id,canceled=false;
  RETURN NEW;
END $$;
CREATE TRIGGER record_commitments AFTER INSERT OR UPDATE ON scrims
  FOR EACH ROW WHEN (NEW.status='confirmed') EXECUTE FUNCTION record_commitments();

CREATE FUNCTION record_guest_commitment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO practice_commitments(scrim_id,team_id,opponent_id,ends_at)
    SELECT id,NEW.team_id,team1_id,scheduled_at+duration FROM scrims WHERE id=NEW.scrim_id
    ON CONFLICT(scrim_id,team_id) DO UPDATE SET ends_at=excluded.ends_at,canceled=false;
  RETURN NEW;
END $$;
CREATE TRIGGER record_guest_commitment AFTER INSERT ON scrim_guests
  FOR EACH ROW EXECUTE FUNCTION record_guest_commitment();

-- Release only independent aggregate samples. An unanswered request is eligible
-- once its deadline passes. Automatic rejections and withdrawals are excluded.
CREATE VIEW team_reliability AS
WITH clock AS (SELECT now() AT TIME ZONE 'UTC' AS utc),
eligible AS (
 SELECT DISTINCT ON (r.team_id,r.sender_id,r.received_at::date)
   r.team_id,r.sender_id,r.replied_at-r.received_at AS elapsed
 FROM practice_requests r CROSS JOIN clock
 LEFT JOIN scrims s ON s.id=r.scrim_id
 LEFT JOIN scrim_applications a ON a.id=r.application_id
 WHERE r.received_at BETWEEN utc-interval '90 days' AND utc
   AND r.starts_at>=r.received_at+interval '1 hour'
   AND (r.replied_at IS NOT NULL OR (r.starts_at<=utc AND (s.status='pending' OR a.status='pending')))
 ORDER BY r.team_id,r.sender_id,r.received_at::date,r.received_at,r.scrim_id,r.application_id
), responses AS (
 SELECT team_id,jsonb_build_object('requests',count(*),'replies',count(elapsed),
   'medianSeconds',CASE WHEN count(DISTINCT sender_id) FILTER(WHERE elapsed IS NOT NULL)>=3
    THEN round(extract(epoch FROM percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed))) END) AS sample
 FROM eligible GROUP BY team_id HAVING count(*)>=5 AND count(DISTINCT sender_id)>=3
), bookings AS (
 SELECT c.team_id,jsonb_build_object('bookings',count(*),'canceled',count(*) FILTER(WHERE c.canceled)) AS sample
 FROM practice_commitments c JOIN scrims s ON s.id=c.scrim_id CROSS JOIN clock
 WHERE c.ends_at BETWEEN utc-interval '90 days' AND utc AND (c.canceled OR s.status='confirmed')
 GROUP BY c.team_id HAVING count(*)>=5 AND count(DISTINCT c.opponent_id)>=3
)
SELECT team_id, jsonb_build_object('responses',r.sample,'bookings',b.sample) AS reliability
FROM responses r FULL JOIN bookings b USING(team_id);
