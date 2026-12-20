// Run with Node 22.18+ using node --test tests/schedule.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  halfHours,
  time,
  localDate,
  plusDays,
  weekOf,
  onDay,
  incoming,
} from "../src/lib/schedule.ts";

test("half-hour cells span the local day across clock changes", () => {
  process.env.TZ = "America/New_York";
  for (const [date, count] of [
    ["2026-03-08", 46],
    ["2026-12-20", 48],
    ["2026-11-01", 50],
  ]) {
    const slots = halfHours(new Date(date + "T12:00"));
    assert.equal(new Set(slots).size, count);
    assert.ok(slots.every((s) => localDate(s) === date));
    assert.equal(time(slots[0]), "00:00");
    assert.equal(time(slots.at(-1)), "23:30");
    assert.ok(
      slots.every(
        (s, i) => !i || Date.parse(s) - Date.parse(slots[i - 1]) === 1800000,
      ),
    );
  }
});

test("quarter-hour offsets still use marketplace-compatible UTC starts", () => {
  process.env.TZ = "Asia/Kathmandu";
  const slots = halfHours(new Date("2026-12-20T12:00"));
  assert.equal(slots.length, 48);
  assert.equal(time(slots[0]), "00:15");
  assert.ok(slots.every((s) => new Date(s).getUTCMinutes() % 30 === 0));
});

test("the evening of December 31 includes starts after midnight UTC", () => {
  process.env.TZ = "America/New_York";
  const date = new Date("2026-12-31T00:00");
  const matches = [
    { scheduledAt: "2027-01-01T04:30:00Z" },
    { scheduledAt: "2027-01-01T05:00:00Z" },
  ];
  assert.deepEqual(onDay(matches, date), [matches[0]]);
  assert.deepEqual(onDay(matches, plusDays(date, 1)), [matches[1]]);
  assert.equal(localDate(weekOf(date).at(-1)), "2027-01-06");
});

test("only pending invitations from another team need a response", () => {
  const match = { status: "pending", requestedByTeamId: 1 };
  assert.equal(incoming(match, 1), false);
  assert.equal(incoming(match, 2), true);
  assert.equal(incoming({ ...match, status: "confirmed" }, 2), false);
  assert.equal(incoming({ ...match, status: "canceled" }, 2), false);
});
