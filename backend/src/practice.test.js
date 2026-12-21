import { test, expect, jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import request from "supertest";
import app from "./app.js";
import { weeklyStarts } from "./services/practice.service.js";

const first = "2031-01-10T19:00:00.000Z";
const week = "2031-01-17T19:00:00.000Z";
app.locals.sessions = { active: async () => true };
const token = jwt.sign(
  { sub: "1", jti: "00000000-0000-4000-8000-000000000000" },
  app.locals.jwtSecret,
  { expiresIn: "1h" },
);
const authorization = "Bearer " + token;

test("weekly dates accept clock changes and reject invalid or unbounded series", () => {
  const next = "2031-01-17T18:00:00.000Z";
  expect(weeklyStarts(first, [next])).toEqual([first, next]);
  for (const bad of [null, week, [first], ["bad"], [week, week], Array(8).fill(week)]) {
    expect(weeklyStarts(first, bad)).toBeNull();
  }
});

test("weekly direct invites share a duration and are inserted together", async () => {
  const query = jest
    .fn()
    .mockResolvedValueOnce({ rowCount: 1 })
    .mockResolvedValueOnce({ rowCount: 0 })
    .mockResolvedValueOnce({
      rowCount: 2,
      rows: [
        {
          id: 10,
          team1_id: 1,
          team2_id: 2,
          scheduled_at: first,
          ends_at: "2031-01-10T20:30:00.000Z",
          status: "pending",
        },
      ],
    });
  app.locals.pool = { query };
  const res = await request(app)
    .post("/scrims")
    .set("Authorization", authorization)
    .send({
      team1Id: 1,
      team2Id: 2,
      scheduledAt: first,
      durationMinutes: 90,
      additionalStarts: [week],
    });
  expect(res.statusCode).toBe(201);
  expect(res.body.count).toBe(2);
  expect(res.body.scrim.endsAt).toBe("2031-01-10T20:30:00.000Z");
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining("INSERT INTO scrims"), [
    1,
    2,
    [first, week],
    1,
    90,
  ]);
});

test("a booking collision rolls back every change to a marketplace decision", async () => {
  const query = jest.fn().mockImplementation(async (sql) => {
    if (sql.includes("FOR UPDATE"))
      return {
        rowCount: 1,
        rows: [
          {
            host_team_id: 1,
            requesting_team_id: 2,
            scrim_post_id: 5,
            application_status: "pending",
            post_status: "open",
          },
        ],
      };
    if (sql.includes("INSERT INTO scrims"))
      throw Object.assign(new Error("Conflict"), { code: "23P01" });
    return { rowCount: 1, rows: [{}] };
  });
  const release = jest.fn();
  app.locals.pool = { connect: async () => ({ query, release }) };
  const res = await request(app)
    .patch("/scrim-applications/8/decision")
    .set("Authorization", authorization)
    .send({ decision: "accepted" });
  expect(res.statusCode).toBe(409);
  expect(query).toHaveBeenLastCalledWith("ROLLBACK");
  expect(query).not.toHaveBeenCalledWith("COMMIT");
  expect(release).toHaveBeenCalledTimes(1);
});

test("an overlapping invite cannot be confirmed", async () => {
  const query = jest
    .fn()
    .mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ team1_id: 1, team2_id: 2, requested_by_team_id: 2, status: "pending" }],
    })
    .mockResolvedValueOnce({ rowCount: 1 })
    .mockResolvedValueOnce({ rowCount: 0 })
    .mockRejectedValueOnce({ code: "23P01" });
  app.locals.pool = { query };
  await request(app)
    .post("/scrims/8/respond")
    .set("Authorization", authorization)
    .send({ decision: "accepted" })
    .expect(409);
});
