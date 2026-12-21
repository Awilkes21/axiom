import assert from "node:assert/strict";
import test from "node:test";
import {
  byFit,
  conflict,
  coverageFor,
  endTime,
  lineupRole,
  lengths,
  practiceWindows,
  regularOpponents,
  weeklyDates,
} from "../src/lib/practice.ts";

const start = "2026-07-17T22:00:00.000Z";
const at = (minutes) => endTime(start, minutes);
const members = ["player", "player", "sub", "coach", "admin", "manager"].map((role, index) => ({
  role,
  accountId: index + 1,
}));
function coverage(responses, roster = members) {
  return coverageFor(
    roster,
    {
      windowStart: start,
      windowEnd: at(responses.length * 30),
      slots: responses.map((availableAccountIds, i) => ({
        startsAt: at(i * 30),
        availableAccountIds,
      })),
    },
    2,
  );
}
const game = (status, from, to, id = 1) => ({
  id,
  status,
  scheduledAt: at(from),
  endsAt: at(to),
  opponent: { id, name: "Team " + id },
});

test("practice roles do not change management permissions or silently count staff", () => {
  assert.deepEqual(lengths({ durationMinutes: 45 }), [30, 45, 60, 90, 120, 150, 180, 240]);
  assert.deepEqual(members.map(lineupRole), [
    "starter",
    "starter",
    "sub",
    "staff",
    "staff",
    "staff",
  ]);
  const team = coverage([[2, 4, 5, 6]])(start, at(30));
  assert.equal(team.ready, false);
  assert.equal(team.staff.length, 3);
  const players = members.map((m) => (m.role === "admin" ? { ...m, lineupRole: "starter" } : m));
  assert.equal(coverage([[2, 5]], players)(start, at(30)).ready, true);
  assert.equal(players[4].role, "admin");
});

test("requires the same players throughout, handles missing slots and midnight", () => {
  const all = coverage([
    [1, 2, 3],
    [1, 2, 3],
    [2, 3],
    [1, 2, 3],
    [1, 2, 3],
  ]);
  const c = all(start, at(150));
  assert.deepEqual(
    c.starters.map((m) => m.accountId),
    [2],
  );
  assert.deepEqual(
    c.missing.map((m) => m.accountId),
    [1],
  );
  assert.equal(c.ready, true);
  assert.equal(
    coverage([
      [1, 2],
      [2, 3],
    ])(start, at(60)).ready,
    false,
  );
  assert.equal(coverage([[1, 2], [], [1, 2]])(start, at(90)).ready, false);
  assert.equal(all(start, at(180)), undefined);
});

test("conflicts include an earlier overlapping start, allow adjacent times and ignore cancellations", () => {
  const booked = game("confirmed", -30, 90);
  const pending = game("pending", 30, 60, 2);
  const canceled = game("canceled", 90, 180, 3);
  const matches = [pending, booked, canceled];
  assert.equal(conflict(matches, start, at(60)), booked);
  assert.equal(conflict(matches, start, at(60), 1), pending);
  assert.equal(conflict(matches, at(90), at(120)), undefined);
  assert.equal(conflict(matches, at(-60), at(-30)), undefined);
});

test("best times exclude booked and past starts and prioritize exact available openings", () => {
  const lineup = coverage(Array.from({ length: 9 }, () => [1, 2, 3]));
  const post = { status: "open", startsAt: at(120), endsAt: at(180) };
  const windows = practiceWindows(
    [0, 30, 60, 90, 120, 150, 180].map(at),
    60,
    lineup,
    [game("confirmed", 30, 90), game("pending", 180, 210, 2)],
    [
      post,
      { ...post, hostBusy: true },
      { ...post, status: "closed" },
      { ...post, endsAt: at(210) },
    ],
    Date.parse(start),
  );
  assert.deepEqual(
    windows.map((w) => w.start),
    [at(120), at(90), at(150), at(180)],
  );
  assert.deepEqual(windows[0].openings, [post]);
  assert.equal(windows[2].pending.id, 2);
  const partial = coverage([[1]])(start, at(30));
  const withSub = coverage([[1, 3]])(start, at(30));
  assert.ok(byFit({ ...windows[0], lineup: withSub }, { ...windows[0], lineup: partial }) < 0);
  assert.ok(byFit(windows[0], { ...windows[0], lineup: withSub }) < 0);
});

test("negative, incomplete and absent answers stay distinct on irregular blocks", () => {
  const roster = [...members, { role: "player", accountId: 7 }];
  const data = {
    windowStart: start,
    windowEnd: at(60),
    slots: [
      { startsAt: start, availableAccountIds: [1, 2, 3], unavailableAccountIds: [] },
      { startsAt: at(30), availableAccountIds: [1], unavailableAccountIds: [2] },
    ],
  };
  const result = coverageFor(roster, data, 3)(start, at(45));
  assert.equal(result.ready, false);
  assert.deepEqual(
    result.starters.map((m) => m.accountId),
    [1],
  );
  assert.deepEqual(
    result.unavailable.map((m) => m.accountId),
    [2],
  );
  assert.deepEqual(
    result.unanswered.map((m) => m.accountId),
    [3, 7],
  );
  assert.deepEqual(
    result.partial.map((m) => m.accountId),
    [3],
  );
  assert.equal(coverageFor(roster, data, 1)(start, at(45)).ready, true);
  assert.equal(coverageFor(roster, data, 12)(start, at(15)).ready, false);
});

test("weekly series follow local time across DST and flag nonexistent wall times", () => {
  process.env.TZ = "America/New_York";
  assert.deepEqual(weeklyDates("2026-03-02T00:00:00.000Z", 3), [
    "2026-03-02T00:00:00.000Z",
    "2026-03-08T23:00:00.000Z",
    "2026-03-15T23:00:00.000Z",
  ]);
  assert.deepEqual(weeklyDates("2026-03-01T07:30:00.000Z", 2), []);
  assert.equal(weeklyDates("2026-10-25T23:00:00.000Z", 2)[1], "2026-11-02T00:00:00.000Z");
});

test("regular opponents use confirmed games and deduplicate by team", () => {
  const partners = regularOpponents([
    game("confirmed", 30, 90, 2),
    game("confirmed", 120, 180),
    game("confirmed", 180, 240, 2),
    game("pending", 240, 300, 3),
    game("canceled", 300, 360, 4),
  ]);
  assert.deepEqual(
    partners.map((p) => [p.id, p.count]),
    [
      [2, 2],
      [1, 1],
    ],
  );
});
