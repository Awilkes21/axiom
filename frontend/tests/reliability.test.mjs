import assert from "node:assert/strict";
import test from "node:test";
import { opponentRating, percent, replyTime, reliabilityLine } from "../src/lib/reliability.ts";

test("opponent rating weights each review answer equally and preserves the privacy threshold", () => {
  const votes = { total: 3, recommend: 3, punctual: 3, communication: 3 };
  assert.equal(opponentRating(null), null);
  assert.equal(opponentRating({ total: 2, recommend: 2, punctual: 2, communication: 2 }), null);
  assert.equal(opponentRating(votes), "5.0");
  for (const key of ["recommend", "punctual", "communication"]) {
    assert.equal(opponentRating({ ...votes, [key]: 2 }), "4.4");
  }
  assert.equal(opponentRating({ total: 4, recommend: 0, punctual: 0, communication: 0 }), "0.0");
});

test("public reliability distinguishes insufficient evidence, instant replies and rounded rates", () => {
  assert.equal(replyTime(null), "—");
  assert.equal(replyTime(0), "<1 min");
  assert.equal(replyTime(3571), "1h");
  assert.equal(replyTime(5400), "1h 30m");
  assert.equal(percent(0, 7), "0%");
  assert.equal(percent(1, 400), "<1%");
  assert.equal(percent(399, 400), ">99%");
  assert.equal(
    reliabilityLine({ responses: null, bookings: { bookings: 8, canceled: 1 } }),
    "13% canceled",
  );
  assert.equal(
    reliabilityLine({ responses: { replies: 5, requests: 6 }, bookings: null }),
    "83% reply rate",
  );
});
