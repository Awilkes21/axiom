import request from "supertest";
import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import app from "./index.js";

describe("Backend routes", () => {
  function createToken(accountId = 7, email = "player@example.com") {
    return jwt.sign(
      { sub: String(accountId), email, jti: "00000000-0000-4000-8000-000000000000" },
      app.locals.jwtSecret,
      {
        expiresIn: "1h",
      },
    );
  }

  beforeEach(() => {
    app.locals.pool = { query: jest.fn() };
    app.locals.sessions = { active: async () => true, create: async () => true };
    app.locals.jwtSecret = "test-secret";
  });

  it("rejects legacy and expired sessions before querying account data", async () => {
    for (const token of [
      jwt.sign({ sub: "7" }, app.locals.jwtSecret, { expiresIn: "1h" }),
      jwt.sign({ sub: "7", jti: "00000000-0000-4000-8000-000000000000" }, app.locals.jwtSecret, {
        expiresIn: -1,
      }),
    ]) {
      await request(app).get("/profile").auth(token, { type: "bearer" }).expect(401);
    }
    expect(app.locals.pool.query).not.toHaveBeenCalled();
  });

  it("throttles repeated unsuccessful registration attempts by address", async () => {
    const email = "limit@example.test";
    for (let n = 0; n < 10; n++) {
      await request(app).post("/auth/signup").send({ email, password: "short" }).expect(400);
    }
    await request(app)
      .post("/auth/signup")
      .send({ email: email.toUpperCase(), password: "short" })
      .expect("Retry-After", /\d+/)
      .expect(429);
  });

  it("GET / should return Hello from Backend!", async () => {
    const res = await request(app).get("/");
    expect(res.statusCode).toBe(200);
    expect(res.text).toBe("Hello from Backend!");
  });

  it("GET /health should return { status: 'ok' }", async () => {
    const res = await request(app).get("/health");
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("POST /auth/signup should create account and return token", async () => {
    app.locals.pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] }).mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 11, email: "new@example.com", display_name: "New User" }],
    });

    const res = await request(app).post("/auth/signup").send({
      email: "new@example.com",
      password: "sample-password-123",
      displayName: "New User",
      bio: null,
      timezone: null,
      discordHandle: null,
    });

    expect(res.statusCode).toBe(201);
    expect(res.body.user).toEqual({
      id: 11,
      email: "new@example.com",
      displayName: "New User",
      bio: null,
      timezone: null,
      discordHandle: null,
    });
    expect(typeof res.body.token).toBe("string");
  });

  it("POST /auth/signup should reject duplicate email", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 11 }],
    });

    const res = await request(app).post("/auth/signup").send({
      email: "new@example.com",
      password: "sample-password-123",
    });

    expect(res.statusCode).toBe(409);
    expect(res.body.message).toBe("Email is already registered.");
  });

  it("POST /auth/login should return token for valid credentials", async () => {
    const passwordHash = await bcrypt.hash("sample-password-123", 10);
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [
        {
          id: 7,
          email: "player@example.com",
          password_hash: passwordHash,
          display_name: "Player",
        },
      ],
    });

    const res = await request(app).post("/auth/login").send({
      email: "player@example.com",
      password: "sample-password-123",
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.user).toEqual({
      id: 7,
      email: "player@example.com",
      displayName: "Player",
      bio: null,
      timezone: null,
      discordHandle: null,
    });
    expect(typeof res.body.token).toBe("string");
  });

  it("POST /auth/login should reject invalid credentials", async () => {
    const passwordHash = await bcrypt.hash("sample-password-123", 10);
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [
        {
          id: 7,
          email: "player@example.com",
          password_hash: passwordHash,
          display_name: "Player",
        },
      ],
    });

    const res = await request(app).post("/auth/login").send({
      email: "player@example.com",
      password: "wrong-password",
    });

    expect(res.statusCode).toBe(401);
    expect(res.body.message).toBe("Invalid credentials.");
  });

  it("GET /profile should require auth token", async () => {
    const res = await request(app).get("/profile");

    expect(res.statusCode).toBe(401);
    expect(res.body.message).toBe("Authorization token is required.");
  });

  it("GET /profile should return current user", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 7, email: "player@example.com", display_name: "Player" }],
    });

    const res = await request(app)
      .get("/profile")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.user).toEqual({
      id: 7,
      email: "player@example.com",
      displayName: "Player",
      bio: null,
      timezone: null,
      discordHandle: null,
    });
  });

  it("PATCH /profile should update profile fields", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rows: [{ password_hash: await bcrypt.hash("old password", 4) }],
    });
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [
        {
          id: 7,
          email: "updated@example.com",
          display_name: "Updated Name",
        },
      ],
    });

    const res = await request(app)
      .patch("/profile")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({
        currentPassword: "old password",
        email: "updated@example.com",
        displayName: "Updated Name",
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.user).toEqual({
      id: 7,
      email: "updated@example.com",
      displayName: "Updated Name",
      bio: null,
      timezone: null,
      discordHandle: null,
    });
  });

  it("PATCH /profile should reject duplicate email", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rows: [{ password_hash: await bcrypt.hash("old password", 4) }],
    });
    const duplicateError = new Error("duplicate");
    duplicateError.code = "23505";
    app.locals.pool.query.mockRejectedValueOnce(duplicateError);

    const res = await request(app)
      .patch("/profile")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ currentPassword: "old password", email: "existing@example.com" });

    expect(res.statusCode).toBe(409);
    expect(res.body.message).toBe("Email is already registered.");
  });

  it("DELETE /profile should delete current account", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rows: [{ password_hash: await bcrypt.hash("old password", 4) }],
    });
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 7 }],
    });

    const res = await request(app)
      .delete("/profile")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ currentPassword: "old password" });

    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe("Profile deleted.");
  });

  it("POST /teams should create team and add creator as admin member", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, name: "Team Neon", title_id: 1, visibility: "private" }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });

    const res = await request(app)
      .post("/teams")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ name: "Team Neon", titleId: 1 });

    expect(res.statusCode).toBe(201);
    expect(res.body.team).toEqual({
      id: 3,
      name: "Team Neon",
      titleId: 1,
      visibility: "private",
    });
  });

  it("POST /teams should return 403 for non-manager existing members", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .post("/teams")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ name: "Team Blocked", titleId: 1 });

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only team owners/managers can create teams.");
  });

  it("GET /teams/:teamId should return team with members", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, name: "Team Neon", title_id: 1, visibility: "public" }],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ account_id: 7, team_id: 3, role: "admin" }],
      });

    const res = await request(app)
      .get("/teams/3")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.team).toEqual({ id: 3, name: "Team Neon", titleId: 1, visibility: "public" });
    expect(res.body.members).toEqual([{ accountId: 7, teamId: 3, role: "admin" }]);
  });

  it("PATCH /teams/:teamId should update team", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, name: "Team Neon 2", title_id: 2, visibility: "public" }],
      });

    const res = await request(app)
      .patch("/teams/3")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ name: "Team Neon 2", titleId: 2 });

    expect(res.statusCode).toBe(200);
    expect(res.body.team).toEqual({
      id: 3,
      name: "Team Neon 2",
      titleId: 2,
      visibility: "public",
    });
  });

  it("POST /teams/:teamId/members should return 409 when member already exists", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 9 }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: "player" }] });

    const res = await request(app)
      .post("/teams/3/members")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ accountId: 9, role: "coach" });

    expect(res.statusCode).toBe(409);
    expect(res.body.message).toBe("Account is already a member of this team.");
  });

  it("GET /accounts/search should return invite candidates", async () => {
    app.locals.pool.query.mockResolvedValueOnce({ rowCount: 1 });
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [
        {
          id: 12,
          email: "teammate@example.com",
          display_name: "Team Mate",
        },
      ],
    });

    const res = await request(app)
      .get("/accounts/search?q=team")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.accounts).toEqual([
      {
        id: 12,
        displayName: "Team Mate",
      },
    ]);
  });

  it.each(["invitations", "members"])(
    "POST /teams/:teamId/%s should create a pending team invite",
    async (path) => {
      app.locals.pool.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 12 }] })
        .mockResolvedValueOnce({ rowCount: 0, rows: [] })
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [
            {
              id: 31,
              team_id: 3,
              invited_account_id: 12,
              invited_by_account_id: 7,
              role: "player",
              status: "pending",
              created_at: "2026-03-01T18:00:00.000Z",
            },
          ],
        })
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [
            {
              id: 31,
              team_id: 3,
              team_name: "Team Neon",
              invited_account_id: 12,
              invited_by_account_id: 7,
              role: "player",
              status: "pending",
              created_at: "2026-03-01T18:00:00.000Z",
            },
          ],
        });

      const res = await request(app)
        .post("/teams/3/" + path)
        .set("Authorization", `Bearer ${createToken()}`)
        .send({ accountId: 12, role: "player" });

      expect(res.statusCode).toBe(201);
      expect(res.body.invitation).toEqual({
        id: 31,
        teamId: 3,
        teamName: "Team Neon",
        invitedAccountId: 12,
        invitedByAccountId: 7,
        role: "player",
        status: "pending",
        createdAt: "2026-03-01T18:00:00.000Z",
      });
    },
  );

  it("POST /team-invitations/:invitationId/respond should accept an invite", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 31,
            team_id: 3,
            invited_account_id: 7,
            invited_by_account_id: 9,
            role: "player",
            status: "pending",
          },
        ],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 31,
            team_id: 3,
            team_name: "Team Neon",
            invited_account_id: 7,
            invited_by_account_id: 9,
            role: "player",
            status: "accepted",
            created_at: "2026-03-01T18:00:00.000Z",
          },
        ],
      });

    const res = await request(app)
      .post("/team-invitations/31/respond")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ decision: "accepted" });

    expect(res.statusCode).toBe(200);
    expect(res.body.invitation.status).toBe("accepted");
    expect(app.locals.pool.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO team_memberships"),
      [31, "accepted", 7, 3, 9, "player"],
    );
  });

  it("DELETE /teams/:teamId/members/:accountId should remove member", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ account_id: 9, team_id: 3, role: "player" }],
      });

    const res = await request(app)
      .delete("/teams/3/members/9")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe("Member removed.");
  });

  it("DELETE /teams/:teamId/members/:accountId should block self-removal through admin action", async () => {
    const res = await request(app)
      .delete("/teams/3/members/7")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe("Use Leave Team to remove yourself.");
  });

  it("DELETE /teams/:teamId should return 403 for manager (admin only action)", async () => {
    app.locals.pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .delete("/teams/3")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only team admins can delete teams.");
  });

  it("POST /teams/:teamId/members should return 403 when manager assigns admin role", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .post("/teams/3/members")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ accountId: 9, role: "admin" });

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only team admins can invite manager/admin roles.");
  });

  it("DELETE /teams/:teamId/members/:accountId should return 403 when manager removes admin", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .delete("/teams/3/members/9")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only team admins can remove manager/admin roles.");
  });

  it("DELETE /teams/:teamId/members/:accountId should block removing last admin", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ count: 1 }] });

    const res = await request(app)
      .delete("/teams/3/members/9")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe("Cannot remove the last team admin.");
  });

  it("DELETE /teams/:teamId should delete team", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3 }],
      });

    const res = await request(app)
      .delete("/teams/3")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe("Team deleted.");
  });

  it("POST /scrims should create scrim with pending status", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "pending",
          },
        ],
      });

    const res = await request(app)
      .post("/scrims")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({
        team1Id: 3,
        team2Id: 4,
        scheduledAt: "2026-03-01T18:00:00.000Z",
      });

    expect(res.statusCode).toBe(201);
    expect(res.body.scrim).toEqual({
      id: 20,
      team1Id: 3,
      team2Id: 4,
      scheduledAt: "2026-03-01T18:00:00.000Z",
      status: "pending",
    });
  });

  it("GET /scrims should list scrims", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, visibility: "public" }],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "pending",
          },
        ],
      });

    const res = await request(app)
      .get("/scrims?teamId=3&status=pending")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.scrims).toEqual([
      {
        id: 20,
        team1Id: 3,
        team2Id: 4,
        scheduledAt: "2026-03-01T18:00:00.000Z",
        status: "pending",
      },
    ]);
  });

  it("PATCH /scrims/:scrimId should update scrim fields", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 20, team1_id: 3, team2_id: 4 }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-02T18:00:00.000Z",
            status: "pending",
          },
        ],
      });

    const res = await request(app)
      .patch("/scrims/20")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({
        scheduledAt: "2026-03-02T18:00:00.000Z",
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.scrim).toEqual({
      id: 20,
      team1Id: 3,
      team2Id: 4,
      scheduledAt: "2026-03-02T18:00:00.000Z",
      status: "pending",
    });
  });

  it("PATCH /scrims/:scrimId should reject partial update that makes same team", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 20, team1_id: 3, team2_id: 4 }],
    });

    const res = await request(app)
      .patch("/scrims/20")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ team1Id: 4 });

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe("team IDs must differ.");
  });

  it("POST /scrims/:scrimId/confirm should confirm scrim", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 20, team1_id: 3, team2_id: 4 }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "confirmed",
          },
        ],
      });

    const res = await request(app)
      .post("/scrims/20/confirm")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.scrim).toEqual({
      id: 20,
      team1Id: 3,
      team2Id: 4,
      scheduledAt: "2026-03-01T18:00:00.000Z",
      status: "confirmed",
    });
  });

  it("POST /scrims/:scrimId/cancel should cancel scrim", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 20, team1_id: 3, team2_id: 4 }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "canceled",
          },
        ],
      });

    const res = await request(app)
      .post("/scrims/20/cancel")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.scrim).toEqual({
      id: 20,
      team1Id: 3,
      team2Id: 4,
      scheduledAt: "2026-03-01T18:00:00.000Z",
      status: "canceled",
    });
  });

  it("POST /scrims/:scrimId/respond should accept a pending scrim invite", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "pending",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "confirmed",
          },
        ],
      });

    const res = await request(app)
      .post("/scrims/20/respond")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ decision: "accepted" });

    expect(res.statusCode).toBe(200);
    expect(res.body.scrim).toEqual({
      id: 20,
      team1Id: 3,
      team2Id: 4,
      scheduledAt: "2026-03-01T18:00:00.000Z",
      status: "confirmed",
    });
  });

  it("POST /scrims/:scrimId/respond should reject a pending scrim invite", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "pending",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "canceled",
          },
        ],
      });

    const res = await request(app)
      .post("/scrims/20/respond")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ decision: "rejected" });

    expect(res.statusCode).toBe(200);
    expect(res.body.scrim.status).toBe("canceled");
  });

  it("POST /scrims/:scrimId/respond should block the requesting team", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "pending",
            requested_by_team_id: 3,
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .post("/scrims/20/respond")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ decision: "accepted" });

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Requesting team cannot respond to its own scrim invite.");
  });

  it("POST /scrims/:scrimId/respond should block users outside both teams", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "pending",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .post("/scrims/20/respond")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ decision: "accepted" });

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only managers of invited teams can respond to scrim invites.");
  });

  it("PATCH /teams/:teamId/members/:accountId/role should update role", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ account_id: 9, team_id: 3, role: "player" }],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ account_id: 9, team_id: 3, role: "coach" }],
      });

    const res = await request(app)
      .patch("/teams/3/members/9/role")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ role: "coach" });

    expect(res.statusCode).toBe(200);
    expect(res.body.membership).toEqual({
      accountId: 9,
      teamId: 3,
      role: "coach",
    });
  });

  it("PATCH /teams/:teamId/members/:accountId/role should require admin for elevated role changes", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ account_id: 9, team_id: 3, role: "player" }],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .patch("/teams/3/members/9/role")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ role: "manager" });

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only team admins can assign or remove manager/admin roles.");
  });

  it("PATCH /teams/:teamId/members/:accountId/role should block demoting the last admin", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ account_id: 9, team_id: 3, role: "admin" }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ count: 1 }] });

    const res = await request(app)
      .patch("/teams/3/members/9/role")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ role: "coach" });

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe("Cannot remove the last team admin.");
  });

  it("POST /teams/:teamId/leave should allow non-admin member to leave", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });

    const res = await request(app)
      .post("/teams/3/leave")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe("You left the team.");
  });

  it("POST /teams/:teamId/leave should block leaving as last admin", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ count: 1 }] });

    const res = await request(app)
      .post("/teams/3/leave")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe("Cannot leave team as the last team admin.");
  });

  it("GET /teams/:teamId should block non-members for private teams", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, name: "Team Neon", title_id: 1, visibility: "private" }],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .get("/teams/3")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("This team is private.");
  });

  it("GET /teams/:teamId/scrims should return calendar-friendly scrims", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, visibility: "public" }],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "confirmed",
            opponent_team_id: 4,
            opponent_team_name: "Team Bravo",
          },
        ],
      });

    const res = await request(app)
      .get("/teams/3/scrims")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.teamId).toBe(3);
    expect(res.body.upcoming).toBe(true);
    expect(res.body.scrims).toEqual([
      {
        id: 20,
        scheduledAt: "2026-03-01T18:00:00.000Z",
        opponent: { id: 4, name: "Team Bravo" },
        status: "confirmed",
      },
    ]);
  });

  it("GET /teams/:teamId/availability should return aggregate and current user availability", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 3 }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            slot_start: "2026-03-01T18:00:00.000Z",
            available_account_ids: [7, 9],
            available_count: 2,
            member_count: 2,
          },
        ],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ slot_start: "2026-03-01T18:00:00.000Z" }],
      });

    const res = await request(app)
      .get("/teams/3/availability?start=2026-03-01T00:00:00.000Z&days=7")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      teamId: 3,
      windowStart: "2026-03-01T00:00:00.000Z",
      windowEnd: "2026-03-08T00:00:00.000Z",
      mine: ["2026-03-01T18:00:00.000Z"],
      slots: [
        {
          startsAt: "2026-03-01T18:00:00.000Z",
          availableAccountIds: [7, 9],
          availableCount: 2,
          memberCount: 2,
          allAvailable: true,
        },
      ],
    });
  });

  it("PUT /teams/:teamId/availability should replace current user slots in the window", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 3 }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });

    const res = await request(app)
      .put("/teams/3/availability")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({
        windowStart: "2026-03-01T00:00:00.000Z",
        windowEnd: "2026-03-08T00:00:00.000Z",
        slots: ["2026-03-01T18:00:00.000Z", "2026-03-01T20:00:00.000Z"],
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.mine).toEqual(["2026-03-01T18:00:00.000Z", "2026-03-01T20:00:00.000Z"]);
    expect(app.locals.pool.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO team_availability"),
      [
        3,
        7,
        "2026-03-01T00:00:00.000Z",
        "2026-03-08T00:00:00.000Z",
        res.body.mine,
        [true, true],
        true,
      ],
    );
  });

  it("GET /teams/:teamId/scrims should block private team for non-member", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, visibility: "private" }],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .get("/teams/3/scrims")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("This team is private.");
  });

  it("GET /scrims should block team filter on private team for non-members", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, visibility: "private" }],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .get("/scrims?teamId=3")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("This team is private.");
  });

  it("GET /games should return available games", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 2,
      rows: [
        { id: 2, name: "Counter-Strike 2", short_name: "CS2" },
        { id: 1, name: "Valorant", short_name: "VAL" },
      ],
    });

    const res = await request(app).get("/games");

    expect(res.statusCode).toBe(200);
    expect(res.body.games).toEqual([
      {
        id: 2,
        slug: "counter-strike-2",
        name: "Counter-Strike 2",
        shortName: "CS2",
      },
      {
        id: 1,
        slug: "valorant",
        name: "Valorant",
        shortName: "VAL",
      },
    ]);
  });

  it("GET /games/:gameId/roles should return roles for a game slug", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 2,
      rows: [
        {
          id: 2,
          name: "Counter-Strike 2",
          short_name: "CS2",
          positions: ["entry-fragger", "awper", "rifler", "support", "igl"],
        },
        { id: 1, name: "Valorant", short_name: "VAL" },
      ],
    });

    const res = await request(app).get("/games/counter-strike-2/roles");

    expect(res.statusCode).toBe(200);
    expect(res.body.game).toEqual({
      id: 2,
      slug: "counter-strike-2",
      name: "Counter-Strike 2",
      shortName: "CS2",
    });
    expect(res.body.roles).toEqual(["entry-fragger", "awper", "rifler", "support", "igl"]);
  });

  it("GET /games/:gameId/roles should return 404 for unknown slug", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 1, name: "Valorant", short_name: "VAL" }],
    });

    const res = await request(app).get("/games/unknown-game/roles");

    expect(res.statusCode).toBe(404);
    expect(res.body.message).toBe("Game not found.");
  });

  it("PATCH /teams/:teamId should return 403 for non-manager role", async () => {
    app.locals.pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .patch("/teams/3")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ name: "No Access Team" });

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only team owners/managers can update team settings.");
  });

  it("POST /teams/:teamId/members should return 403 for non-manager role", async () => {
    app.locals.pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .post("/teams/3/members")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ accountId: 9, role: "player" });

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only team owners/managers can invite players.");
  });

  it("POST /scrims should return 403 when user cannot manage either team", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .post("/scrims")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({
        team1Id: 3,
        team2Id: 4,
        scheduledAt: "2026-03-01T18:00:00.000Z",
      });

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe("Only team owners/managers can schedule scrims.");
  });

  it("POST /scrim-posts should create a marketplace scrim post", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 3, title_id: 1 }] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 50,
            host_team_id: 3,
            title_id: 1,
            starts_at: "2026-04-01T20:00:00.000Z",
            ends_at: "2026-04-01T22:00:00.000Z",
            notes: "BO3",
            status: "open",
            created_by_account_id: 7,
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 50,
            host_team_id: 3,
            host_team_name: "Team Alpha",
            title_id: 1,
            title_name: "Valorant",
            starts_at: "2026-04-01T20:00:00.000Z",
            ends_at: "2026-04-01T22:00:00.000Z",
            notes: "BO3",
            status: "open",
            created_by_account_id: 7,
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      });

    const res = await request(app)
      .post("/scrim-posts")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({
        hostTeamId: 3,
        startsAt: "2026-04-01T20:00:00.000Z",
        endsAt: "2026-04-01T22:00:00.000Z",
        notes: "BO3",
      });

    expect(res.statusCode).toBe(201);
    expect(res.body.post).toMatchObject({
      id: 50,
      hostTeamId: 3,
      hostTeamName: "Team Alpha",
      titleId: 1,
      titleName: "Valorant",
      status: "open",
    });
  });

  it("POST /scrim-posts should require half-hour start times", async () => {
    const res = await request(app)
      .post("/scrim-posts")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({
        hostTeamId: 3,
        startsAt: "2026-04-01T20:17:00.000Z",
        endsAt: "2026-04-01T22:17:00.000Z",
        notes: "BO3",
      });

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe("startsAt must be on the hour or half-hour.");
  });

  it("POST /scrim-posts/:postId/applications should create an application", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 50, host_team_id: 3, title_id: 1, status: "open" }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 4, title_id: 1 }] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 70,
            scrim_post_id: 50,
            requesting_team_id: 4,
            requested_by_account_id: 7,
            message: "We can run server",
            status: "pending",
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 70,
            scrim_post_id: 50,
            requesting_team_id: 4,
            requesting_team_name: "Team Bravo",
            requested_by_account_id: 7,
            message: "We can run server",
            status: "pending",
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 90,
            conversation_type: "team",
            team1_id: 3,
            team2_id: 4,
            created_by_account_id: 7,
            scrim_post_id: 50,
            scrim_application_id: 70,
            created_at: "2026-03-01T00:00:00.000Z",
            updated_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 91,
            conversation_id: 90,
            sender_team_id: 4,
            sender_account_id: 7,
            body: "We can run server",
            message_type: "scrim_request",
            metadata: {},
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });

    const res = await request(app)
      .post("/scrim-posts/50/applications")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({
        requestingTeamId: 4,
        message: "We can run server",
      });

    expect(res.statusCode).toBe(201);
    expect(res.body.application).toMatchObject({
      id: 70,
      scrimPostId: 50,
      requestingTeamId: 4,
      requestingTeamName: "Team Bravo",
      status: "pending",
    });
  });

  it("GET /scrim-applications/mine should list applications for managed teams", async () => {
    app.locals.pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [
        {
          id: 70,
          scrim_post_id: 50,
          requesting_team_id: 4,
          requesting_team_name: "Team Bravo",
          requested_by_account_id: 7,
          message: "We can run server",
          status: "pending",
          created_at: "2026-03-01T00:00:00.000Z",
        },
      ],
    });

    const res = await request(app)
      .get("/scrim-applications/mine")
      .set("Authorization", `Bearer ${createToken()}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.applications).toEqual([
      {
        id: 70,
        scrimPostId: 50,
        requestingTeamId: 4,
        requestingTeamName: "Team Bravo",
        requestedByAccountId: 7,
        message: "We can run server",
        status: "pending",
        createdAt: "2026-03-01T00:00:00.000Z",
      },
    ]);
  });

  it("PATCH /scrim-applications/:applicationId/decision should accept application", async () => {
    const client = { query: app.locals.pool.query, release: jest.fn() };
    app.locals.pool.connect = jest.fn().mockResolvedValue(client);
    app.locals.pool.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 70,
            scrim_post_id: 50,
            requesting_team_id: 4,
            application_status: "pending",
            host_team_id: 3,
            starts_at: "2026-04-01T20:00:00.000Z",
            post_status: "open",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 70,
            scrim_post_id: 50,
            requesting_team_id: 4,
            requested_by_account_id: 7,
            message: "Ready",
            status: "accepted",
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 90,
            conversation_type: "team",
            team1_id: 3,
            team2_id: 4,
            created_by_account_id: 7,
            scrim_post_id: 50,
            scrim_application_id: 70,
            created_at: "2026-03-01T00:00:00.000Z",
            updated_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 91,
            conversation_id: 90,
            sender_team_id: 3,
            sender_account_id: 7,
            body: "Accepted the scrim request.",
            message_type: "scrim_response",
            metadata: {},
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 70,
            scrim_post_id: 50,
            requesting_team_id: 4,
            requesting_team_name: "Team Bravo",
            requested_by_account_id: 7,
            message: "Ready",
            status: "accepted",
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      });

    const res = await request(app)
      .patch("/scrim-applications/70/decision")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ decision: "accepted" });

    expect(res.statusCode).toBe(200);
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalled();
    expect(res.body.application).toMatchObject({
      id: 70,
      scrimPostId: 50,
      status: "accepted",
    });
  });

  it("POST /conversations should open a team conversation", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 4 }] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 90,
            conversation_type: "team",
            team1_id: 3,
            team2_id: 4,
            created_by_account_id: 7,
            scrim_post_id: null,
            scrim_application_id: null,
            created_at: "2026-03-01T00:00:00.000Z",
            updated_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      });

    const res = await request(app)
      .post("/conversations")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ teamId: 3, recipientTeamId: 4 });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ conversationId: 90 });
  });

  it("POST /conversations/:conversationId/messages should send a team message", async () => {
    app.locals.pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 90, conversation_type: "team", team1_id: 3, team2_id: 4 }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 91,
            conversation_id: 90,
            sender_team_id: 3,
            sender_account_id: 7,
            body: "Can you do 8:30?",
            message_type: "message",
            metadata: {},
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 91,
            conversation_id: 90,
            sender_team_id: 3,
            sender_team_name: "Team Alpha",
            sender_account_id: 7,
            sender_display_name: "Player",
            body: "Can you do 8:30?",
            message_type: "message",
            metadata: {},
            created_at: "2026-03-01T00:00:00.000Z",
          },
        ],
      });

    const res = await request(app)
      .post("/conversations/90/messages")
      .set("Authorization", `Bearer ${createToken()}`)
      .send({ senderTeamId: 3, body: "Can you do 8:30?" });

    expect(res.statusCode).toBe(201);
    expect(res.body.message).toMatchObject({
      id: 91,
      conversationId: 90,
      senderTeamId: 3,
      senderTeamName: "Team Alpha",
      body: "Can you do 8:30?",
      messageType: "message",
    });
  });

  it("supports signup to login to team creation to scrim scheduling workflow", async () => {
    const loginPasswordHash = await bcrypt.hash("sample-password-123", 10);

    app.locals.pool.query
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 7,
            email: "captain@example.com",
            display_name: "Captain",
            bio: null,
            timezone: null,
            discord_handle: null,
          },
        ],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 7,
            email: "captain@example.com",
            password_hash: loginPasswordHash,
            display_name: "Captain",
            bio: null,
            timezone: null,
            discord_handle: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 3, name: "Team Workflow", title_id: 1, visibility: "private" }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 20,
            team1_id: 3,
            team2_id: 4,
            scheduled_at: "2026-03-01T18:00:00.000Z",
            status: "pending",
          },
        ],
      });

    const signupRes = await request(app).post("/auth/signup").send({
      email: "captain@example.com",
      password: "sample-password-123",
      displayName: "Captain",
    });

    expect(signupRes.statusCode).toBe(201);
    expect(typeof signupRes.body.token).toBe("string");

    const loginRes = await request(app).post("/auth/login").send({
      email: "captain@example.com",
      password: "sample-password-123",
    });

    expect(loginRes.statusCode).toBe(200);
    expect(typeof loginRes.body.token).toBe("string");

    const teamRes = await request(app)
      .post("/teams")
      .set("Authorization", `Bearer ${loginRes.body.token}`)
      .send({
        name: "Team Workflow",
        titleId: 1,
      });

    expect(teamRes.statusCode).toBe(201);
    expect(teamRes.body.team).toEqual({
      id: 3,
      name: "Team Workflow",
      titleId: 1,
      visibility: "private",
    });

    const scrimRes = await request(app)
      .post("/scrims")
      .set("Authorization", `Bearer ${loginRes.body.token}`)
      .send({
        team1Id: teamRes.body.team.id,
        team2Id: 4,
        scheduledAt: "2026-03-01T18:00:00.000Z",
      });

    expect(scrimRes.statusCode).toBe(201);
    expect(scrimRes.body.scrim).toEqual({
      id: 20,
      team1Id: 3,
      team2Id: 4,
      scheduledAt: "2026-03-01T18:00:00.000Z",
      status: "pending",
    });
  });
});
