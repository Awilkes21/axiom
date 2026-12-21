import assert from "node:assert/strict";
import test from "node:test";
import { fit, supports, compareFit } from "../src/lib/discovery.ts";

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
