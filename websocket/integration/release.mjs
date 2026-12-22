// Only invoked by ops/ci.sh against its isolated Compose network.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { io } from "socket.io-client";
import test from "node:test";

test("public pages render through the release proxy without a session or JavaScript", async () => {
  for (const [path, marker] of [
    ["/", "Supported games"],
    ["/support", "Connection check"],
    ["/privacy", "Information we collect"],
    ["/terms", "Practice commitments"],
  ]) {
    const response = await fetch("http://nginx" + path, { redirect: "error" });
    assert.equal(response.status, 200, path);
    const html = await response.text();
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1];
    assert.ok(main?.includes(marker), path);
    assert.equal(main.match(/<h1\b/g)?.length, 1, path);
    for (const page of ["support", "privacy", "terms"]) {
      assert.ok(html.includes('href="/' + page + '"'), page);
    }
  }
});

test("release proxy, authentication and team subscriptions", { timeout: 20000 }, async () => {
  const origin = "http://nginx";
  async function post(path, body, token) {
    const response = await fetch(origin + "/api" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: "Bearer " + token }),
      },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 201, path);
    return response.json();
  }
  const { token } = await post("/auth/signup", {
    email: randomUUID() + "@example.test",
    password: randomUUID(),
  });
  const { games } = await (await fetch(origin + "/api/games")).json();
  const { team } = await post("/teams", { name: "Release check", titleId: games[0].id }, token);
  const client = io(origin, {
    transports: ["websocket"],
    path: "/ws/socket.io",
    auth: { token },
    reconnection: false,
  });
  try {
    const subscription = await new Promise((resolve, reject) => {
      client.once("connect_error", reject);
      client.once("subscription:updated", resolve);
      client.emit("subscribe", { teamIds: [team.id, team.id + 1] });
    });
    assert.deepEqual(subscription.teamIds, [team.id]);
  } finally {
    client.disconnect();
  }
});

test(
  "browser session authenticates through Nginx and revokes live subscriptions",
  { timeout: 20000 },
  async () => {
    const origin = "http://nginx";
    const headers = {
      "Content-Type": "application/json",
      Origin: "http://127.0.0.1:18080",
      "X-Axiom-Client": "web",
    };
    const post = (path, body) =>
      fetch(origin + "/api" + path, { method: "POST", headers, body: JSON.stringify(body) });
    const signup = await post("/auth/signup", {
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    });
    assert.equal(signup.status, 201);
    assert.equal((await signup.json()).token, undefined);
    assert.equal(signup.headers.get("x-frame-options"), "DENY");
    assert.equal(signup.headers.get("cache-control"), "no-store");
    headers.Cookie = signup.headers.get("set-cookie").split(";")[0];
    const { games } = await (await fetch(origin + "/api/games")).json();
    const create = await post("/teams", { name: "Private practice", titleId: games[0].id });
    assert.equal(create.status, 201);
    const { team } = await create.json();
    const client = io(origin, {
      path: "/ws/socket.io",
      transports: ["websocket"],
      extraHeaders: { Origin: headers.Origin, Cookie: headers.Cookie },
      reconnection: false,
    });
    const subscribe = () =>
      new Promise((resolve, reject) => {
        client.once("connect_error", reject);
        client.once("subscription:updated", (event) => resolve(event.teamIds));
        client.emit("subscribe", { teamIds: [team.id] });
      });
    try {
      assert.deepEqual(await subscribe(), [team.id]);
      const logout = await post("/auth/logout", {});
      assert.equal(logout.status, 200);
      assert.deepEqual(await subscribe(), []);
    } finally {
      client.disconnect();
    }
  },
);
