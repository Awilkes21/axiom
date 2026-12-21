import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { runMigrations } from "../src/runMigrations.js";

test("migrations apply once, detect edits and roll back a failed batch", async () => {
  assert.ok(process.env.TEST_DATABASE_URL);
  const schema = "ci_" + randomUUID().replaceAll("-", "");
  const db = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
  const folder = mkdtempSync(path.join(tmpdir(), "axiom-schema-"));
  const write = (name, sql) => writeFileSync(path.join(folder, name + ".sql"), sql);
  try {
    await db.query("CREATE SCHEMA " + schema);
    await db.query("SET search_path TO " + schema);
    write("001", "CREATE TABLE fixture(id int)");
    await runMigrations(db, folder);
    await runMigrations(db, folder);
    write("002", "INSERT INTO fixture VALUES (1)");
    write("003", "SELECT 1/0");
    await assert.rejects(runMigrations(db, folder), { code: "22012" });
    assert.equal((await db.query("SELECT * FROM fixture")).rowCount, 0);
    assert.equal((await db.query("SELECT * FROM schema_migrations")).rowCount, 1);
    write("001", "CREATE TABLE fixture(id text)");
    await assert.rejects(runMigrations(db, folder), /history changed/);
  } finally {
    await db.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    await db.end();
    rmSync(folder, { recursive: true });
  }
});
