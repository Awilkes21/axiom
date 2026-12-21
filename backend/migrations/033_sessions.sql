CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY,
  account_id integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX auth_sessions_by_account ON auth_sessions(account_id);
CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);

CREATE FUNCTION revoke_credentials() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM auth_sessions WHERE account_id = OLD.id;
  RETURN NEW;
END $$;

CREATE TRIGGER accounts_revoke_credentials AFTER UPDATE ON accounts
FOR EACH ROW WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash
                OR OLD.email IS DISTINCT FROM NEW.email)
EXECUTE FUNCTION revoke_credentials();

-- Abort on ambiguous legacy addresses. Never silently merge existing identities.
CREATE UNIQUE INDEX accounts_email_canonical ON accounts(lower(btrim(email)));
