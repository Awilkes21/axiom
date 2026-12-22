-- A player can publish independently for each title. A team has one current
-- opening, with game-specific roles kept separate from roster permissions.
CREATE TABLE recruitment_listings (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id int REFERENCES accounts ON DELETE CASCADE,
  team_id int UNIQUE REFERENCES teams ON DELETE CASCADE,
  title_id int NOT NULL REFERENCES titles ON DELETE CASCADE,
  roles varchar(100) NOT NULL CHECK (length(trim(roles))>0),
  region varchar(60) NOT NULL CHECK (length(trim(region))>0),
  level varchar(60) NOT NULL DEFAULT '',
  schedule varchar(120) NOT NULL DEFAULT '',
  description varchar(800) NOT NULL CHECK (length(trim(description))>0),
  looking boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(account_id,team_id)=1 AND (team_id IS NULL OR looking)),
  UNIQUE(account_id,title_id)
);
CREATE INDEX recruitment_by_title ON recruitment_listings(title_id,updated_at DESC,id DESC) WHERE looking;
CREATE INDEX recruitment_recent ON recruitment_listings(updated_at DESC,id DESC) WHERE looking;

CREATE TABLE roster_applications (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id int REFERENCES recruitment_listings ON DELETE SET NULL,
  team_id int NOT NULL REFERENCES teams ON DELETE CASCADE,
  team_name text NOT NULL,
  title_id int NOT NULL REFERENCES titles ON DELETE CASCADE,
  account_id int NOT NULL REFERENCES accounts ON DELETE CASCADE,
  note varchar(600) NOT NULL CHECK (length(trim(note))>0),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','declined','withdrawn','invited','closed')),
  invitation_id int REFERENCES team_invitations ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_roster_request ON roster_applications(listing_id,account_id)
  WHERE status <> 'withdrawn';
CREATE INDEX roster_inbox ON roster_applications(team_id,status,created_at DESC);
CREATE INDEX roster_outbox ON roster_applications(account_id,created_at DESC);

-- Removing an opening ends pending requests. Publicity changes never revive an old post.
CREATE FUNCTION retire_opening() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.team_id IS NOT NULL THEN
    UPDATE roster_applications SET status='closed' WHERE listing_id=OLD.id AND status='pending';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER closing_opening BEFORE DELETE ON recruitment_listings
  FOR EACH ROW EXECUTE FUNCTION retire_opening();

CREATE FUNCTION clear_recruitment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM recruitment_listings WHERE team_id=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER recruitment_visibility AFTER UPDATE OF visibility,title_id ON teams
  FOR EACH ROW WHEN (NEW.visibility='private' OR NEW.title_id<>OLD.title_id)
  EXECUTE FUNCTION clear_recruitment();

-- Invitations from the roster editor and recruitment inbox have the same effect.
CREATE FUNCTION link_roster_invite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE roster_applications SET status='invited', invitation_id=NEW.id
  WHERE team_id=NEW.team_id AND account_id=NEW.invited_account_id AND status='pending';
  RETURN NEW;
END $$;
CREATE TRIGGER roster_invite AFTER INSERT ON team_invitations
  FOR EACH ROW WHEN (NEW.status='pending') EXECUTE FUNCTION link_roster_invite();
