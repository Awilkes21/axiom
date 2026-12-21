import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import request from "supertest";
import { issueSession } from "../src/services/sessions.js";
import { runDiscordBatch } from "../src/services/discord-worker.js";

test("Discord permissions, private settings and delivery for a full booking lifecycle", async () => {
  assert.ok(process.env.TEST_DATABASE_URL, "Run only against a migrated disposable database");
  process.env.DB_URL = process.env.TEST_DATABASE_URL;
  process.env.FRONTEND_ORIGIN = "https://axiom.example";
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool;
  const db = await pool.connect();
  app.locals.pool = db;
  const sql = async (query, ...params) => (await db.query(query, params)).rows;
  const insert = async (query, ...params) =>
    (await sql(query + " RETURNING id", ...params))[0].id;
  try {
    await db.query("BEGIN");
    const title = await insert("INSERT INTO titles(name) VALUES($1)", randomUUID());
    const host = await insert("INSERT INTO teams(title_id,name) VALUES($1,'Fixture')", title);
    const rival = await insert(
      "INSERT INTO teams(title_id,name) VALUES($1,'@everyone *Rival*')",
      title,
    );
    const guest = await insert("INSERT INTO teams(title_id,name) VALUES($1,'Guest')", title);
    const user = await insert(
      "INSERT INTO accounts(email,password_hash) VALUES($1,'test')",
      randomUUID() + "@example.test",
    );
    const base = "/teams/" + host + "/discord";
    const token = await issueSession(app.locals, user, "test");
    const secret = "x".repeat(60);
    const hook = "https://discord.com/api/webhooks/";
    const scheduleId = "111111111111111111",
      staffId = "222222222222222222";
    const schedule = {
      url: hook + scheduleId + "/" + secret,
      events: ["confirmed", "changed", "canceled"],
      reminders: [30],
    };
    const managers = {
      url: hook + staffId + "/" + secret,
      events: ["invitation", "application", "offer"],
    };
    const sent = [];
    let status = 200;
    let calls = 0;
    app.locals.discordFetch = async (url, opts) => {
      calls++;
      const id = url.split("/")[6];
      assert.equal(opts.redirect, "error");
      assert.equal(
        url,
        "https://discord.com/api/v10/webhooks/" +
          id +
          "/" +
          secret +
          (opts.body ? "?wait=true" : ""),
      );
      if (status !== 200) return Response.json({ retry_after: 31, message: secret }, { status });
      if (!opts.body)
        return Response.json({
          id,
          type: 1,
          guild_id: "333333333333333333",
          channel_id: id,
          name: "Fixture hook",
        });
      const body = JSON.parse(opts.body);
      sent.push({ ...body, id });
      return Response.json({ id: "test" });
    };
    const tick = () => runDiscordBatch(db, app.locals.discordFetch);
    const api = async (method, path = "", body, expected = 200) => {
      const pending = request(app)[method](base + path);
      const res = await pending.auth(token, { type: "bearer" }).send(body);
      assert.equal(res.status, expected, res.text);
      assert.ok(!res.text.includes(secret) && !res.text.includes("encrypted_url"));
      return res.body;
    };
    await request(app).get(base).expect(401);
    await sql(
      "INSERT INTO team_memberships(account_id,team_id,role) VALUES($1,$2,'player')",
      user,
      host,
    );
    await api("get", "", undefined, 403);
    await api("put", "/schedule", schedule, 403);
    await sql("UPDATE team_memberships SET role='manager' WHERE team_id=$1", host);
    delete process.env.DISCORD_WEBHOOK_KEY;
    assert.equal((await api("get")).enabled, false);
    await api("put", "/schedule", schedule, 503);
    process.env.DISCORD_WEBHOOK_KEY = randomBytes(32).toString("base64");
    for (const url of [
      schedule.url.replace("discord.com", "discord.com.example"),
      schedule.url + "?redirect",
      "http://127.0.0.1/",
    ]) {
      await api("put", "/schedule", { ...schedule, url }, 400);
    }
    await api("put", "/schedule", managers, 400);
    await api("put", "/schedule", { ...schedule, reminders: [1] }, 400);
    assert.equal(calls, 0);
    await api("put", "/schedule", schedule);
    await sql("SAVEPOINT duplicate");
    await api("put", "/managers", { ...managers, url: schedule.url }, 409);
    await sql("ROLLBACK TO duplicate");
    await api("put", "/managers", managers);
    assert.equal((await api("get")).connections.length, 2);
    assert.ok(
      (await sql("SELECT encrypted_url FROM discord_connections WHERE team_id=$1", host)).every(
        (row) => !row.encrypted_url.includes(secret),
      ),
    );
    assert.equal(sent.length, 0);
    await api("post", "/schedule/test");
    assert.match(sent.pop().content, /Test message/);

    // Start with a direct invitation, then approve, move and cancel it.
    const start = new Date(Math.floor(Date.now() / 60000) * 60000 + 29 * 60000);
    const scrim = await insert(
      `INSERT INTO scrims(team1_id,team2_id,requested_by_team_id,scheduled_at)
 VALUES($1,$2,$2,$3)`,
      host,
      rival,
      start.toISOString(),
    );
    await tick();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, staffId);
    assert.match(sent.pop().content, /Scrim invitation/);
    await sql("UPDATE scrims SET status='confirmed' WHERE id=$1", scrim);
    await tick();
    await tick();
    assert.equal(sent.length, 2);
    assert.match(sent[0].content, /Scrim confirmed/);
    assert.match(sent[1].content, /Practice reminder/);
    for (const post of sent) {
      assert.ok(post.content.includes("<t:" + start.getTime() / 1000 + ":F>"));
      assert.ok(post.content.includes("scrimId=" + scrim + "&teamId=" + host));
      assert.ok(!post.content.includes("*Rival*"));
      assert.deepEqual(post.allowed_mentions.parse, []);
      assert.equal(post.id, scheduleId);
    }
    sent.length = 0;
    await sql("UPDATE scrims SET scheduled_at=scheduled_at+interval '1 day' WHERE id=$1", scrim);
    status = 429;
    await tick();
    assert.equal(sent.length, 0);
    assert.ok(
      (
        await sql(
          "SELECT FROM discord_jobs WHERE scrim_id=$1 AND NOT done AND due_at>=now()+interval '31 seconds'",
          scrim,
        )
      ).length,
    );
    status = 200;
    await sql("UPDATE discord_jobs SET due_at=now() WHERE scrim_id=$1", scrim);
    await tick();
    assert.match(sent.pop().content, /Scrim updated[\s\S]+Previously/);
    await sql("UPDATE scrims SET scheduled_at=scheduled_at+interval '1 day' WHERE id=$1", scrim);
    await sql("UPDATE scrims SET status='canceled' WHERE id=$1", scrim);
    await tick();
    assert.equal(sent.length, 1);
    assert.match(sent.pop().content, /Scrim canceled/);

    const post = await insert(
      `INSERT INTO scrim_posts(host_team_id,title_id,starts_at,ends_at,created_by_account_id)
 VALUES($1,$2,$3,$3::timestamp+interval '1 hour',$4)`,
      host,
      title,
      start.toISOString(),
      user,
    );
    const apply = () =>
      insert(
        `INSERT INTO scrim_applications(scrim_post_id,requesting_team_id,requested_by_account_id,message)
 VALUES($1,$2,$3,'private note')`,
        post,
        rival,
        user,
      );
    const application = await apply();
    await tick();
    assert.equal(sent[0].id, staffId);
    assert.ok(!sent[0].content.includes("private note"));
    assert.match(sent.pop().content, /New application/);
    await sql("UPDATE scrim_applications SET status='withdrawn' WHERE id=$1", application);
    const second = await apply();
    await sql("UPDATE scrim_applications SET status='withdrawn' WHERE id=$1", second);
    const offer = async (previousId) =>
      insert(
        `INSERT INTO practice_offers(proposer,participants,approvals,refs,changes,expires_at,previous_id)
 VALUES ($1,ARRAY[$1,$2]::int[],ARRAY[$1]::int[],'{}',$3,$4,$5)`,
        rival,
        host,
        JSON.stringify([{ start, end: new Date(+start + 3600000) }]),
        start.toISOString(),
        previousId,
      );
    const first = await offer(null);
    await sql("UPDATE practice_offers SET status='superseded' WHERE id=$1", first);
    await offer(first);
    await tick();
    assert.equal(sent.length, 1);
    assert.match(sent.pop().content, /Counteroffer/);

    // The third team in an arbitrary lobby gets its own confirmation.
    const lobby = await insert(
      `INSERT INTO scrims(team1_id,team2_id,status,scheduled_at,format)
 VALUES($1,$2,'confirmed',$3,'{"teamCount":12,"name":"Relay"}')`,
      guest,
      rival,
      start.toISOString(),
    );
    await sql("INSERT INTO scrim_guests VALUES($1,$2)", lobby, host);
    await api("put", "/schedule", { events: ["confirmed", "canceled"], reminders: [] });
    await tick();
    assert.equal(sent.length, 1);
    assert.match(sent.pop().content, /Relay/);
    await sql("UPDATE scrims SET status='canceled' WHERE id=$1", lobby);
    status = 404;
    await tick();
    const current = (await api("get")).connections.find((c) => c.audience === "schedule");
    assert.equal(current.paused, true);
    status = 200;
    await api("put", "/schedule", schedule);
    // A replacement cannot inherit queued events intended for another channel.
    await apply();
    await api("put", "/managers", managers);
    await tick();
    assert.equal(sent.length, 0);
    // A changed encryption key must fail closed, without contacting Discord.
    const before = calls;
    process.env.DISCORD_WEBHOOK_KEY = randomBytes(32).toString("base64");
    await api("post", "/schedule/test", undefined, 409);
    assert.equal(calls, before);
    await api("delete", "/schedule");
    await api("delete", "/managers");
    assert.equal((await api("get")).connections.length, 0);
    assert.equal(
      (await sql("SELECT FROM discord_jobs WHERE scrim_id=ANY($1::int[])", [lobby, scrim]))
        .length,
      0,
    );
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
