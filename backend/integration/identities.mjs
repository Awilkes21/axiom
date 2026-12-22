import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID, generateKeyPairSync, createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { configuredProviders, newVerifier } from "../src/services/identity-providers.js";

const origin = "https://app.example.test";
const web = { Origin: origin, "X-Axiom-Client": "web" };
const clients = {
  STEAM_LOGIN_ENABLED: "true",
  RIOT_CLIENT_ID: "riot-test",
  RIOT_CLIENT_SECRET: "secret",
  BATTLENET_CLIENT_ID: "battle-test",
  BATTLENET_CLIENT_SECRET: "secret",
  DISCORD_CLIENT_ID: "discord-test",
  DISCORD_CLIENT_SECRET: "secret",
};
const options = () => ({ state: randomUUID(), verifier: newVerifier() });
const adapters = configuredProviders(origin, clients);
test("only configured methods are offered, with same-host callbacks", () => {
  assert.equal(configuredProviders(origin, { DISCORD_CLIENT_ID: "partial" }).size, 0);
  assert.throws(() =>
    configuredProviders(origin, { AUTH_CALLBACK_BASE_URL: "https://other.example.test/api" }),
  );
  assert.equal(adapters.size, 4);
});

test("Steam requires signed, fresh, state-bound identity verified by its fixed endpoint", async (t) => {
  const adapter = adapters.get("steam"),
    flow = options();
  const start = new URL(adapter.start(flow));
  assert.equal(start.origin, "https://steamcommunity.com");
  const steamId = "76561198000000001";
  const id = "https://steamcommunity.com/openid/id/" + steamId;
  const response = new URLSearchParams({
    "openid.mode": "id_res",
    "openid.ns": start.searchParams.get("openid.ns"),
    "openid.identity": id,
    "openid.claimed_id": id,
    "openid.return_to": start.searchParams.get("openid.return_to"),
    "openid.op_endpoint": start.origin + start.pathname,
    "openid.response_nonce": new Date().toISOString().slice(0, 19) + "Zabc",
    "openid.signed": "op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    "openid.assoc_handle": "sample",
    "openid.sig": "sample",
  });
  let valid = false;
  const check = t.mock.method(globalThis, "fetch", async (url, { body, redirect }) => {
    assert.equal(url, "https://steamcommunity.com/openid/login");
    assert.equal(body.get("openid.mode"), "check_authentication");
    assert.equal(redirect, "error");
    return new Response("is_valid:" + valid + "\n");
  });
  await assert.rejects(adapter.finish(options(), response));
  for (const key of ["op_endpoint", "signed", "identity", "response_nonce"]) {
    const altered = new URLSearchParams(response);
    altered.set("openid." + key, "untrusted");
    await assert.rejects(adapter.finish(flow, altered));
  }
  assert.equal(check.mock.callCount(), 0);
  await assert.rejects(adapter.finish(flow, response));
  valid = true;
  assert.equal((await adapter.finish(flow, response)).subject, steamId);
});

test("Discord requests identify only, verifies the code and reads the authenticated account", async (t) => {
  const adapter = adapters.get("discord"),
    flow = options();
  const url = new URL(adapter.start(flow));
  assert.equal(url.searchParams.get("scope"), "identify");
  assert.equal(
    url.searchParams.get("code_challenge"),
    createHash("sha256").update(flow.verifier).digest("base64url"),
  );
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url === "https://discord.com/api/oauth2/token") {
      assert.equal(opts.body.get("code_verifier"), flow.verifier);
      assert.equal(
        opts.body.get("redirect_uri"),
        origin + "/api/auth/providers/discord/callback",
      );
      return Response.json({ access_token: "fixture" });
    }
    assert.equal(url, "https://discord.com/api/v10/users/@me");
    assert.equal(opts.headers.Authorization, "Bearer fixture");
    return Response.json({
      id: "123456789012345678",
      username: "Handle",
      avatar: "a".repeat(32),
    });
  });
  assert.deepEqual(await adapter.finish(flow, new URLSearchParams({ code: "sample" })), {
    subject: "123456789012345678",
    label: "Handle",
    picture: "a".repeat(32),
  });
});

for (const [name, issuer] of [
  ["riot", "https://auth.riotgames.com"],
  ["battlenet", "https://oauth.battle.net"],
]) {
  test(
    name + " verifies signed OpenID tokens against issuer, audience and request nonce",
    async (t) => {
      const adapter = adapters.get(name),
        flow = options();
      const url = new URL(adapter.start(flow));
      assert.equal(url.origin, issuer);
      assert.equal(url.searchParams.get("scope"), "openid");
      const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
      const sub = randomUUID();
      let overrides = {};
      t.mock.method(globalThis, "fetch", async (urlString, opts) => {
        const target = new URL(urlString);
        assert.equal(target.origin, issuer);
        if (target.pathname === "/token") {
          assert.equal(opts.body.get("code"), "sample");
          return Response.json({
            id_token: jwt.sign(
              {
                iss: issuer,
                sub,
                aud: url.searchParams.get("client_id"),
                nonce: url.searchParams.get("nonce"),
                ...overrides,
              },
              privateKey,
              { algorithm: "RS256", expiresIn: "1h", keyid: "fixture" },
            ),
          });
        }
        return Response.json({
          keys: [{ ...publicKey.export({ format: "jwk" }), kid: "fixture", alg: "RS256" }],
        });
      });
      const finish = () => adapter.finish(flow, new URLSearchParams({ code: "sample" }));
      assert.equal((await finish()).subject, sub);
      for (const claim of [{ nonce: "other" }, { iss: "wrong" }, { aud: "wrong" }]) {
        overrides = claim;
        await assert.rejects(finish());
      }
    },
  );
}

