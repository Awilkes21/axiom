import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";
import pool from "./db.js";
import { grantRuntimeAccess } from "./runtimeRole.js";

const directory = fileURLToPath(new URL("../migrations/", import.meta.url));

// The original migrations support replay on an existing installation. Adopt
// those databases once, then require all further schema changes to append.
export async function runMigrations(db = pool, folder = directory, runtimePassword) {
  const files = fs.readdirSync(folder).filter((name) => name.endsWith(".sql")).sort();
  if (!files.length) throw new Error("No migrations found");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '15s'");
    await client.query("SET LOCAL statement_timeout = '5min'");
    await client.query("SELECT pg_advisory_xact_lock(417013)");
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY, checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query(
      'SELECT filename,checksum FROM schema_migrations ORDER BY filename COLLATE "C"',
    );
    if (rows.length > files.length) throw new Error("Database schema is newer than this release");
    for (const [index, file] of files.entries()) {
      const sql = fs.readFileSync(path.join(folder, file), "utf8").replaceAll("\r\n", "\n");
      const checksum = createHash("sha256").update(sql).digest("hex");
      if (rows[index]) {
        if (rows[index].filename !== file || rows[index].checksum !== checksum)
          throw new Error("Migration history changed at " + file + ". Append a new migration.");
        continue;
      }
      console.log("Applying", file);
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations(filename,checksum) VALUES ($1,$2)", [
        file, checksum,
      ]);
    }
    if (runtimePassword !== undefined) await grantRuntimeAccess(client, runtimePassword);
    await client.query("COMMIT");
    console.log("Schema current through", files.at(-1));
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await runMigrations(pool, directory, process.env.DB_APP_PASSWORD);
  } catch (error) {
    console.error("Migration failed", error.code ?? error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
