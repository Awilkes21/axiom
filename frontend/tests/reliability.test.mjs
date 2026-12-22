import assert from "node:assert/strict";
import test from "node:test";
import { percent, replyTime, reliabilityLine } from "../src/lib/reliability.ts";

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