test("registration, repeated login, linking, revocation, replay and disconnection with the runtime role", async () => {
  assert.ok(process.env.TEST_DATABASE_URL);
  process.env.DB_URL = process.env.TEST_RUNTIME_URL || process.env.TEST_DATABASE_URL;
  process.env.FRONTEND_ORIGIN = origin;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool;
  const db = await pool.connect();
  app.locals.pool = db;
  const api = request(app);
  const subject = randomUUID();
  const fixture = {
    start: ({ state }) => "https://example.test/?state=" + state,
    finish: async () => ({ subject, label: "Fixture" }),
  };
  app.locals.providers = new Map([
    ["steam", fixture],
    ["discord", fixture],
  ]);
  const cookie = (res, key) =>
    res.headers["set-cookie"].find((c) => c.startsWith("__Host-axiom" + key + "=")).split(";")[0];
  const password = randomUUID(),
    email = randomUUID() + "@example.test";
  const begin = async (provider = "steam", session) => {
    const path = "/auth/providers/" + provider;
    const started = await api
      .post(path + (session ? "/link" : "/start"))
      .set(web)
      .set("Cookie", session || "")
      .send({ redirect: "//example.test", currentPassword: session ? password : undefined })
      .expect(200);
    const state = new URL(started.body.url).searchParams.get("state");
    const cookies = [cookie(started, "_flow"), session].filter(Boolean).join("; ");
    const finish = (extra = "", browser = cookies) =>
      api
        .get(path + "/callback?state=" + state + extra)
        .set("Cookie", browser)
        .expect(303);
    return finish;
  };
  try {
    await db.query("BEGIN");
    await api.post("/auth/providers/riot/start").set(web).send({}).expect(404);
    await api.post("/auth/providers/steam/link").set(web).send({}).expect(401);
    const first = await begin();
    assert.match((await first("", "")).headers.location, /identity=expired/);
    const enroll = await first();
    assert.equal(enroll.headers.location, origin + "/signup?identity=enroll");
    assert.match((await first()).headers.location, /identity=expired/);
    const proof = cookie(enroll, "_enroll");
    const pending = await api.get("/auth/providers").set(web).set("Cookie", proof).expect(200);
    const { reference, ...shown } = pending.body.pending;
    assert.deepEqual(shown, { provider: "steam", label: "Fixture" });
    assert.ok(reference && !proof.includes(reference));
    const connect = { provider: "steam", reference };
    const alternate = cookie(await (await begin())(), "_enroll");
    await api
      .post("/auth/signup")
      .set(web)
      .set("Cookie", alternate)
      .send({ email, password, connect })
      .expect(409);
    const create = await api
      .post("/auth/signup")
      .set(web)
      .set("Cookie", proof)
      .send({ email, password, connect })
      .expect(201);
    const session = cookie(create, "");
    const user = async (c) => (await api.get("/profile").set("Cookie", c).expect(200)).body.user;
    const initial = await user(session);
    assert.equal(initial.identities[0].provider, "steam");
    assert.equal(JSON.stringify(initial).includes(subject), false);
    const again = await (await begin())();
    assert.equal(again.headers.location, origin + "/login?identity=success");
    const second = cookie(again, "");
    assert.equal((await user(second)).id, initial.id);
    await api
      .post("/auth/providers/discord/link")
      .set(web)
      .set("Cookie", session)
      .send({ currentPassword: "wrong" })
      .expect(403);
    const abandon = await begin("discord", second);
    await api.post("/auth/logout").set(web).set("Cookie", second).expect(200);
    assert.match((await abandon()).headers.location, /identity=expired/);
    const linkDiscord = await begin("discord", session);
    assert.match((await linkDiscord()).headers.location, /identity=linked/);
    await api.get("/profile").set("Cookie", session).expect(401);
    const discord = cookie(await (await begin("discord"))(), "");
    assert.equal((await user(discord)).identities.length, 2);
    await api
      .delete("/auth/providers/steam/link")
      .set(web)
      .set("Cookie", discord)
      .send({ currentPassword: password })
      .expect(200);
    await api.get("/profile").set("Cookie", discord).expect(401);
    const reconnect = cookie(await (await begin())(), "_enroll");
    const updated = await api
      .get("/auth/providers")
      .set(web)
      .set("Cookie", reconnect)
      .expect(200);
    const login = () =>
      api
        .post("/auth/login")
        .set(web)
        .set("Cookie", reconnect)
        .send({ email, password, connect: updated.body.pending });
    const connected = await login().expect(200);
    assert.equal(connected.body.user.id, initial.id);
    await login().expect(409);
    assert.match(
      (await (await begin())("&error=access_denied")).headers.location,
      /identity=canceled/,
    );
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
