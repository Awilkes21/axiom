// Real commits are needed so independent HTTP requests can see the fixtures.
// Use only a disposable, migrated TEST_DATABASE_URL. Remove this test's own rows.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import request from "supertest";
import { issueSession } from "../src/services/sessions.js";

test(
  "competing managers cannot simultaneously confirm overlapping practice",
  { timeout: 25000 },
  async () => {
    assert.ok(process.env.TEST_DATABASE_URL);
    process.env.DB_URL = process.env.TEST_DATABASE_URL;
    delete process.env.WEBSOCKET_EVENTS_URL;
    const { default: app } = await import("../src/app.js");
    const pool = app.locals.pool,
      gate = await pool.connect(),
      tag = randomUUID();
    const sql = (q, params) => gate.query(q, params);
    let title;
    const accounts = [];
    try {
      title = (await sql("INSERT INTO titles(name) VALUES($1) RETURNING id", ["Race " + tag]))
        .rows[0].id;
      const players = [];
      for (let n = 0; n < 3; n++) {
        const email = randomUUID() + "@example.test";
        const account = (
          await sql(
            "INSERT INTO accounts(email,password_hash) VALUES ($1,'fixture') RETURNING id",
            [email],
          )
        ).rows[0].id;
        accounts.push(account);
        const id = (
          await sql("INSERT INTO teams(name,title_id) VALUES ($1,$2) RETURNING id", [
            "Race " + n + tag,
            title,
          ])
        ).rows[0].id;
        await sql(
          "INSERT INTO team_memberships(account_id,team_id,role) VALUES($1,$2,'manager')",
          [account, id],
        );
        const token = await issueSession(app.locals, account, "fixture");
        players.push({
          id,
          send: (method, path, data) =>
            request(app)[method](path).auth(token, { type: "bearer" }).send(data),
        });
      }
      const [host, ...visitors] = players;
      // Hold the first participant lock until BOTH sessions reach the booking
      // trigger. Promise.all alone can accidentally exercise serial requests.
      for (const negotiate of [false, true]) {
        const start = new Date(
          Date.UTC(new Date().getUTCFullYear() + 1, 0, negotiate ? 6 : 3, 18),
        );
        const attempts = [];
        for (const [i, visitor] of visitors.entries()) {
          const scheduledAt = new Date(+start + i * 1800000).toISOString();
          const invite = await host
            .send("post", "/scrims", {
              team1Id: host.id,
              team2Id: visitor.id,
              scheduledAt,
              durationMinutes: 90,
            })
            .expect(201);
          const id = invite.body.scrim.id;
          if (negotiate) {
            const offer = await host
              .send("post", "/offers", {
                id,
                teamId: host.id,
                kind: "scrims",
                start: scheduledAt,
                durationMinutes: 60,
              })
              .expect(201);
            attempts.push(() =>
              visitor.send("patch", "/offers/" + offer.body.id, {
                teamId: visitor.id,
                decision: "accept",
              }),
            );
          } else
            attempts.push(() =>
              visitor.send("post", "/scrims/" + id + "/respond", { decision: "accepted" }),
            );
        }
        await sql("SELECT pg_advisory_lock(417012,$1)", [host.id]);
        const attemptsInFlight = Promise.all(attempts.map((attempt) => attempt()));
        let waiting = 0;
        try {
          for (let i = 0; i < 150 && waiting < 2; i++) {
            await delay(20);
            waiting = (
              await sql(
                "SELECT count(*)::int n FROM pg_locks WHERE locktype='advisory' AND classid=417012 AND objid=$1 AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())",
                [host.id],
              )
            ).rows[0].n;
          }
        } finally {
          await sql("SELECT pg_advisory_unlock(417012,$1)", [host.id]);
        }
        const results = await attemptsInFlight;
        assert.equal(waiting, 2, "both requests reached the lock");
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
        const bookings = await sql(
          "SELECT status FROM scrims WHERE team1_id=$1 AND scheduled_at>=$2 ORDER BY status",
          [host.id, start.toISOString()],
        );
        assert.deepEqual(bookings.rows.map((r) => r.status).sort(), ["confirmed", "pending"]);
        if (negotiate) {
          const offers = await sql(
            "SELECT status FROM practice_offers WHERE proposer=$1 ORDER BY status",
            [host.id],
          );
          assert.deepEqual(
            offers.rows.map((r) => r.status),
            ["accepted", "pending"],
          );
        }
      }
    } finally {
      try {
        if (title)
          await sql("DELETE FROM titles WHERE id=$1 AND name=$2", [title, "Race " + tag]);
        await sql("DELETE FROM accounts WHERE id=ANY($1::int[])", [accounts]);
      } finally {
        gate.release();
        await pool.end();
      }
    }
  },
);
