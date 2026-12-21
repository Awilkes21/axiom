-- Formatting and playing positions are catalog data, separate from access roles.
ALTER TABLE titles ADD COLUMN IF NOT EXISTS slug text;
ALTER TABLE titles ADD COLUMN IF NOT EXISTS positions text[];
ALTER TABLE titles ADD COLUMN IF NOT EXISTS artwork integer;
CREATE UNIQUE INDEX IF NOT EXISTS titles_slug ON titles(slug);

CREATE TABLE IF NOT EXISTS title_formats (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title_id int NOT NULL REFERENCES titles ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  lineup_size int NOT NULL CHECK (lineup_size > 0),
  team_count int NOT NULL DEFAULT 2 CHECK (team_count >= 2),
  duration_minutes int NOT NULL DEFAULT 120 CHECK (duration_minutes BETWEEN 1 AND 1440),
  is_default boolean NOT NULL DEFAULT false,
  UNIQUE (title_id, name),
  UNIQUE (title_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_default_format ON title_formats(title_id) WHERE is_default;

-- Install the baseline catalog once, including on pre-1.1 databases. Subsequent
-- migration runs must leave customized formats, positions and artwork alone.
DO $$
DECLARE item record;
        game_id int;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('Valorant','VAL','valorant',5,5,ARRAY['duelist','initiator','controller','sentinel']),
    ('Counter-Strike 2','CS2','counter-strike-2',0,5,ARRAY['entry-fragger','awper','rifler','support','igl']),
    ('League of Legends','LoL','league-of-legends',3,5,ARRAY['top','jungle','mid','adc','support']),
    ('Dota 2','DOTA','dota-2',2,5,ARRAY['carry','mid','offlane','soft-support','hard-support']),
    ('Overwatch 2','OW2','overwatch-2',4,5,ARRAY['tank','damage','support']),
    ('Deadlock','DL','deadlock',1,6,ARRAY['carry','initiator','support','flex'])
  ) AS catalog(name, short_name, slug, art, players, positions)
  LOOP
    SELECT id INTO game_id FROM titles WHERE name=item.name;
    IF NOT FOUND THEN
      INSERT INTO titles(name,short_name) VALUES(item.name,item.short_name) RETURNING id INTO game_id;
    END IF;
    UPDATE titles SET slug=item.slug, positions=item.positions, artwork=item.art
      WHERE id=game_id AND slug IS NULL AND positions IS NULL;
    IF FOUND THEN
      INSERT INTO title_formats(title_id,name,lineup_size,is_default)
        VALUES (game_id,'Standard',item.players,true) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
END $$;

-- Preserve existing links where possible. The identity suffix handles duplicate
-- normalized names and titles without ASCII letters.
CREATE OR REPLACE FUNCTION assign_title_slug() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE base text;
BEGIN
  IF NEW.slug IS NULL THEN
    base := trim(both '-' from regexp_replace(lower(NEW.name), '[^a-z0-9]+', '-', 'g'));
    IF base='' THEN base := 'title-' || NEW.id; END IF;
    WHILE EXISTS (SELECT 1 FROM titles WHERE slug=base AND id<>NEW.id) LOOP
      base := base || '-' || NEW.id;
    END LOOP;
    NEW.slug := base;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS title_slug ON titles;
CREATE TRIGGER title_slug BEFORE INSERT OR UPDATE OF slug ON titles
FOR EACH ROW EXECUTE FUNCTION assign_title_slug();
UPDATE titles SET slug=NULL WHERE slug IS NULL;
ALTER TABLE titles ALTER COLUMN slug SET NOT NULL;

ALTER TABLE teams ADD COLUMN IF NOT EXISTS format_id int;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS lineup_size int CHECK (lineup_size > 0);
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conname='team_format_title' AND conrelid='teams'::regclass) THEN
    ALTER TABLE teams ADD CONSTRAINT team_format_title FOREIGN KEY(title_id,format_id)
      REFERENCES title_formats(title_id,id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION practice_format(t teams) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', f.id, 'name', COALESCE(f.name, 'Open format'),
    'lineupSize', COALESCE(t.lineup_size, f.lineup_size,
      (SELECT greatest(1, count(*)) FROM team_memberships m WHERE m.team_id=t.id
        AND (m.lineup_role='starter' OR (m.lineup_role IS NULL AND m.role='player')))),
    'teamCount', COALESCE(f.team_count, 2),
    'durationMinutes', COALESCE(f.duration_minutes,120)
  )
  FROM (SELECT 1) seed LEFT JOIN LATERAL (
    SELECT * FROM title_formats fmt WHERE fmt.title_id=t.title_id AND (t.format_id IS NULL OR fmt.id=t.format_id)
    ORDER BY fmt.is_default DESC, fmt.id LIMIT 1
  ) f ON true;
$$;

ALTER TABLE scrims ADD COLUMN IF NOT EXISTS series_id uuid;
ALTER TABLE scrim_posts ADD COLUMN IF NOT EXISTS series_id uuid;
ALTER TABLE scrims ADD COLUMN IF NOT EXISTS post_id int REFERENCES scrim_posts ON DELETE SET NULL;
ALTER TABLE scrims ADD COLUMN IF NOT EXISTS format jsonb;
ALTER TABLE scrim_posts ADD COLUMN IF NOT EXISTS format jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS scrim_post_occurrence ON scrims(post_id);
CREATE INDEX IF NOT EXISTS scrim_series ON scrims(series_id) WHERE series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS posting_series ON scrim_posts(series_id) WHERE series_id IS NOT NULL;

-- Existing rows have no reliable series identifiers. Never infer a series from dates.
CREATE OR REPLACE FUNCTION snapshot_practice_format() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id int;
BEGIN
  IF NEW.format IS NULL THEN
    IF TG_TABLE_NAME='scrim_posts' THEN owner_id := NEW.host_team_id;
    ELSE owner_id := coalesce(NEW.requested_by_team_id,NEW.team1_id); END IF;
    SELECT practice_format(t) INTO NEW.format FROM teams t WHERE t.id=owner_id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS snapshot_format ON scrim_posts;
CREATE TRIGGER snapshot_format BEFORE INSERT ON scrim_posts FOR EACH ROW EXECUTE FUNCTION snapshot_practice_format();
DROP TRIGGER IF EXISTS snapshot_format ON scrims;
CREATE TRIGGER snapshot_format BEFORE INSERT ON scrims FOR EACH ROW EXECUTE FUNCTION snapshot_practice_format();
UPDATE scrims s SET format=practice_format(t) FROM teams t WHERE t.id=coalesce(s.requested_by_team_id,s.team1_id) AND s.format IS NULL;
UPDATE scrim_posts p SET format=practice_format(t) FROM teams t WHERE t.id=p.host_team_id AND p.format IS NULL;
