// Run against a migrated disposable Postgres database with TEST_DATABASE_URL set.
import assert from "node:assert/strict";
import test from "node:test";
import request from "supertest";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";

test("catalog, weekly responses, lobby and recurring bookings", async () => {
  assert.ok(process.env.TEST_DATABASE_URL, "Set TEST_DATABASE_URL to a migrated test database");
  process.env.DB_URL = process.env.TEST_DATABASE_URL;
  delete process.env.WEBSOCKET_EVENTS_URL;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool;
  const db = await pool.connect();
  // Keep requests in one outer transaction. API transactions use savepoints so
  // the conflict case exercises actual PostgreSQL rollback and trigger behavior.
  const query = (...args) => db.query(...args);
  app.locals.pool = {
    query,
    connect: async () => ({
      query: (sql, ...params) =>
        query(
          {
            BEGIN: "SAVEPOINT operation",
            COMMIT: "RELEASE SAVEPOINT operation",
            ROLLBACK: "ROLLBACK TO operation",
          }[sql] ?? sql,
          ...params,
        ),
      release() {},
    }),
  };
  try {
    await query("BEGIN");
    const tag = randomUUID();
    async function account() {
      const email = randomUUID() + "@example.test";
      const {
        rows: [row],
      } = await query(
        "INSERT INTO accounts(email,password_hash) VALUES ($1,'fixture') RETURNING id",
        [email],
      );
      const token = jwt.sign({ sub: String(row.id), email }, app.locals.jwtSecret);
      return async (method, url, body, expected = method === "post" ? 201 : 200) => {
        const result = await request(app)[method](url).auth(token, { type: "bearer" }).send(body);
        assert.equal(
          result.status,
          expected,
          method + " " + url + " " + JSON.stringify(result.body).slice(0, 500),
        );
        return result.body;
      };
    }
    const host = await account(),
      guest = await account();
    const {
      rows: [title],
    } = await query(
      "INSERT INTO titles(name,positions) VALUES ($1,ARRAY['pilot','navigator']) RETURNING id,slug",
      ["Pilot " + tag],
    );
    const {
      rows: [fallback],
    } = await query("INSERT INTO titles(name) VALUES ($1) RETURNING id,slug", [
      "競技" +
        tag.replace(/[0-9a-f]/g, (char) => String.fromCharCode(0x4e00 + parseInt(char, 16))),
    ]);
    assert.match(fallback.slug, /^title-/);
    const {
      rows: [solo, relay],
    } = await query(
      `INSERT INTO title_formats(title_id,name,lineup_size,team_count,duration_minutes,is_default)
 VALUES ($1,'Solo',1,2,15,true),($1,'Relay',3,4,45,false) RETURNING id`,
      [title.id],
    );
    const game = (await host("get", "/games")).games.find((g) => g.id === title.id);
    assert.equal(game.formats.length, 2);
    assert.deepEqual((await host("get", "/games/" + title.slug + "/roles")).roles, [
      "pilot",
      "navigator",
    ]);
    const team = async (agent, name, formatId) =>
      (await agent("post", "/teams", { name: name + tag, titleId: title.id, formatId })).team;
    const a = await team(host, "Host");
    assert.equal(a.format.lineupSize, 1);
    assert.equal((await host("get", "/teams/" + a.id)).members[0].lineupRole, "starter");
    await query("SAVEPOINT invalid_format");
    await host(
      "post",
      "/teams",
      { name: "Wrong title " + tag, titleId: fallback.id, formatId: relay.id },
      400,
    );
    await query("ROLLBACK TO invalid_format");
    const b = await team(guest, "First", relay.id);
    const c = await team(guest, "Second", relay.id);
    const d = await team(guest, "Third", relay.id);
    const url = "/teams/" + a.id;
    await host("patch", url, { lineupSize: 0 }, 400);
    assert.equal((await host("patch", url, { lineupSize: 12 })).team.format.lineupSize, 12);
    await host("patch", url, { lineupSize: null, formatId: relay.id });
    const avail = url + "/availability";
    const windowStart = "2027-03-07T05:00:00.000Z",
      windowEnd = "2027-03-14T05:00:00.000Z";
    await host("put", avail, {
      windowStart,
      windowEnd,
      scope: "weekly",
      timeZone: "America/New_York",
      slots: ["2027-03-08T00:00:00Z"],
      unavailable: ["2027-03-08T00:30:00Z"],
    });
    const read = () => host("get", avail + "?days=7&start=2027-03-14T04:00:00Z");
    const yes = "2027-03-14T23:00:00.000Z",
      no = "2027-03-14T23:30:00.000Z";
    assert.deepEqual((await read()).mine, [yes]);
    assert.deepEqual((await read()).unavailable, [no]);
    const next = {
      windowStart: "2027-03-14T04:00:00Z",
      windowEnd: "2027-03-21T04:00:00Z",
      slots: [],
      scope: "changes",
    };
    await host("put", avail, { ...next, unknown: [yes], unavailable: [no] });
    assert.deepEqual((await read()).mine, []);
    assert.equal((await read()).overrideSlots.length, 2);
    await host("put", avail, { ...next, scope: "inherit" });
    assert.deepEqual((await read()).mine, [yes]);
    const at = (day, hour = 18) =>
      new Date(Date.UTC(new Date().getFullYear() + 2, 4, day, hour)).toISOString();
    const post = (
      await host("post", "/scrim-posts", {
        hostTeamId: a.id,
        startsAt: at(1),
        endsAt: at(1, 19),
        additionalStarts: [at(8), at(15)],
      })
    ).post;
    const path = "/practice/posts/" + post.id;
    const list = async () => (await host("get", path)).dates;
    assert.equal((await list()).length, 3);
    await guest("get", path, undefined, 403);
    await host("patch", url, { formatId: solo.id });
    for (const [i, t] of [b, c, d].entries()) {
      const current = (await guest("get", "/scrim-posts?titleId=" + title.id)).posts.find(
        (p) => p.id === post.id,
      );
      assert.equal(current.teamCount, i + 1);
      assert.equal(current.hostBusy, false);
      const { application } = await guest("post", "/scrim-posts/" + post.id + "/applications", {
        requestingTeamId: t.id,
      });
      await host("patch", "/scrim-applications/" + application.id + "/decision", {
        decision: "accepted",
      });
    }
    const calendar = async () => (await guest("get", "/teams/" + d.id + "/scrims")).scrims;
    const match = (await calendar())[0];
    assert.equal(match.participants.length, 4);
    assert.equal(match.format.durationMinutes, 45);
    assert.equal(match.format.teamCount, 4);
    await guest("post", "/scrims/" + match.id + "/cancel", {}, 409);
    assert.equal((await guest("get", "/scrim-posts?titleId=" + title.id)).posts.length, 2);
    const modify = (dates, action = "edit", scope = "series") => ({
      action,
      scope,
      durationMinutes: 45,
      dates: dates.map((r) => ({
        ...r,
        start: new Date(Date.parse(r.start) + 3600000).toISOString(),
      })),
    });
    await guest("post", "/scrims/" + match.id + "/leave", { teamId: b.id }, 200);
    assert.equal((await calendar())[0].participants.length, 3);
    assert.deepEqual((await guest("get", "/teams/" + b.id + "/scrims")).scrims, []);
    const rejoin = (
      await guest("post", "/scrim-posts/" + post.id + "/applications", { requestingTeamId: b.id })
    ).application;
    await host("patch", "/scrim-applications/" + rejoin.id + "/decision", {
      decision: "accepted",
    });
    assert.equal((await calendar())[0].participants.length, 4);
    const upcoming = await list();
    const later = upcoming[1];
    const pending = await guest("post", "/scrim-posts/" + later.id + "/applications", {
      requestingTeamId: d.id,
    });
    const before = await list();
    assert.equal(before.length, 3);
    const { scrim } = await host("post", "/scrims", {
      team1Id: a.id,
      team2Id: b.id,
      scheduledAt: at(1, 19),
      durationMinutes: 45,
      additionalStarts: [at(8, 19)],
    });
    const direct = "/practice/scrims/" + scrim.id;
    assert.equal((await host("get", direct)).dates.length, 2);
    await guest("post", "/scrims/" + scrim.id + "/respond", { decision: "accepted" }, 200);
    // The editor moves the last date first, so this conflict occurs after
    // two successful writes. Verify the full set, including revisions.
    await host("patch", path, modify(before), 409);
    assert.deepEqual(await list(), before);
    assert.equal((await calendar())[0].scheduledAt, at(1));
    const directDates = (await host("get", direct)).dates;
    await host("patch", direct, modify(directDates, "cancel"));
    await host("patch", path, modify(before));
    const status = (await guest("get", "/scrim-applications/mine")).applications.find(
      (a) => a.id === pending.application.id,
    ).status;
    assert.equal(status, "withdrawn");
    assert.equal((await calendar())[0].scheduledAt, at(1, 19));
    await host("patch", path, modify(before, "cancel"), 409);
    await host("patch", path, modify([(await list())[0]], "cancel", "one"));
    assert.equal((await calendar())[0].status, "canceled");
    assert.equal((await host("get", "/practice/posts/" + before[1].id)).dates.length, 2);
  } finally {
    await query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
