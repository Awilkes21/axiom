import assert from "node:assert/strict";
import test from "node:test";
import request from "supertest";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { googleProvider } from "../src/services/google.service.js";

test("Google sign-in binds verified subjects, one-time browser challenges and explicit links", async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL);
  process.env.DB_URL = process.env.TEST_RUNTIME_URL || process.env.TEST_DATABASE_URL;
  process.env.FRONTEND_ORIGIN = "https://app.example.test";
  delete process.env.GOOGLE_CLIENT_ID;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool;
  const db = await pool.connect();
  app.locals.pool = db;
  const api = request(app);
  const web = { Origin: process.env.FRONTEND_ORIGIN, "X-Axiom-Client": "web" };
  const id = randomUUID();
  const address = randomUUID() + "@example.test";
  const clientId = "test-client.apps.googleusercontent.com";
  // Only replace the provider's network lookup. Exercise the official library's
  // token verification with a disposable test issuer and signed fixtures.
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  t.mock.method(OAuth2Client.prototype, "getFederatedSignonCertsAsync", async () => ({
    certs: { fixture: publicKey.export({ type: "spki", format: "pem" }) },
  }));
  const start = async (purpose = "signin", override = {}) => {
    const response = await api
      .post("/auth/google/challenge")
      .set(web)
      .send({ purpose })
      .expect(200);
    assert.equal(response.body.clientId, clientId);
    const cookie = response.headers["set-cookie"][0];
    assert.match(cookie, /HttpOnly/);
    const credential = jwt.sign(
      {
        aud: clientId,
        iss: "https://accounts.google.com",
        exp: Math.floor(Date.now() / 1000) + 3600,
        email: address,
        sub: id,
        email_verified: true,
        name: "Private name",
        picture: "https://lh3.googleusercontent.com/a/test=s96-c",
        nonce: response.body.nonce,
        ...override,
      },
      privateKey,
      { algorithm: "RS256", keyid: "fixture" },
    );
    return {
      credential,
      nonce: response.body.nonce,
      headers: { ...web, Cookie: cookie.split(";")[0] },
    };
  };
  const submit = ({ credential, headers }) =>
    api.post("/auth/google").set(headers).send({ credential });
  const session = (response) => response.headers["set-cookie"][0].split(";")[0];
  try {
    await db.query("BEGIN");
    await api
      .post("/auth/google/challenge")
      .set(web)
      .send({ purpose: "signin" })
      .expect(200, { clientId: null });
    await api.post("/auth/google").set(web).send({}).expect(503);
    app.locals.google = googleProvider(clientId);
    await api
      .post("/auth/google/challenge")
      .set(web)
      .set("Origin", "https://elsewhere.example.test")
      .send({ purpose: "signin" })
      .expect(403);
    const attempt = await start();
    await submit({ ...attempt, credential: "invalid" }).expect(401);
    await submit({ ...attempt, headers: (await start()).headers }).expect(401);
    for (const fields of [
      { email_verified: false },
      { sub: "" },
      { iss: "unknown" },
      { aud: "another-client" },
      { exp: 1 },
      { nonce: randomUUID() },
    ]) {
      await submit(await start("signin", fields)).expect(401);
    }
    await submit(await start("link")).expect(401);
    const stale = await start();
    const staleNonce = stale.nonce;
    const removed = await db.query(
      "DELETE FROM google_challenges WHERE nonce=$1 RETURNING browser_id",
      [staleNonce],
    );
    await db.query(
      "INSERT INTO google_challenges(nonce,browser_id,purpose,expires_at) VALUES($1,$2,'signin',now())",
      [staleNonce, removed.rows[0].browser_id],
    );
    await submit(stale).expect(401);
    const signed = await submit(attempt).expect(201);
    assert.equal(signed.body.token, undefined);
    assert.equal(signed.body.user.displayName, null);
    const first = session(signed);
    await submit(attempt).expect(401);
    const profile = await api.get("/profile").set("Cookie", first).expect(200);
    assert.equal(profile.body.user.googleLinked, true);
    assert.equal(profile.body.user.identities[0].hasPicture, true);
    assert.ok(!JSON.stringify(profile.body).includes("googleusercontent.com"));
    assert.equal(profile.body.user.hasPassword, false);
    assert.equal(profile.body.user.googleEnabled, true);
    const renamed = await submit(
      await start("signin", { email: randomUUID() + "@example.test" }),
    ).expect(200);
    assert.equal(renamed.body.user.id, signed.body.user.id);
    assert.equal(renamed.body.user.email, address);
    await submit(await start("signin", { sub: randomUUID() })).expect(409);
    const password = randomUUID();
    await api.post("/auth/login").send({ email: address, password }).expect(401);
    await api
      .delete("/auth/google/link")
      .set(web)
      .set("Cookie", first)
      .send({ currentPassword: password })
      .expect(403);
    const setPassword = async (sub, status) => {
      const { headers, credential } = await start("confirm", { sub });
      await api
        .patch("/profile")
        .set(headers)
        .set("Cookie", first + "; " + headers.Cookie)
        .send({ password, credential })
        .expect(status);
    };
    await setPassword(randomUUID(), 403);
    await setPassword(id, 200);
    await api.get("/profile").set("Cookie", first).expect(401);
    const login = async () =>
      (await api.post("/auth/login").send({ email: address, password }).expect(200)).body.token;
    const local = await login();
    await api
      .delete("/auth/google/link")
      .auth(local, { type: "bearer" })
      .send({ currentPassword: password })
      .expect(200);
    await api.get("/profile").auth(local, { type: "bearer" }).expect(401);
    await submit(await start()).expect(409);
    const original = await login();
    const link = async (email, currentPassword, status) => {
      const { headers, credential } = await start("link", { email });
      await api
        .post("/auth/google/link")
        .set(headers)
        .auth(original, { type: "bearer" })
        .send({ credential, currentPassword })
        .expect(status);
    };
    await link(address, "wrong", 403);
    await link("different@example.test", password, 409);
    await link(address, password, 200);
    await api.get("/profile").auth(original, { type: "bearer" }).expect(401);
    const linked = await submit(await start()).expect(200);
    assert.equal(linked.body.user.id, signed.body.user.id);
    await api.post("/auth/logout").set(web).set("Cookie", session(linked)).expect(200);
    await api.get("/profile").set("Cookie", session(linked)).expect(401);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
