-- One current version per owner. Image data stays out of roster and account reads.
CREATE TABLE pictures (
  version uuid PRIMARY KEY,
  account_id integer UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  team_id integer UNIQUE REFERENCES teams(id) ON DELETE CASCADE,
  thumbnail bytea NOT NULL CHECK (octet_length(thumbnail) BETWEEN 1 AND 32768),
  portrait bytea NOT NULL CHECK (octet_length(portrait) BETWEEN 1 AND 262144),
  CHECK (num_nonnulls(account_id,team_id) = 1)
);

-- Private import hints from verified identities. Never expose these in profile responses.
ALTER TABLE account_identities ADD COLUMN picture_source varchar(1024);
ALTER TABLE identity_enrollments ADD COLUMN picture_source varchar(1024);
