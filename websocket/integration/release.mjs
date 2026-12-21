// Only invoked by ops/ci.sh against its isolated Compose network.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { io } from "socket.io-client";
import test from "node:test";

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
