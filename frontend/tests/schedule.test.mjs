// Run with Node 22.18+ using node --test tests/schedule.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  halfHours,
  time,
  wallTime,
  weekKey,
  weeklyKeys,
  localPeriod,
  startSlot,
  localClock,
  zone,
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
    assert.equal(time(slots[0]), "12:00 AM");
    assert.equal(time(slots.at(-1)), "11:30 PM");
    assert.ok(slots.every((s, i) => !i || Date.parse(s) - Date.parse(slots[i - 1]) === 1800000));
  }
});

test("quarter-hour offsets still use marketplace-compatible UTC starts", () => {
  process.env.TZ = "Asia/Kathmandu";
  const slots = halfHours(new Date("2026-12-20T12:00"));
  assert.equal(slots.length, 48);
  assert.equal(time(slots[0]), "12:15 AM");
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

test("one UTC booking follows the viewer's date and clock preference", () => {
  const start = "2027-01-01T00:30:00.000Z";
  process.env.TZ = "America/New_York";
  assert.equal(localDate(start), "2026-12-31");
  assert.equal(time(start), "7:30 PM");
  assert.equal(localPeriod(start), 2);
  assert.equal(wallTime(start), "19:30");
  assert.equal(weekKey(start), "4-19:30");
  assert.equal(localClock("24h").time(start), "19:30");
  process.env.TZ = "Asia/Tokyo";
  assert.equal(localDate(start), "2027-01-01");
  assert.equal(time(start), "9:30 AM");
  assert.equal(localPeriod(start), 1);
  assert.equal(weekKey(start), "5-09:30");
  assert.deepEqual(weeklyKeys([start], "America/New_York"), ["4-19:30"]);
});

test("format ranges around noon, midnight and the repeated hour", () => {
  process.env.TZ = "America/New_York";
  const { timeRange, periods } = localClock();
  assert.deepEqual(periods, ["12 AM–8 AM", "8 AM–4 PM", "4 PM–12 AM"]);
  assert.equal(timeRange("2027-01-01T16:30Z", "2027-01-01T17:00Z"), "11:30 AM–12:00 PM");
  assert.equal(timeRange("2027-01-01T00:00Z", "2027-01-01T02:00Z"), "7:00–9:00 PM");
  assert.equal(timeRange("2027-01-01T04:30Z", "2027-01-01T05:00Z"), "11:30 PM–12:00 AM (+1 day)");
  const first = "2026-11-01T05:30:00.000Z",
    second = "2026-11-01T06:30:00.000Z";
  assert.notEqual(zone(first), zone(second));
  assert.equal(timeRange(first, second), "1:30 AM " + zone(first) + "–1:30 AM " + zone(second));
  const slots = halfHours(new Date(first));
  assert.equal(startSlot(slots, second), second);
  assert.equal(time(startSlot(slots, "19:00")), "7:00 PM");
  assert.equal(time(startSlot(slots, "2026-10-31T14:30:00.000Z")), "10:30 AM");
  assert.equal(
    localClock("24h").timeRange("2027-01-01T00:00Z", "2027-01-01T02:00Z"),
    "19:00–21:00",
  );
});

test("only pending invitations from another team need a response", () => {
  const match = { status: "pending", requestedByTeamId: 1 };
  assert.equal(incoming(match, 1), false);
  assert.equal(incoming(match, 2), true);
  assert.equal(incoming({ ...match, status: "confirmed" }, 2), false);
  assert.equal(incoming({ ...match, status: "canceled" }, 2), false);
});
