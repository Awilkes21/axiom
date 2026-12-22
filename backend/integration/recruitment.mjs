import assert from "node:assert/strict";
import test from "node:test";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { issueSession } from "../src/services/sessions.js";

test("opt-in, game-scoped profiles and private roster applications with runtime permissions", async () => {
  assert.ok(process.env.TEST_DATABASE_URL);
  process.env.DB_URL = process.env.TEST_RUNTIME_URL || process.env.TEST_DATABASE_URL;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool,
    db = await pool.connect(),
    api = request(app);
  app.locals.pool = db;
  const query = (...args) => db.query(...args);
  async function user() {
    const {
      rows: [{ id }],
    } = await query(
      "INSERT INTO accounts(email,password_hash,display_name,bio,discord_handle) VALUES($1,'fixture',$2,'secret bio','secret discord') RETURNING id",
      [randomUUID() + "@example.test", randomUUID()],
    );
    const token = await issueSession(app.locals, id, "fixture");
    const call = (method, path, body, status = 200) =>
      api[method]("/recruitment" + path)
        .auth(token, { type: "bearer" })
        .send(body)
        .expect(status)
        .then((r) => r.body);
    return {
      id,
      token,
      get: (path, status) => call("get", path, undefined, status),
      post: (path, body, status) => call("post", path, body, status),
      remove: (path, status) => call("delete", path, undefined, status),
      act: (id, decision, status, role) =>
        call("patch", "/applications/" + id, { decision, role }, status),
    };
  }
  try {
    await query("BEGIN");
    const owner = await user(),
      manager = await user(),
      player = await user(),
      stranger = await user();
    const {
      rows: [{ id: teamId, title_id: titleId }],
    } = await query(
      "INSERT INTO teams(name,title_id,visibility) SELECT $1,id,'public' FROM titles LIMIT 1 RETURNING id,title_id",
      [randomUUID()],
    );
    await query(
      "INSERT INTO team_memberships(account_id,team_id,role) VALUES ($1,$3,'admin'),($2,$3,'manager')",
      [owner.id, manager.id, teamId],
    );
    const fields = {
      titleId,
      roles: "Flex",
      level: "Regional league",
      region: "Nordic",
      schedule: "Evenings",
      description: randomUUID(),
    };
    const profile = "/players/" + player.id;
    const getMine = "/applications",
      inbox = getMine + "?teamId=" + teamId;
    await api.get("/recruitment?kind=players").expect(401);
    await player.get("/?kind=players&page=-1", 400);
    await owner.get(profile, 404);
    await player.post("/listings", { ...fields, roles: " " }, 400);
    const listing = await player.post("/listings", {
      ...fields,
      accountId: owner.id,
      looking: false,
    });
    await player.get("/players/" + owner.id, 404);
    const details = await owner.get(profile);
    assert.equal(details.listings[0].accountId, player.id);
    assert.doesNotMatch(JSON.stringify(details), /secret|@example.test/);
    assert.equal((await owner.get("/?kind=players&q=" + fields.description)).items.length, 0);
    assert.deepEqual(await player.post("/listings", fields), listing);
    assert.equal(
      (await owner.get("/?kind=players&region=nord&roles=FLEX&q=" + fields.description)).items[0]
        .id,
      listing.id,
    );
    await stranger.remove("/listings/" + listing.id, 404);
    await player.remove("/listings/" + listing.id);
    await owner.get(profile, 404);
    await player.post("/listings", { ...fields, teamId }, 403);
    const opening = await manager.post("/listings", { ...fields, teamId });
    const path = "/listings/" + opening.id;
    const apply = () => player.post(path + "/apply", { note: "Private tryout request" }, 201);
    await manager.post(path + "/apply", { note: "Already here" }, 409);
    const a = await apply();
    await player.post(path + "/apply", { note: "Again" }, 409);
    await stranger.get(inbox, 403);
    await stranger.act(a.id, "invite", 409);
    await owner.act(a.id, "withdraw", 409);
    assert.equal((await owner.get(inbox)).items[0].note, "Private tryout request");
    assert.equal((await stranger.get(getMine)).items.length, 0);
    assert.equal((await owner.get("/mine")).managed[0].pending, 1);
    await player.act(a.id, "withdraw");
    assert.equal((await owner.get(inbox)).items.length, 0);
    await manager.act(a.id, "invite", 409);
    const b = await apply();
    await manager.act(b.id, "decline");
    assert.equal((await player.get(getMine)).items.find((r) => r.id === b.id).status, "declined");
    await owner.remove(path);
    const fresh = await owner.post("/listings", { ...fields, teamId });
    const applyAgain = () =>
      player.post("/listings/" + fresh.id + "/apply", { note: "New request" }, 201);
    const c = await applyAgain();
    await manager.act(c.id, "invite", 400, "admin");
    await query("UPDATE team_memberships SET role='player' WHERE account_id=$1", [manager.id]);
    await manager.act(c.id, "invite", 409);
    await manager.get(inbox, 403);
    await owner.act(c.id, "invite", 200, "sub");
    await owner.act(c.id, "decline", 409);
    assert.equal((await player.get(getMine)).items.find((r) => r.id === c.id).status, "invited");
    assert.equal(
      (await query("SELECT FROM team_memberships WHERE account_id=$1", [player.id])).rowCount,
      0,
    );
    const {
      rows: [invite],
    } = await query("SELECT id FROM team_invitations WHERE invited_account_id=$1", [player.id]);
    await api
      .post("/team-invitations/" + invite.id + "/respond")
      .auth(player.token, { type: "bearer" })
      .send({ decision: "accepted" })
      .expect(200);
    assert.equal((await player.get(getMine)).items.find((r) => r.id === c.id).status, "joined");
    assert.equal(
      (await query("SELECT role FROM team_memberships WHERE account_id=$1", [player.id])).rows[0]
        .role,
      "sub",
    );
    await stranger.post("/listings/" + fresh.id + "/apply", { note: "Still waiting" }, 201);
    await query("UPDATE teams SET visibility='private' WHERE id=$1", [teamId]);
    assert.equal((await stranger.get(getMine)).items[0].status, "closed");
    assert.equal((await stranger.get("/teams/" + teamId)).listing, null);
    await owner.post("/listings", { ...fields, teamId }, 403);
    await query("UPDATE teams SET visibility='public' WHERE id=$1", [teamId]);
    assert.equal((await owner.get("/teams/" + teamId)).listing, null);
  } finally {
    await query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
