import assert from "node:assert/strict";
import { test } from "node:test";

const base = new URL(process.env.PORTFOLIO_URL ?? "http://localhost:18081");
const api = (path, init) => fetch(new URL("/api" + path, base), init);

async function read(path) {
  const response = await api(path);
  assert.equal(response.status, 200, path);
  return response.json();
}

test("anonymous visitors see the seeded schedule and a future confirmed booking", async () => {
  await read("/ready");
  const response = await api("/profile");
  assert.equal(response.status, 200);
  assert.equal(response.headers.has("set-cookie"), false);
  const { user } = await response.json();
  assert.equal(user.email, "avery@axiom.test");
  assert.ok(user.demoTeamId);
  assert.ok(Date.parse(user.demoBooking.start) > Date.now());
  const { scrims } = await read("/teams/" + user.demoTeamId + "/scrims?upcoming=true");
  assert.ok(scrims.some((scrim) => scrim.status === "confirmed" && scrim.id === user.demoBooking.id));
  assert.ok(scrims.some((scrim) => Date.parse(scrim.scheduledAt) > Date.now() + 7 * 86_400_000));
});

test("the public demo permits picture lookup and rejects changes and sign-in", async () => {
  const headers = {
    Origin: base.origin,
    "X-Axiom-Client": "web",
    "Content-Type": "application/json",
  };
  for (const [method, path] of [
    ["POST", "/auth/login"],
    ["GET", "/AUTH/providers"],
    ["PATCH", "/profile"],
    ["POST", "/scrims"],
  ]) {
    const response = await api(path, { method, headers, body: method === "GET" ? undefined : "{}" });
    assert.equal(response.status, 403, path);
    assert.match((await response.json()).message, /read-only/);
  }
  const lookup = await api("/pictures/lookup", {
    method: "POST",
    headers,
    body: JSON.stringify({ players: [], teams: [] }),
  });
  assert.equal(lookup.status, 200);
  assert.ok(Object.hasOwn(await lookup.json(), "versions"));
});
