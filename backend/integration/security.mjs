import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import request from "supertest";

test(
  "release API uses a restricted database role",
  { skip: !process.env.TEST_RUNTIME_URL },
  async () => {
    const db = new pg.Client({ connectionString: process.env.TEST_RUNTIME_URL });
    await db.connect();
    try {
      const {
        rows: [permissions],
      } = await db.query(`
      SELECT current_user AS name, rolsuper, rolcreatedb, rolcreaterole,
        has_schema_privilege('public','CREATE') AS ddl,
        has_table_privilege('schema_migrations','UPDATE') AS migrations,
        has_table_privilege('titles','DELETE') AS catalog,
        has_table_privilege('team_memberships','UPDATE') AS roster
        FROM pg_roles WHERE rolname=current_user`);
      assert.deepEqual(permissions, {
        name: "axiom_app",
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        ddl: false,
        migrations: false,
        catalog: false,
        roster: true,
      });
    } finally {
      await db.end();
    }
  },
);

test("browser and API sessions, roster boundaries and account lifecycle", async () => {
  assert.ok(process.env.TEST_DATABASE_URL);
  process.env.DB_URL = process.env.TEST_DATABASE_URL;
  delete process.env.WEBSOCKET_EVENTS_URL;
  const origin = "https://app.example.test";
  process.env.FRONTEND_ORIGIN = origin;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool;
  const db = await pool.connect();
  app.locals.pool = db;
  const api = request(app);
  const web = { Origin: origin, "X-Axiom-Client": "web" };
  const email = randomUUID() + "@example.test";
  const password = randomUUID();
  const credentials = { email, password, displayName: "Rook" };
  try {
    await db.query("BEGIN");
    await api
      .post("/auth/signup")
      .set(web)
      .send({ ...credentials, password: "short" })
      .expect(400);
    await api
      .post("/auth/signup")
      .set(web)
      .send({ ...credentials, password: "界".repeat(25) })
      .expect(400);
    const signed = await api.post("/auth/signup").set(web).send(credentials).expect(201);
    assert.equal(signed.body.token, undefined);
    const session = signed.headers["set-cookie"][0];
    assert.match(session, /^__Host-axiom=/);
    for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"])
      assert.ok(session.includes(flag));
    const cookie = { Cookie: session.split(";")[0] };
    await api.get("/profile").set(cookie).expect("Cache-Control", "no-store").expect(200);
    await api
      .patch("/profile")
      .set(cookie)
      .set("Origin", origin)
      .send({ bio: "test" })
      .expect(403);
    await api
      .patch("/profile")
      .set(cookie)
      .set(web)
      .set("Origin", "https://elsewhere.example.test")
      .send({ bio: "test" })
      .expect(403);
    await api.patch("/profile").set(cookie).set(web).send({ bio: "test" }).expect(200);
    await api
      .patch("/profile")
      .set(cookie)
      .set(web)
      .send({ email: "x@example.test" })
      .expect(403);
    await api
      .delete("/profile")
      .set(cookie)
      .set(web)
      .send({ currentPassword: "incorrect" })
      .expect(403);
    const login = async (value = password) => {
      const { body } = await api
        .post("/auth/login")
        .send({ email: email.toUpperCase(), password: value })
        .expect(200);
      return { Authorization: "Bearer " + body.token };
    };
    const owner = await login();
    await api.post("/auth/logout").set(cookie).set(web).expect(200);
    await api.get("/profile").set(cookie).expect(401);
    await api.get("/profile").set(owner).expect(200);
    const {
      rows: [game],
    } = await db.query("INSERT INTO titles(name) VALUES($1) RETURNING id", [randomUUID()]);
    const {
      body: { team },
    } = await api.post("/teams").set(owner).send({ name: "Rooks", titleId: game.id }).expect(201);
    const path = "/teams/" + team.id;
    const otherEmail = randomUUID() + "@example.test";
    const { body: guest } = await api
      .post("/auth/signup")
      .send({ email: otherEmail, password: randomUUID() })
      .expect(201);
    const player = { Authorization: "Bearer " + guest.token };
    await api.get(path).set(player).expect(403);
    await api
      .get(path + "/availability")
      .set(player)
      .expect(403);
    await api.get("/accounts/search?q=rook").set(player).expect(403);
    const partial = await api
      .get("/accounts/search")
      .query({ q: otherEmail.slice(0, 10) })
      .set(owner)
      .expect(200);
    assert.deepEqual(partial.body.accounts, []);
    const exact = await api
      .get("/accounts/search")
      .query({ q: otherEmail })
      .set(owner)
      .expect(200);
    assert.deepEqual(exact.body.accounts, [{ id: guest.user.id, displayName: null }]);
    const {
      body: { invitation },
    } = await api
      .post(path + "/members")
      .set(owner)
      .send({ accountId: guest.user.id, role: "player" })
      .expect(201);
    await api.get(path).set(player).expect(403);
    const respond = "/team-invitations/" + invitation.id + "/respond";
    await api.post(respond).set(owner).send({ decision: "accepted" }).expect(403);
    await api.post(respond).set(player).send({ decision: "accepted" }).expect(200);
    await api.post(respond).set(player).send({ decision: "declined" }).expect(409);
    const roster = await api.get(path).set(player).expect(200);
    assert.equal(roster.body.members.length, 2);
    assert.ok(roster.body.members.every((m) => !("email" in m)));
    await api
      .patch(path + "/members/" + guest.user.id + "/role")
      .set(player)
      .send({ role: "admin" })
      .expect(403);
    await api
      .get(path + "/discord")
      .set(player)
      .expect(403);
    await api.get("/moderation/reports").set(player).expect(403);
    const opponent = (
      await db.query("INSERT INTO teams(title_id,name) VALUES($1,'opponents') RETURNING id", [
        game.id,
      ])
    ).rows[0].id;
    const scrim = (
      await db.query(
        "INSERT INTO scrims(team1_id,team2_id,scheduled_at,status,requested_by_team_id) VALUES($1,$2,now()+interval '1 day','pending',$1) RETURNING id",
        [opponent, team.id],
      )
    ).rows[0].id;
    await api
      .post("/scrims/" + scrim + "/respond")
      .set(player)
      .send({ decision: "accepted" })
      .expect(403);
    await api
      .patch(path + "/members/" + guest.user.id + "/role")
      .set(owner)
      .send({ role: "manager" })
      .expect(200);
    await api
      .post("/scrims/" + scrim + "/respond")
      .set(player)
      .send({ decision: "accepted" })
      .expect(200);
    const { body: third } = await api
      .post("/auth/signup")
      .send({ email: randomUUID() + "@example.test", password: randomUUID() })
      .expect(201);
    await api
      .post(path + "/invitations")
      .set(player)
      .send({ accountId: third.user.id, role: "admin" })
      .expect(403);
    const pending = await api
      .post(path + "/invitations")
      .set(player)
      .send({ accountId: third.user.id, role: "coach" })
      .expect(201);
    await api
      .delete(path + "/members/" + guest.user.id)
      .set(owner)
      .expect(200);
    await api.get(path).set(player).expect(403);
    await api
      .post("/team-invitations/" + pending.body.invitation.id + "/respond")
      .auth(third.token, { type: "bearer" })
      .send({ decision: "accepted" })
      .expect(409);
    const other = await login();
    const replacement = randomUUID();
    await api
      .patch("/profile")
      .set(owner)
      .send({ password: replacement, currentPassword: password })
      .expect(200);
    for (const client of [owner, other]) await api.get("/profile").set(client).expect(401);
    const expiring = await login(replacement);
    await db.query("UPDATE auth_sessions SET expires_at=now() WHERE account_id=$1", [
      signed.body.user.id,
    ]);
    await api.get("/profile").set(expiring).expect(401);
    const fresh = await login(replacement);
    await db.query("SAVEPOINT last_admin");
    await api.delete("/profile").set(fresh).send({ currentPassword: replacement }).expect(409);
    await db.query("ROLLBACK TO last_admin");
    await api.get(path).set(fresh).expect(200);
    await api.delete(path).set(fresh).expect(200);
    await api.delete("/profile").set(fresh).send({ currentPassword: replacement }).expect(200);
    await api.get("/profile").set(fresh).expect(401);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
