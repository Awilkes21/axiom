-- Provider IDs are private, stable account keys. Handles are optional display hints.
CREATE TABLE account_identities (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider ~ '^[a-z][a-z0-9_]{0,31}$'),
  subject varchar(255) NOT NULL CHECK (length(subject)>0),
  label varchar(100),
  connected_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id,provider),
  UNIQUE (provider,subject)
);

-- Older releases still write google_subject. Keep their passwordless accounts
-- working during migration and rollback, without duplicating application writes.
INSERT INTO account_identities(account_id,provider,subject)
SELECT id,'google',google_subject FROM accounts WHERE google_subject IS NOT NULL;

CREATE FUNCTION sync_google_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.google_subject IS NOT DISTINCT FROM OLD.google_subject THEN
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' THEN
    DELETE FROM account_identities WHERE account_id=NEW.id AND provider='google';
  END IF;
  IF NEW.google_subject IS NOT NULL THEN
    INSERT INTO account_identities(account_id,provider,subject) VALUES(NEW.id,'google',NEW.google_subject);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_google_link AFTER INSERT OR UPDATE OF google_subject ON accounts
  FOR EACH ROW EXECUTE FUNCTION sync_google_identity();

ALTER TABLE auth_sessions ADD COLUMN identity_id bigint REFERENCES account_identities(id) ON DELETE CASCADE;
CREATE INDEX sessions_by_identity ON auth_sessions(identity_id);

CREATE FUNCTION revoke_identity_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM auth_sessions WHERE account_id=COALESCE(NEW.account_id,OLD.account_id);
  RETURN NULL;
END $$;
CREATE TRIGGER identity_changed AFTER INSERT OR DELETE ON account_identities
  FOR EACH ROW EXECUTE FUNCTION revoke_identity_sessions();

-- Deleting the originating session invalidates unfinished linking attempts.
CREATE TABLE identity_attempts (
  state uuid PRIMARY KEY,
  browser_id uuid NOT NULL,
  provider text NOT NULL,
  verifier text NOT NULL,
  link_session uuid REFERENCES auth_sessions(id) ON DELETE CASCADE,
  destination text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE INDEX identity_attempts_expiry ON identity_attempts(expires_at);
CREATE INDEX identity_attempts_session ON identity_attempts(link_session);

-- First-time sign-ins must explicitly complete registration or authenticate an
-- existing account. No provider access tokens or authorization codes are saved.
CREATE TABLE identity_enrollments (
  id uuid PRIMARY KEY,
  provider text NOT NULL,
  subject varchar(255) NOT NULL,
  label varchar(100),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE INDEX identity_enrollments_expiry ON identity_enrollments(expires_at);
