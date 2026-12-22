import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import request from "supertest";
import sharp from "sharp";
import { issueSession } from "../src/services/sessions.js";
import { googlePicture, discordPicture } from "../src/services/picture-image.js";

test("picture permissions, processing, provider previews and invalidation with the runtime role", async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL);
  process.env.DB_URL = process.env.TEST_RUNTIME_URL || process.env.TEST_DATABASE_URL;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool;
  const db = await pool.connect();
  app.locals.pool = db;
  const api = request(app);
  const query = (...args) => db.query(...args);
  async function account() {
    const {
      rows: [{ id }],
    } = await query(
      "INSERT INTO accounts(email,password_hash) VALUES($1,'fixture') RETURNING id",
      [randomUUID() + "@example.test"],
    );
    return {
      id,
      auth: { Authorization: "Bearer " + (await issueSession(app.locals, id, "fixture")) },
    };
  }
  try {
    await query("BEGIN");
    const admin = await account(),
      player = await account(),
      other = await account();
    const {
      rows: [team],
    } = await query(
      "INSERT INTO teams(name,title_id,visibility) SELECT $1,id,'private' FROM titles LIMIT 1 RETURNING id",
      [randomUUID()],
    );
    await query(
      "INSERT INTO team_memberships(team_id,account_id,role) VALUES($1,$2,'admin'),($1,$3,'player')",
      [team.id, admin.id, player.id],
    );
    const picture = "/profile/picture",
      logo = "/teams/" + team.id + "/picture";
    const image = await sharp({
      create: { width: 480, height: 360, channels: 3, background: "#be4380" },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const put = (user, path, data = image, mime = "image/jpeg") =>
      api.put(path).set(user.auth).type(mime).send(data);
    const lookup = async (user) =>
      (
        await api
          .post("/pictures/lookup")
          .set(user.auth)
          .send({ players: [admin.id], teams: [team.id] })
          .expect(200)
      ).body.versions;
    const thumb = (v) => "/pictures/" + v + "/thumbnail";
    await api.put(picture).expect(401);
    await put(admin, picture, Buffer.from("<svg/>"), "image/svg+xml").expect(415);
    await put(admin, picture, Buffer.from("<svg/>"), "image/png").expect(422);
    await put(admin, picture, Buffer.alloc(1048577)).expect(413);
    await put(admin, picture, image, "image/webp").expect(422);
    await put(player, logo).expect(403);
    await put(other, logo).expect(403);
    await api
      .post("/pictures/lookup")
      .set(admin.auth)
      .send({ players: Array(101).fill(1), teams: [] })
      .expect(400);
    const a = (await put(admin, picture).expect(200)).body.version;
    const b = (await put(admin, logo).expect(200)).body.version;
    assert.deepEqual(await lookup(player), { ["player:" + admin.id]: a, ["team:" + team.id]: b });
    assert.deepEqual(await lookup(other), {});
    await api.get(thumb(a)).expect(401);
    await api.get(thumb(b)).set(other.auth).expect(404);
    await api.get(thumb(a)).set(other.auth).expect(404);
    for (const [size, edge] of [
      ["thumbnail", 72],
      ["portrait", 320],
    ]) {
      const path = "/pictures/" + a + "/" + size;
      const response = await api.get(path).set(player.auth).expect(200);
      const meta = await sharp(response.body).metadata();
      assert.deepEqual(
        [meta.format, meta.width, meta.height, meta.exif],
        ["webp", edge, edge, undefined],
      );
      await api
        .get(path)
        .set(player.auth)
        .set("If-None-Match", response.headers.etag)
        .expect(304);
    }
    // A listing shows its host logo, never the private roster. A message
    // also grants that conversation's participants access to its author's photo.
    await query(
      `INSERT INTO scrim_posts(host_team_id,title_id,starts_at,ends_at,created_by_account_id)
      SELECT id,title_id,now()+interval '1 day',now()+interval '2 days',$2 FROM teams WHERE id=$1`,
      [team.id, admin.id],
    );
    assert.deepEqual(await lookup(other), { ["team:" + team.id]: b });
    await query("DELETE FROM scrim_posts WHERE host_team_id=$1", [team.id]);
    await api
      .get(thumb(b))
      .set(other.auth)
      .set("If-None-Match", '"' + b + '-thumbnail"')
      .expect(404);
    const {
      rows: [guest],
    } = await query(
      "INSERT INTO teams(name,title_id) SELECT $1,title_id FROM teams WHERE id=$2 RETURNING id",
      [randomUUID(), team.id],
    );
    await query("INSERT INTO team_memberships(team_id,account_id,role) VALUES($1,$2,'admin')", [
      guest.id,
      other.id,
    ]);
    const {
      rows: [thread],
    } = await query("INSERT INTO conversations(team1_id,team2_id) VALUES($1,$2) RETURNING id", [
      team.id,
      guest.id,
    ]);
    assert.deepEqual(await lookup(other), { ["team:" + team.id]: b });
    await query(
      "INSERT INTO conversation_messages(conversation_id,sender_team_id,sender_account_id,body) VALUES($1,$2,$3,'Ready')",
      [thread.id, team.id, admin.id],
    );
    assert.deepEqual(await lookup(other), await lookup(player));
    await query("DELETE FROM teams WHERE id=$1", [guest.id]);
    assert.deepEqual(await lookup(other), {});
    await query("UPDATE teams SET visibility='public' WHERE id=$1", [team.id]);
    assert.deepEqual(await lookup(other), await lookup(player));
    await query("UPDATE team_memberships SET role='manager' WHERE account_id=$1", [player.id]);
    const replacement = (await put(player, logo).expect(200)).body.version;
    assert.notEqual(replacement, b);
    await api.get(thumb(b)).set(admin.auth).expect(404);
    await query("UPDATE team_memberships SET role='player' WHERE account_id=$1", [player.id]);
    await api.delete(logo).set(player.auth).expect(403);
    assert.equal(await app.locals.pictures.remove(db, player.id, team.id), false);
    await api.get(thumb(replacement)).set(admin.auth).expect(200);
    await api.delete(logo).set(admin.auth).expect(200);
    await api.delete(picture).set(admin.auth).expect(200);
    assert.deepEqual(await lookup(admin), {});

    assert.equal(googlePicture("https://lh3.googleusercontent.com.example.test/photo"), null);
    assert.equal(discordPicture("123456789012345678", "../photo"), null);
    const hash = "a".repeat(32);
    const url = "/profile/picture/import/discord";
    await api.post(url).set(admin.auth).expect(404);
    await query(
      "INSERT INTO account_identities(account_id,provider,subject,picture_source) VALUES($1,'discord','123456789012345678',$2)",
      [admin.id, hash],
    );
    admin.auth.Authorization = "Bearer " + (await issueSession(app.locals, admin.id, "fixture"));
    t.mock.method(globalThis, "fetch", async (url, options) => {
      assert.equal(
        url,
        "https://cdn.discordapp.com/avatars/123456789012345678/" + hash + ".png?size=512",
      );
      assert.equal(options.redirect, "error");
      return new Response(image, { headers: { "Content-Type": "image/jpeg" } });
    });
    await api.post(url).set(player.auth).expect(404);
    const preview = await api.post(url).set(admin.auth).expect(200);
    assert.equal((await sharp(preview.body).metadata()).format, "webp");
    assert.deepEqual(await lookup(admin), {});
    await put(admin, picture, preview.body, "image/webp").expect(200);
    const finalLogo = (await put(admin, logo).expect(200)).body.version;
    await query("DELETE FROM teams WHERE id=$1", [team.id]);
    assert.equal(
      (await query("SELECT 1 FROM pictures WHERE version=$1", [finalLogo])).rowCount,
      0,
    );
    await query("DELETE FROM accounts WHERE id=$1", [admin.id]);
    assert.equal(
      (await query("SELECT 1 FROM pictures WHERE account_id=$1", [admin.id])).rowCount,
      0,
    );
  } finally {
    await query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
