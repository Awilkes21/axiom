import pool from "../src/db.js";
import { runMigrations } from "../src/runMigrations.js";
import { seed } from "./seed.js";

async function prepare() {
  const url = new URL(process.env.DB_URL);
  const password = process.env.PORTFOLIO_DB_PASSWORD;
  if (url.hostname !== "db" || url.pathname !== "/axiom_portfolio")
    throw new Error("Use the dedicated portfolio Compose database.");
  if (!/^[A-Za-z0-9_-]{32,}$/.test(password ?? ""))
    throw new Error("Set a separate URL-safe portfolio reader password.");

  await runMigrations(pool);
  const db = await pool.connect();
  try {
    const { rows: [data] } = await db.query(
      "SELECT EXISTS(SELECT FROM accounts WHERE email NOT LIKE '%@axiom.test') AS real_accounts",
    );
    if (data.real_accounts) throw new Error("The portfolio database contains non-demo accounts.");
    await seed(db);
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(417011)");
    await db.query("SELECT set_config('axiom.demo_password',$1,true)", [password]);
    await db.query(`
      DO $role$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='axiom_demo_reader') THEN
          CREATE ROLE axiom_demo_reader;
        END IF;
        EXECUTE format('ALTER ROLE axiom_demo_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
          current_setting('axiom.demo_password'));
      END $role$;
      CREATE OR REPLACE VIEW portfolio_viewer AS
        SELECT m.account_id,m.team_id
        FROM axiom_demo_seed d
        JOIN team_memberships m ON m.team_id=(d.clubs->0->0->>'id')::int
        JOIN accounts a ON a.id=m.account_id
        WHERE d.id=1 AND m.role='admin' AND a.email='avery@axiom.test';
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      REVOKE TEMP ON DATABASE axiom_portfolio FROM PUBLIC;
      GRANT CONNECT ON DATABASE axiom_portfolio TO axiom_demo_reader;
      GRANT USAGE ON SCHEMA public TO axiom_demo_reader;
      REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM axiom_demo_reader;
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO axiom_demo_reader;
    `);
    const viewer = await db.query("SELECT 1 FROM portfolio_viewer");
    if (viewer.rowCount !== 1) throw new Error("The sample team manager is missing.");
    await db.query("COMMIT");
    console.log("Portfolio fixtures and read-only role are ready.");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

try {
  await prepare();
} catch (error) {
  console.error("Portfolio setup failed:", error.code ?? error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
