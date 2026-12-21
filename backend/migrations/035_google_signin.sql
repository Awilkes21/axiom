-- A Google identity is keyed by the provider's stable subject, never by email.
ALTER TABLE accounts
  ADD COLUMN google_subject varchar(255) UNIQUE,
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD CONSTRAINT accounts_sign_in_method CHECK (password_hash IS NOT NULL OR google_subject IS NOT NULL);

CREATE TRIGGER accounts_revoke_google AFTER UPDATE OF google_subject ON accounts
FOR EACH ROW WHEN (OLD.google_subject IS DISTINCT FROM NEW.google_subject)
EXECUTE FUNCTION revoke_credentials();

CREATE TABLE google_challenges (
  nonce uuid PRIMARY KEY,
  browser_id uuid NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('signin','link','confirm')),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);
CREATE INDEX google_challenges_expiry ON google_challenges(expires_at);
