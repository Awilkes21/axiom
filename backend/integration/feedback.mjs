import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { issueSession } from "../src/services/sessions.js";

test("completed practice feedback, review privacy and independent report decisions", async () => {
  assert.ok(process.env.TEST_DATABASE_URL, "Use a disposable migrated database");
  process.env.DB_URL = process.env.TEST_DATABASE_URL;
  delete process.env.MODERATOR_ACCOUNT_IDS;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool;
  const db = await pool.connect();
  app.locals.pool = db;
  const sql = async (q, ...args) => (await db.query(q, args)).rows;
  const insert = async (q, ...args) => (await sql(q + " RETURNING id", ...args))[0].id;
  try {
    await db.query("BEGIN");
    const title = await insert("INSERT INTO titles(name) VALUES($1)", randomUUID());
    const account = () =>
      insert(
        "INSERT INTO accounts(email,password_hash) VALUES($1,'test')",
        randomUUID() + "@example.test",
      );
    const moderator = await account(),
      player = await account();
    const teams = [],
      managers = [];
    for (let i = 0; i < 5; i++) {
      teams.push(
        await insert(
          "INSERT INTO teams(title_id,name,visibility) VALUES($1,$2,'public')",
          title,
          "Test team " + i,
        ),
      );
      managers.push(await account());
      await sql(
        "INSERT INTO team_memberships(account_id,team_id,role) VALUES($1,$2,'manager')",
        managers[i],
        teams[i],
      );
    }
    const [target, first, guest, third, absent] = teams;
    const [owner, author, visitor, last] = managers;
    await sql(
      "INSERT INTO team_memberships(account_id,team_id,role) VALUES($1,$2,'player')",
      player,
      first,
    );
    const call = async (user, method, path, body, status = 200) => {
      const token = await issueSession(app.locals, user, "test");
      const req = request(app)[method](path);
      const result = await req.auth(token, { type: "bearer" }).send(body);
      assert.equal(result.status, status, path + " " + result.text.slice(0, 300));
      return result.body;
    };
    const book = (opponent, days, status = "confirmed") =>
      insert(
        `INSERT INTO scrims(team1_id,team2_id,scheduled_at,status,format)
 VALUES($1,$2,(now() AT TIME ZONE 'UTC')-make_interval(days=>$3),$4,'{"name":"Race","teamCount":8}')`,
        target,
        opponent,
        days,
        status,
      );
    const scrim = await book(first, 4);
    await sql("INSERT INTO scrim_guests VALUES($1,$2)", scrim, guest);
    const path = (from = first, opponent = target, id = scrim) =>
      "/teams/" + from + "/scrims/" + id + "/opponents/" + opponent;
    const review = {
      recommend: true,
      punctual: true,
      communication: false,
      note: "managers only",
    };
    const profile = async () =>
      (await call(player, "get", "/teams/" + target + "/competition")).team;
    const history = (id = first) => "/teams/" + id + "/activity/history";
    const submit = (who = author, route = path(), status = 200, data = review) =>
      call(who, "put", route + "/review", data, status);
    await request(app)
      .put(path() + "/review")
      .send(review)
      .expect(401);
    await submit(player, path(), 403);
    await submit(author, path(first, first), 400);
    await submit(author, path(first, absent), 409);
    await submit(author, path(), 400, { ...review, recommend: 1 });
    for (const id of [
      await book(first, -1),
      await book(first, 0),
      await book(first, 7, "pending"),
      await book(first, 8, "canceled"),
    ]) {
      await submit(author, path(first, target, id), 409);
    }
    await submit();
    await submit(visitor, path(guest));
    assert.equal((await profile()).reviews, null);
    const match = await book(third, 6);
    await submit(last, path(third, target, match));
    assert.deepEqual((await profile()).reviews, {
      total: 3,
      recommend: 3,
      punctual: 3,
      communication: 0,
    });
    const newer = await book(first, 1);
    await submit(author, path(first, target, newer), 200, { ...review, recommend: false });
    await submit();
    assert.equal((await profile()).reviews.recommend, 2);
    await call(author, "delete", path(first, target, newer) + "/review");
    assert.equal((await profile()).reviews.recommend, 3);
    assert.equal(
      (await call(author, "get", history() + "?filter=completed")).entries.find(
        (row) => row.id === scrim,
      ).feedback.length,
      2,
    );
    await call(player, "get", history(), undefined, 403);
    await sql(
      "INSERT INTO team_memberships(account_id,team_id,role) VALUES($1,$2,'sub')",
      author,
      guest,
    );
    await submit(author, path(first, guest), 409);
    const own = (await call(author, "get", history())).entries.find((row) => row.id === scrim);
    assert.equal(own.feedback.length, 1);
    assert.equal(own.feedback[0].review.note, review.note);

    const report = { reason: "conduct", details: "sensitive incident description" };
    const queue = "/moderation/reports";
    await call(author, "post", path() + "/report", { ...report, details: "    " }, 400);
    await call(player, "post", path() + "/report", report, 403);
    await call(author, "post", path(first, absent) + "/report", report, 409);
    const { id } = await call(author, "post", path() + "/report", report, 201);
    await call(author, "post", path() + "/report", report, 409);
    await call(author, "get", queue, undefined, 403);
    process.env.MODERATOR_ACCOUNT_IDS = [owner, moderator, author].join(",");
    assert.equal((await call(moderator, "get", "/profile")).user.moderator, true);
    for (const party of [author, owner]) {
      assert.ok(!(await call(party, "get", queue)).reports.some((r) => r.id === id));
      await call(
        party,
        "patch",
        queue + "/" + id,
        { previous: "open", status: "reviewing" },
        409,
      );
    }
    const change = (previous, status, decision, expected) =>
      call(moderator, "patch", queue + "/" + id, { previous, status, decision }, expected);
    await change("open", "reviewing");
    await change("open", "resolved", "stale update", 409);
    await change("reviewing", "resolved", "", 400);
    await change("reviewing", "resolved", "internal finding");
    const cases = await call(moderator, "get", queue + "?closed=true");
    assert.equal(cases.reports.find((r) => r.id === id).decision, "internal finding");
    const filed = await call(author, "get", history() + "?filter=reports");
    assert.equal(filed.entries[0].feedback[0].report.status, "resolved");
    assert.ok(!JSON.stringify(filed).includes("internal finding"));
    for (const data of [
      await call(owner, "get", history(target)),
      await profile(),
      await call(owner, "get", "/teams/" + target + "/discovery"),
    ]) {
      const json = JSON.stringify(data);
      assert.ok(
        !json.includes(review.note) &&
          !json.includes(report.details) &&
          !json.includes("internal finding"),
      );
    }
    assert.equal((await profile()).reviews.total, 3);
    await call(visitor, "delete", path(guest) + "/review");
    assert.equal((await profile()).reviews, null);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
