import assert from "node:assert/strict";
import test from "node:test";
import { periods, summary, groupBy, durationLabel } from "../src/lib/insights.ts";
import { reliable, comparePartners } from "../src/lib/discovery.ts";

test("calendar ranges page by local weeks and months with one extra comparison period", () => {
  const sunday = new Date(2026, 2, 8, 23, 59);
  const weeks = periods("week", 0, sunday);
  assert.equal(weeks.length, 9);
  assert.deepEqual(weeks.at(-1).start, new Date(2026, 2, 2));
  assert.deepEqual(weeks.at(-1).end, new Date(2026, 2, 9));
  assert.deepEqual(periods("week", 8, sunday).at(-1).end, weeks[1].start);
  const months = periods("month", 0, new Date(2024, 0, 31));
  assert.equal(months.length, 7);
  assert.deepEqual(months.at(-1).end, new Date(2024, 1, 1));
  assert.deepEqual(months[1].start, new Date(2023, 7, 1));
  assert.deepEqual(periods("month", 6, new Date(2024, 0, 31)).at(-1).end, months[1].start);
});

const row = (outcome, minutes = null, placement = null) => ({
  log: outcome ? { outcome, minutes, placement } : null,
});
test("ended bookings alone never add time, attendance or results", () => {
  const rows = [row(), row("missed"), row("notes"), { canceled: true }];
  const stats = summary(rows);
  assert.equal(stats.booked, 3);
  assert.equal(stats.unlogged, 1);
  assert.equal(stats.cancellation, 25);
  assert.equal(stats.played, 0);
  assert.equal(stats.missed, 1);
  assert.equal(stats.minutes, 0);
  assert.equal(stats.winRate, null);
  assert.equal(summary([]).cancellation, null);
});

test("minutes, unscored practice, placements and win rate have independent denominators", () => {
  const stats = summary([
    row("played", 83),
    row("win"),
    row("draw"),
    row("loss", 35),
    row("win"),
    row("placement", null, 5),
    row("placement", null, 2),
  ]);
  assert.equal(stats.played, 7);
  assert.equal(stats.timed, 2);
  assert.equal(durationLabel(stats.minutes), "1h 58m");
  assert.equal(stats.winRate, 50);
  assert.equal(stats.average, 3.5);
  assert.equal(summary([row("played", 65)]).winRate, null);
});

test("a lobby appears under each opponent but counts once, and format snapshots stay distinct", () => {
  const session = {
    ...row("placement", 60, 3),
    format: { id: null, name: "Custom", teamCount: 5, lineupSize: 2 },
    opponents: [
      { id: 1, name: "North" },
      { id: 2, name: "West" },
    ],
  };
  const other = {
    ...session,
    format: { ...session.format, teamCount: 12 },
    opponents: [session.opponents[1]],
  };
  const rows = [session, other];
  assert.deepEqual(
    groupBy(rows, "opponent").map((g) => [g.key, g.rows.length]),
    [
      ["2", 2],
      ["1", 1],
    ],
  );
  assert.equal(groupBy(rows, "format").length, 2);
  assert.equal(summary(rows).minutes, 120);
});

test("recommendations require independent ratings on all measures and prioritize availability", () => {
  const club = {
    name: "A",
    history: 1,
    favorite: false,
    windows: ["a"],
    reviews: { total: 4, communication: 3, recommend: 4, punctual: 3 },
  };
  assert.ok(reliable(club));
  assert.ok(!reliable({ ...club, reviews: null }));
  assert.ok(!reliable({ ...club, reviews: { ...club.reviews, total: 2 } }));
  assert.ok(!reliable({ ...club, reviews: { ...club.reviews, punctual: 2 } }));
  const unrated = { ...club, reviews: null, history: 10 };
  assert.ok(comparePartners(club, unrated) < 0);
  assert.ok(comparePartners({ ...club, windows: [] }, unrated) > 0);
});
