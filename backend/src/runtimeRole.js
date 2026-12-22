// Used only by the release migration job, inside the migration transaction.
export async function grantRuntimeAccess(client, password) {
  if (!/^[A-Za-z0-9_-]{32,}$/.test(password))
    throw new Error("Use a random, URL-safe DB_APP_PASSWORD of at least 32 characters.");
  await client.query("SELECT set_config('axiom.runtime_password',$1,true)", [password]);
  await client.query(`
    DO $role$
    BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'axiom_app') THEN
        CREATE ROLE axiom_app LOGIN;
      END IF;
      EXECUTE format('ALTER ROLE axiom_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
        current_setting('axiom.runtime_password'));
    END $role$;
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO axiom_app;
    GRANT SELECT ON titles, title_formats, scrim_participants, opponent_reviews, team_reliability TO axiom_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON practice_requests TO axiom_app;
    GRANT SELECT, INSERT, UPDATE ON practice_commitments TO axiom_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      accounts, auth_sessions, pictures, recruitment_listings, roster_applications, teams, team_memberships, team_invitations, team_availability,
      weekly_availability, team_profiles, practice_partners, practice_logs, scrims, scrim_guests,
      scrim_posts, scrim_applications, application_terms, practice_offers, conversations,
      conversation_messages, discord_connections, discord_jobs, scrim_reviews, scrim_reports
      TO axiom_app;
    GRANT SELECT, INSERT, DELETE ON google_challenges, account_identities, identity_attempts, identity_enrollments TO axiom_app;
    GRANT UPDATE (picture_source) ON account_identities TO axiom_app;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO axiom_app;
  `);
}
