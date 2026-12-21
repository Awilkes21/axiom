-- Reviews are team opinions. Keep free text out of the public projection.
CREATE TABLE IF NOT EXISTS scrim_reviews (
  scrim_id int REFERENCES scrims ON DELETE CASCADE,
  reviewer_id int REFERENCES teams ON DELETE CASCADE,
  opponent_id int REFERENCES teams ON DELETE CASCADE,
  title_id int NOT NULL REFERENCES titles ON DELETE CASCADE,
  author_id int NOT NULL REFERENCES accounts ON DELETE CASCADE,
  recommend boolean NOT NULL,
  punctual boolean NOT NULL,
  communication boolean NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (length(note)<=500),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(scrim_id,reviewer_id,opponent_id),
  CHECK (reviewer_id<>opponent_id)
);
CREATE INDEX IF NOT EXISTS reviews_by_opponent ON scrim_reviews(opponent_id,title_id,reviewer_id);

-- One vote per opponent, ordered by the practice date rather than edit time.
-- A manager running several rosters also gets at most one vote per target.
CREATE OR REPLACE VIEW opponent_reviews AS
WITH latest AS (
 SELECT DISTINCT ON (r.opponent_id,r.title_id,r.reviewer_id) r.*,s.scheduled_at
 FROM scrim_reviews r JOIN scrims s ON s.id=r.scrim_id
 WHERE s.status='confirmed' AND s.scheduled_at+s.duration<=now() AT TIME ZONE 'UTC'
 ORDER BY r.opponent_id,r.title_id,r.reviewer_id,s.scheduled_at DESC,r.scrim_id DESC
), votes AS (
 SELECT DISTINCT ON (opponent_id,title_id,author_id) * FROM latest
 ORDER BY opponent_id,title_id,author_id,scheduled_at DESC,scrim_id DESC,reviewer_id
)
SELECT opponent_id,title_id,jsonb_build_object(
 'total',count(*),'recommend',count(*) FILTER (WHERE recommend),
 'punctual',count(*) FILTER (WHERE punctual),
 'communication',count(*) FILTER (WHERE communication)
) AS reviews FROM votes GROUP BY opponent_id,title_id HAVING count(*)>=3;

-- Snapshot the parties and time so deleting a team cannot erase an open case.
-- Reports are deliberately absent from opponent_reviews and Discord events.
CREATE TABLE IF NOT EXISTS scrim_reports (
 id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 scrim_id int NOT NULL,
 reporter_id int NOT NULL,
 opponent_id int NOT NULL,
 author_id int NOT NULL,
 reporter text NOT NULL,
 opponent text NOT NULL,
 game text NOT NULL,
 scheduled_at timestamp NOT NULL,
 reason text NOT NULL CHECK(reason IN ('no_show','conduct','rules','spam','other')),
 details text NOT NULL CHECK(length(trim(details)) BETWEEN 10 AND 1500),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewing','resolved','dismissed')),
 moderator_id int,
 decision text NOT NULL DEFAULT '' CHECK(length(decision)<=500),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(reporter_id<>opponent_id),
 UNIQUE(scrim_id,reporter_id,opponent_id)
);
CREATE INDEX IF NOT EXISTS report_status ON scrim_reports(status,id);
