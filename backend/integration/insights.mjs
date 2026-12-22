import assert from "node:assert/strict";
import test from "node:test";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { issueSession } from "../src/services/sessions.js";

test("practice logs are opt-in, private, revision checked and support lobby guests", async () => {
  assert.ok(process.env.TEST_DATABASE_URL);
  process.env.DB_URL = process.env.TEST_RUNTIME_URL || process.env.TEST_DATABASE_URL;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool,
    db = await pool.connect(),
    api = request(app);
  app.locals.pool = db;
  const query = async (text, ...params) => (await db.query(text, params)).rows;
  const insert = async (text, ...params) =>
    (await query(text + " RETURNING id", ...params))[0].id;
  try {
    await db.query("BEGIN");
    const team = () =>
      insert(
        "INSERT INTO teams(title_id,name,visibility) SELECT id,$1,'public' FROM titles ORDER BY id LIMIT 1",
        randomUUID(),
      );
    const a = await team(),
      b = await team(),
      c = await team();
    async function user(team, role) {
      const id = await insert(
        "INSERT INTO accounts(email,password_hash) VALUES($1,'fixture')",
        randomUUID() + "@example.test",
      );
      await query(
        "INSERT INTO team_memberships(team_id,account_id,role) VALUES($1,$2,$3)",
        team,
        id,
        role,
      );
      const token = await issueSession(app.locals, id, "fixture");
      return async (method, path, body, expected = 200) => {
        const res = await api[method](path).auth(token, { type: "bearer" }).send(body);
        assert.equal(res.status, expected, path + " " + res.text.slice(0, 200));
        return res.body;
      };
    }
    const manager = await user(a, "manager"),
      peer = await user(b, "admin"),
      player = await user(a, "player"),
      coach = await user(a, "coach"),
      visitor = await user(c, "coach");
    const book = (days, status = "confirmed") =>
      insert(
        `INSERT INTO scrims(team1_id,team2_id,status,scheduled_at,format)
 VALUES($1,$2,$3,(now() AT TIME ZONE 'UTC')-make_interval(days=>$4),'{"name":"Custom","teamCount":6,"lineupSize":2}')`,
        a,
        b,
        status,
        days,
      );
    const first = await book(3),
      cancel = await book(4),
      decline = await book(5, "pending"),
      future = await book(-1),
      lobby = await book(7);
    await query("INSERT INTO scrim_guests(scrim_id,team_id) VALUES($1,$2)", lobby, c);
    await query("UPDATE scrims SET status='canceled' WHERE id IN ($1,$2)", cancel, decline);
    const log = (team, id) => "/teams/" + team + "/scrims/" + id + "/log";
    const history = "/teams/" + a + "/activity/history";
    const period = (team) =>
      "/teams/" +
      team +
      "/insights?start=" +
      new Date(Date.now() - 10 * 86400000).toISOString() +
      "&end=" +
      new Date().toISOString();
    const read = async (user, team) => (await user("get", period(team))).sessions;
    const path = log(a, first);
    await api.get(period(a)).expect(401);
    await player("get", period(a), undefined, 403);
    await peer("get", period(a), undefined, 403);
    await manager("get", "/teams/" + a + "/insights?start=bad", undefined, 400);
    const sessions = await read(manager, a);
    assert.equal(sessions.length, 3);
    assert.equal(sessions.filter((s) => s.canceled).length, 1);
    assert.ok(sessions.every((s) => !s.log));
    const data = { outcome: "win", minutes: 88, note: "Only our coaches", score: "2–1" };
    await player("put", path, data, 403);
    await peer("put", path, data, 403);
    await visitor("put", log(c, first), data, 409);
    for (const id of [cancel, decline, future]) await manager("put", log(a, id), data, 409);
    for (const record of [
      { outcome: "notes" },
      { outcome: "missed", minutes: 60 },
      { outcome: "played", score: "2-1" },
      { outcome: "placement", placement: 0 },
      { ...data, minutes: 1441 },
      { ...data, note: "a".repeat(2001) },
    ]) {
      await manager("put", path, record, 400);
    }
    await visitor("put", log(c, lobby), { outcome: "placement", placement: 7 }, 409);
    await visitor("put", log(c, lobby), { outcome: "placement", placement: 4 });
    assert.equal((await read(visitor, c))[0].log.placement, 4);
    await manager("put", path, data);
    await manager("put", path, data, 409);
    const saved = (await read(coach, a)).find((s) => s.id === first).log;
    assert.equal(saved.note, data.note);
    assert.doesNotMatch(
      JSON.stringify(await peer("get", "/teams/" + b + "/discovery")),
      /Only our coaches/,
    );
    assert.equal((await read(peer, b)).find((s) => s.id === first).log, null);
    assert.doesNotMatch(
      JSON.stringify(await peer("get", "/teams/" + b + "/activity/history")),
      /Only our coaches/,
    );
    assert.doesNotMatch(
      JSON.stringify(await player("get", "/teams/" + a + "/scrims?upcoming=false")),
      /Only our coaches/,
    );
    await manager("put", "/teams/" + a + "/scrims/" + first + "/opponents/" + b + "/review", {
      punctual: true,
      recommend: true,
      communication: true,
      note: "Managers only",
    });
    assert.doesNotMatch(JSON.stringify(await read(coach, a)), /Managers only/);
    assert.match(JSON.stringify(await read(manager, a)), /Managers only/);
    await coach("put", path, { outcome: "played", revision: saved.revision });
    await manager("put", path, { ...data, revision: saved.revision }, 409);
    await manager("delete", path, { revision: saved.revision }, 409);
    const edited = (await manager("get", history)).entries.find(
      (s) => s.id === first && s.kind === "scrims",
    ).log;
    assert.equal(edited.outcome, "played");
    await manager("delete", path, { revision: edited.revision });
    assert.equal((await read(manager, a)).find((s) => s.id === first).log, null);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
