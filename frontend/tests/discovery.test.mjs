import assert from "node:assert/strict";
import test from "node:test";
import { fit, supports, compareFit, timeLeft } from "../src/lib/discovery.ts";

import { defaults, readPreferences, formatKey, matchesPreferences } from "../src/lib/browse.ts";
const format = { id: 4, teamCount: 8, lineupSize: 3, durationMinutes: 45 };
const mine = {
  format,
  formats: [17],
  levels: ["Youth", "Regional", "National", "International"],
  level: "Regional",
  region: "West",
  servers: ["Bay"],
  languages: ["English"],
};
const post = { id: 7, format };
const other = { ...mine, readyPosts: [], favorite: false, history: 0, servers: ["bay"] };
const score = (rival, ready = true, pending = false) =>
  fit(mine, rival, post, ready, ready ? 0 : 2, pending);

test("supports custom sizes, fallbacks and additional modes without hardcoded games", () => {
  assert.ok(supports(mine, format));
  assert.ok(supports(mine, { ...format, id: 17, teamCount: 2 }));
  assert.ok(!supports(mine, { ...format, lineupSize: 4 }));
  assert.ok(!supports(mine, { ...format, id: 55 }));
  assert.ok(supports({ ...mine, format: { ...format, id: null } }, { ...format, id: null }));
});

test("mutual coverage requires full-block evidence from both teams", () => {
  const available = { ...other, readyPosts: [7] };
  const both = score(available);
  assert.ok(both.both);
  assert.ok(both.score > score(other).score);
  assert.ok(!score(available, false).both);
  assert.ok(!score({ ...available, readyPosts: [9] }).both);
  assert.ok(!score(undefined).both);
  assert.ok(score(other).score > score(other, true, true).score);
  assert.ok(!score(undefined).reasons.some((r) => /level|server|region/.test(r)));
});

test("uses title ladder order, case-insensitive server matches and bounded history", () => {
  const same = score(other);
  assert.ok(same.reasons.includes("Bay server"));
  const adjacent = score({ ...other, level: "National" });
  assert.ok(same.score > adjacent.score);
  assert.ok(adjacent.score > score({ ...other, level: "International" }).score);
  assert.ok(score({ ...other, favorite: true }).score > same.score);
  assert.ok(score({ ...other, history: 10 }).score > same.score);
  assert.equal(score({ ...other, history: 10 }).score, score({ ...other, history: 100 }).score);
});

test("an incomplete favorite cannot outrank a verified lineup", () => {
  const incomplete = score({ ...other, history: 50, favorite: true }, false);
  const ready = score(undefined, true, true);
  assert.ok(compareFit(ready, incomplete) < 0);
  assert.ok(compareFit(incomplete, ready) > 0);
  assert.equal(compareFit(ready, ready), 0);
});

test("tradeoffs use known evidence from the title ladder, shared servers and roster", () => {
  const { concerns } = fit(
    mine,
    { ...other, level: "International", region: "South", servers: ["Lake"] },
    post,
    true,
    0,
    false,
    1,
  );
  assert.deepEqual(concerns, [
    "Needs 1 substitute",
    "No shared preferred server",
    "Different region · South",
    "2 levels higher · International",
  ]);
  assert.deepEqual(score(undefined).concerns, []);
  assert.deepEqual(score(other, false).concerns, ["Short 2 players"]);
  assert.deepEqual(fit(mine, undefined, post, false, undefined, false).concerns, [
    "Lineup not checked yet",
  ]);
});
test("browse filters distinguish supported team formats and the actual posted mode", () => {
  const saved = {
    ...defaults,
    region: "west",
    server: "BAY",
    level: "Regional",
    format: "17",
    favorites: true,
    shared: true,
  };
  const partner = { ...other, favorite: true, windows: ["2026-10-01T12:00:00Z"] };
  assert.ok(matchesPreferences(saved, partner));
  assert.ok(!matchesPreferences(saved, partner, format));
  assert.ok(matchesPreferences(saved, partner, { ...format, id: 17 }));
  assert.ok(!matchesPreferences(saved, { ...partner, windows: [] }));
  assert.ok(!matchesPreferences(saved, undefined, format));
  assert.ok(matchesPreferences(defaults, undefined, format));
  assert.notEqual(
    formatKey({ ...format, id: null }),
    formatKey({ ...format, id: null, lineupSize: 9 }),
  );
  assert.deepEqual(
    readPreferences(JSON.stringify({ ...saved, date: "2020-04-03", query: "ignored" })),
    saved,
  );
  assert.deepEqual(readPreferences('{"server":false,"favorites":"no"}'), defaults);
  assert.deepEqual(readPreferences("invalid"), defaults);
});
test("offer expiration uses the instant across DST and rounds partial minutes up", () => {
  const now = Date.parse("2026-11-01T01:00:00-04:00");
  assert.equal(timeLeft("2026-11-01T01:00:00-05:00", now), "1h 0m left");
  assert.equal(timeLeft(new Date(now + 1).toISOString(), now), "1m left");
  assert.equal(timeLeft(new Date(now).toISOString(), now), "Expired");
  assert.equal(timeLeft(new Date(now + 26 * 3600000).toISOString(), now), "1d 2h left");
});
