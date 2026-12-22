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
    // Membership in one lobby allows only that shared encounter, not the
    // team's history with other opponents.
    const outsider = await user(await team(), "player");
    const calendar = "/teams/" + a + "/scrims?upcoming=false";
    for (const route of [calendar, "/scrims?teamId=" + a]) {
      assert.deepEqual(
        (await outsider("get", route)).scrims.map((s) => s.id),
        [future],
      );
      assert.deepEqual(
        (await visitor("get", route)).scrims.map((s) => s.id),
        [lobby, future],
      );
      assert.ok((await player("get", route)).scrims.some((s) => s.id === first));
    }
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
    const cancelFuture = "/scrims/" + future + "/cancel";
    await manager("post", cancelFuture, { teamId: b }, 403);
    await manager("post", cancelFuture, { teamId: a });
    await peer("post", cancelFuture, { teamId: b }, 409);
    assert.deepEqual(
      await query(
        "SELECT team_id FROM practice_commitments WHERE scrim_id=$1 AND canceled",
        future,
      ),
      [{ team_id: a }],
    );
    await manager("post", "/scrims/" + first + "/cancel", { teamId: a }, 409);

    const target = await team(),
      third = await team();
    const profile = async () =>
      (await peer("get", "/teams/" + target + "/competition")).team.reliability;
    const requestFrom = async (sender, days, minutes, confirmed = true) => {
      const id = await insert(
        `INSERT INTO scrims(team1_id,team2_id,scheduled_at,status,requested_by_team_id)
        VALUES ($1,$2,(now() AT TIME ZONE 'UTC')-make_interval(days=>$3),'pending',$1)`,
        sender,
        target,
        days + 14, // keep these fixtures clear of the earlier lobby
      );
      if (confirmed) await query("UPDATE scrims SET status='confirmed' WHERE id=$1", id);
      await query(
        `UPDATE practice_requests SET received_at=starts_at-interval '12 hours',
        replied_at=CASE WHEN $2::int IS NOT NULL THEN starts_at-interval '12 hours'+make_interval(mins=>$2) END
        WHERE scrim_id=$1`,
        id,
        minutes,
      );
      return id;
    };
    await requestFrom(a, 100, 5);
    await requestFrom(a, 9, 10);
    await requestFrom(a, 8, 50);
    await requestFrom(b, 7, 20);
    await requestFrom(b, 6, 30);
    await requestFrom(a, 5, 40);
    assert.equal(await profile(), null);
    await requestFrom(third, 4, null, false);
    assert.deepEqual(await profile(), {
      responses: { requests: 6, replies: 5, medianSeconds: null },
      bookings: null,
    });
    const self = await requestFrom(third, 3, 60);
    const other = await requestFrom(b, 2, 70);
    for (const [scrim, actor] of [
      [self, target],
      [other, b],
    ]) {
      await query("UPDATE scrims SET status='canceled' WHERE id=$1", scrim);
      await query(
        "UPDATE practice_commitments SET canceled=true WHERE scrim_id=$1 AND team_id=$2",
        scrim,
        actor,
      );
    }
    const withdrawn = await requestFrom(a, 1, null, false);
    await query("UPDATE scrims SET status='canceled' WHERE id=$1", withdrawn);
    await requestFrom(third, 4, null, false); // same opponent and day
    const shortNotice = await requestFrom(third, 12, null, false);
    await query(
      "UPDATE practice_requests SET received_at=starts_at-interval '5 minutes' WHERE scrim_id=$1",
      shortNotice,
    );
    const hostAccount = (
      await query("SELECT account_id FROM team_memberships WHERE team_id=$1", a)
    )[0].account_id;
    const post = await insert(
      `INSERT INTO scrim_posts(host_team_id,title_id,starts_at,ends_at,created_by_account_id)
      SELECT id,title_id,now()-interval '28 days',now()-interval '27 days', $2 FROM teams WHERE id=$1`,
      target,
      hostAccount,
    );
    const autoClosed = await insert(
      `INSERT INTO scrim_applications(scrim_post_id,requesting_team_id,requested_by_account_id) VALUES($1,$2,$3)`,
      post,
      a,
      hostAccount,
    );
    await query(
      "UPDATE practice_requests SET received_at=starts_at-interval '1 day' WHERE application_id=$1",
      autoClosed,
    );
    await query("UPDATE scrim_applications SET status='rejected' WHERE id=$1", autoClosed);
    const expected = {
      responses: { requests: 8, replies: 7, medianSeconds: 2400 },
      bookings: { bookings: 6, canceled: 1 },
    };
    assert.deepEqual(await profile(), expected);
    const directory = await player("get", "/teams/" + a + "/discovery");
    assert.deepEqual(directory.teams.find((t) => t.id === target).reliability, expected);
    await query("UPDATE teams SET visibility='private' WHERE id=$1", target);
    await peer("get", "/teams/" + target + "/competition", undefined, 404);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
