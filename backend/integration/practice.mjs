// Run against a migrated disposable Postgres database with TEST_DATABASE_URL set.
import assert from "node:assert/strict";
import test from "node:test";
import request from "supertest";
import { issueSession } from "../src/services/sessions.js";
import { randomUUID } from "node:crypto";

test("catalog, weekly responses, lobby and recurring bookings", async () => {
  assert.ok(process.env.TEST_DATABASE_URL, "Set TEST_DATABASE_URL to a migrated test database");
  process.env.DB_URL = process.env.TEST_DATABASE_URL;
  delete process.env.WEBSOCKET_EVENTS_URL;
  const { default: app } = await import("../src/app.js");
  const pool = app.locals.pool;
  const db = await pool.connect();
  // Keep requests in one outer transaction. API transactions use savepoints so
  // the conflict case exercises actual PostgreSQL rollback and trigger behavior.
  const query = (...args) => db.query(...args);
  app.locals.pool = {
    query,
    connect: async () => ({
      query: (sql, ...params) =>
        query(
          {
            BEGIN: "SAVEPOINT operation",
            COMMIT: "RELEASE SAVEPOINT operation",
            ROLLBACK: "ROLLBACK TO operation",
          }[sql] ?? sql,
          ...params,
        ),
      release() {},
    }),
  };
  try {
    await query("BEGIN");
    const tag = randomUUID();
    async function account() {
      const email = randomUUID() + "@example.test";
      const {
        rows: [row],
      } = await query(
        "INSERT INTO accounts(email,password_hash) VALUES ($1,'fixture') RETURNING id",
        [email],
      );
      const token = await issueSession(app.locals, row.id, "fixture");
      return async (method, url, body, expected = method === "post" ? 201 : 200) => {
        const result = await request(app)[method](url).auth(token, { type: "bearer" }).send(body);
        assert.equal(
          result.status,
          expected,
          method + " " + url + " " + JSON.stringify(result.body).slice(0, 500),
        );
        return result.body;
      };
    }
    const host = await account(),
      guest = await account();
    const {
      rows: [title],
    } = await query(
      "INSERT INTO titles(name,positions) VALUES ($1,ARRAY['pilot','navigator']) RETURNING id,slug",
      ["Pilot " + tag],
    );
    const {
      rows: [fallback],
    } = await query("INSERT INTO titles(name) VALUES ($1) RETURNING id,slug", [
      "競技" +
        tag.replace(/[0-9a-f]/g, (char) => String.fromCharCode(0x4e00 + parseInt(char, 16))),
    ]);
    assert.match(fallback.slug, /^title-/);
    const {
      rows: [solo, relay],
    } = await query(
      `INSERT INTO title_formats(title_id,name,lineup_size,team_count,duration_minutes,is_default)
 VALUES ($1,'Solo',1,2,15,true),($1,'Relay',3,4,45,false) RETURNING id`,
      [title.id],
    );
    const game = (await host("get", "/games")).games.find((g) => g.id === title.id);
    assert.equal(game.formats.length, 2);
    assert.deepEqual((await host("get", "/games/" + title.slug + "/roles")).roles, [
      "pilot",
      "navigator",
    ]);
    const team = async (agent, name, formatId) =>
      (await agent("post", "/teams", { name: name + tag, titleId: title.id, formatId })).team;
    const a = await team(host, "Host");
    assert.equal(a.format.lineupSize, 1);
    assert.equal((await host("get", "/teams/" + a.id)).members[0].lineupRole, "starter");
    await query("SAVEPOINT invalid_format");
    await host(
      "post",
      "/teams",
      { name: "Wrong title " + tag, titleId: fallback.id, formatId: relay.id },
      400,
    );
    await query("ROLLBACK TO invalid_format");
    const b = await team(guest, "First", relay.id);
    const c = await team(guest, "Second", relay.id);
    const d = await team(guest, "Third", relay.id);
    const url = "/teams/" + a.id;
    await host("patch", url, { lineupSize: 0 }, 400);
    assert.equal((await host("patch", url, { lineupSize: 12 })).team.format.lineupSize, 12);
    await host("patch", url, { lineupSize: null, formatId: relay.id });
    const avail = url + "/availability";
    const windowStart = "2027-03-07T05:00:00.000Z",
      windowEnd = "2027-03-14T05:00:00.000Z";
    await host("put", avail, {
      windowStart,
      windowEnd,
      scope: "weekly",
      timeZone: "America/New_York",
      slots: ["2027-03-08T00:00:00Z"],
      unavailable: ["2027-03-08T00:30:00Z"],
    });
    const read = () => host("get", avail + "?days=7&start=2027-03-14T04:00:00Z");
    const yes = "2027-03-14T23:00:00.000Z",
      no = "2027-03-14T23:30:00.000Z";
    assert.deepEqual((await read()).mine, [yes]);
    assert.deepEqual((await read()).unavailable, [no]);
    const next = {
      windowStart: "2027-03-14T04:00:00Z",
      windowEnd: "2027-03-21T04:00:00Z",
      slots: [],
      scope: "changes",
    };
    await host("put", avail, { ...next, unknown: [yes], unavailable: [no] });
    assert.deepEqual((await read()).mine, []);
    assert.equal((await read()).overrideSlots.length, 2);
    await host("put", avail, { ...next, scope: "inherit" });
    assert.deepEqual((await read()).mine, [yes]);
    const at = (day, hour = 18) =>
      new Date(Date.UTC(new Date().getFullYear() + 2, 4, day, hour)).toISOString();
    const post = (
      await host("post", "/scrim-posts", {
        hostTeamId: a.id,
        startsAt: at(1),
        endsAt: at(1, 19),
        additionalStarts: [at(8), at(15)],
      })
    ).post;
    const path = "/practice/posts/" + post.id;
    const list = async () => (await host("get", path)).dates;
    assert.equal((await list()).length, 3);
    await guest("get", path, undefined, 403);
    const outsider = await account();
    await host("patch", url, { formatId: solo.id });
    for (const [i, t] of [b, c, d].entries()) {
      const current = (await guest("get", "/scrim-posts?titleId=" + title.id)).posts.find(
        (p) => p.id === post.id,
      );
      assert.equal(current.teamCount, i + 1);
      const publicPost = (await outsider("get", "/scrim-posts?titleId=" + title.id)).posts.find(
        (p) => p.id === post.id,
      );
      assert.equal(publicPost.teamCount, i + 1);
      assert.equal(publicPost.scrimId, null);
      if (i > 0) assert.ok(current.scrimId);
      assert.equal(current.hostBusy, false);
      const { application } = await guest("post", "/scrim-posts/" + post.id + "/applications", {
        requestingTeamId: t.id,
      });
      await host("patch", "/scrim-applications/" + application.id + "/decision", {
        decision: "accepted",
      });
    }
    const calendar = async () => (await guest("get", "/teams/" + d.id + "/scrims")).scrims;
    const match = (await calendar())[0];
    const cancellations = async (id) =>
      (
        await query("SELECT team_id FROM practice_commitments WHERE scrim_id=$1 AND canceled", [
          id,
        ])
      ).rows.map((r) => r.team_id);
    const reply = async (id, application = false) =>
      (
        await query(
          "SELECT replied_at::text AS instant FROM practice_requests WHERE " +
            (application ? "application_id" : "scrim_id") +
            "=$1",
          [id],
        )
      ).rows[0].instant;
    assert.equal(match.participants.length, 4);
    assert.equal(match.format.durationMinutes, 45);
    assert.equal(match.format.teamCount, 4);
    await guest("post", "/scrims/" + match.id + "/cancel", {}, 409);
    assert.equal((await guest("get", "/scrim-posts?titleId=" + title.id)).posts.length, 2);
    const modify = (dates, action = "edit", scope = "series") => ({
      action,
      scope,
      durationMinutes: 45,
      dates: dates.map((r) => ({
        ...r,
        start: new Date(Date.parse(r.start) + 3600000).toISOString(),
      })),
    });
    await guest("post", "/scrims/" + match.id + "/leave", { teamId: b.id }, 200);
    assert.deepEqual(await cancellations(match.id), [b.id]);
    assert.equal((await calendar())[0].participants.length, 3);
    assert.deepEqual((await guest("get", "/teams/" + b.id + "/scrims")).scrims, []);
    const rejoin = (
      await guest("post", "/scrim-posts/" + post.id + "/applications", { requestingTeamId: b.id })
    ).application;
    await host("patch", "/scrim-applications/" + rejoin.id + "/decision", {
      decision: "accepted",
    });
    assert.deepEqual(await cancellations(match.id), []);
    assert.ok(await reply(rejoin.id, true));
    assert.equal((await calendar())[0].participants.length, 4);
    const upcoming = await list();
    const later = upcoming[1];
    const pending = await guest("post", "/scrim-posts/" + later.id + "/applications", {
      requestingTeamId: d.id,
    });
    const before = await list();
    assert.equal(before.length, 3);
    const { scrim } = await host("post", "/scrims", {
      team1Id: a.id,
      team2Id: b.id,
      scheduledAt: at(1, 19),
      durationMinutes: 45,
      additionalStarts: [at(8, 19)],
    });
    const direct = "/practice/scrims/" + scrim.id;
    assert.equal((await host("get", direct)).dates.length, 2);
    await guest("post", "/scrims/" + scrim.id + "/respond", { decision: "accepted" }, 200);
    // The editor moves the last date first, so this conflict occurs after
    // two successful writes. Verify the full set, including revisions.
    await host("patch", path, modify(before), 409);
    assert.deepEqual(await list(), before);
    assert.equal((await calendar())[0].scheduledAt, at(1));
    const directDates = (await host("get", direct)).dates;
    await host("patch", direct, modify(directDates, "cancel"));
    assert.deepEqual(await cancellations(scrim.id), [a.id]);
    assert.ok(await reply(scrim.id));
    const { offerId } = await host("patch", path, modify(before));
    assert.ok(offerId);
    assert.equal((await calendar())[0].scheduledAt, at(1));
    await host("patch", "/offers/" + offerId, { teamId: a.id, decision: "accept" }, 403);
    for (const t of [b, c, d]) {
      const { status } = await guest("patch", "/offers/" + offerId, {
        teamId: t.id,
        decision: "accept",
      });
      assert.equal(status, t === d ? "accepted" : "pending");
    }
    const status = (await guest("get", "/scrim-applications/mine")).applications.find(
      (a) => a.id === pending.application.id,
    ).status;
    assert.equal(status, "withdrawn");
    assert.equal((await calendar())[0].scheduledAt, at(1, 19));
    await host("patch", path, modify(before, "cancel"), 409);
    await host("patch", path, modify([(await list())[0]], "cancel", "one"));
    assert.equal((await calendar())[0].status, "canceled");
    assert.equal((await host("get", "/practice/posts/" + before[1].id)).dates.length, 2);
    // New title, custom ladder, and a 15 minute format without relying on any seeded game.
    const rival = "/teams/" + b.id;
    const profile = {
      region: "East",
      languages: ["English"],
      servers: ["Riverside"],
      level: "Flight B",
      league: "Invitational",
      objectives: "Timing",
      preferences: "Short blocks",
      formats: [relay.id],
      shareWindows: false,
    };
    await query(
      "UPDATE titles SET competitive_levels=ARRAY['Flight C','Flight B','Flight A'] WHERE id=$1",
      [title.id],
    );
    await host("patch", url, { visibility: "public" });
    await guest("put", url + "/competition", profile, 403);
    await host("put", url + "/competition", { ...profile, level: "Advanced" }, 400);
    await host("put", url + "/competition", { ...profile, formats: [-1] }, 400);
    await host("put", url + "/competition", profile);
    assert.equal((await guest("get", url + "/competition")).team.level, "Flight B");
    await guest("put", rival + "/competition", profile);
    await guest("patch", rival, { formatId: solo.id, visibility: "private" });
    await host("get", rival + "/competition", undefined, 404);
    const saved = url + "/partners/" + b.id;
    await host("put", saved, {}, 400);
    await guest("patch", rival, { visibility: "public" });
    await guest("put", saved, {}, 403);
    await host("put", saved, {});
    await guest("get", url + "/activity", undefined, 403);
    await guest("get", url + "/discovery", undefined, 403);
    const discover = async () =>
      (await host("get", url + "/discovery?start=" + at(18))).teams.find((t) => t.id === b.id);
    const window = { windowStart: at(18), windowEnd: at(20), slots: [at(19)], scope: "changes" };
    await host("put", avail, window);
    await guest("put", rival + "/availability", window);
    assert.deepEqual((await discover()).windows, []);
    assert.equal((await discover()).favorite, true);
    await guest("put", rival + "/competition", { ...profile, shareWindows: true });
    assert.deepEqual((await discover()).windows, []); // The manager is still staff.
    await query("UPDATE team_memberships SET lineup_role='starter' WHERE team_id=$1", [b.id]);
    const result = await discover();
    assert.ok(result.windows.includes(at(19)));
    assert.equal(result.players, undefined);
    const duplicate = (
      await host("post", "/scrims", { team1Id: a.id, team2Id: b.id, scheduledAt: at(19) })
    ).scrim;
    assert.ok(!(await discover()).windows.includes(at(19)));
    await guest("post", "/scrims/" + duplicate.id + "/respond", { decision: "rejected" }, 200);
    assert.ok(await reply(duplicate.id));
    assert.deepEqual(await cancellations(duplicate.id), []);
    assert.ok((await discover()).windows.includes(at(19)));
    await host("delete", saved);
    assert.equal((await discover()).favorite, false);
    const opening = (
      await host("post", "/scrim-posts", {
        hostTeamId: a.id,
        startsAt: at(19, 17),
        endsAt: at(19, 18),
      })
    ).post;
    const { application } = await guest("post", "/scrim-posts/" + opening.id + "/applications", {
      requestingTeamId: b.id,
    });
    const proposal = {
      teamId: a.id,
      kind: "applications",
      id: application.id,
      start: at(19),
      durationMinutes: 30,
      note: "Later?",
    };
    const first = await host("post", "/offers", proposal);
    const firstReply = await reply(application.id, true);
    assert.ok(firstReply);
    await host(
      "patch",
      "/scrim-applications/" + application.id + "/decision",
      { decision: "accepted" },
      409,
    );
    await guest("post", "/offers", { ...proposal, teamId: b.id }, 409);
    const counter = await guest("post", "/offers", {
      ...proposal,
      teamId: b.id,
      previousId: first.id,
      durationMinutes: 15,
    });
    await host("patch", "/offers/" + first.id, { teamId: a.id, decision: "accept" }, 409);
    const activity = await host("get", url + "/activity");
    assert.equal(activity.offers.find((o) => o.id === first.id).status, "superseded");
    assert.equal(activity.requests.find((r) => r.id === application.id).start, at(19, 17));
    await host("patch", "/offers/" + counter.id, { teamId: a.id, decision: "accept" });
    assert.equal(await reply(application.id, true), firstReply);
    const games = async () => (await host("get", url + "/scrims")).scrims;
    const booked = (await games()).find((g) => g.postId === opening.id);
    assert.equal(booked.scheduledAt, at(19));
    assert.equal(Date.parse(booked.endsAt) - Date.parse(booked.scheduledAt), 900000);
    assert.equal((await discover()).windows.includes(at(19)), false);
    await host("patch", "/scrims/" + booked.id, { scheduledAt: at(19, 20) }, 409);
    const {
      rows: [mode],
    } = await query(
      "INSERT INTO title_formats(title_id,name,lineup_size,team_count,duration_minutes) VALUES($1,'Tandem',2,2,35) RETURNING id",
      [title.id],
    );
    const invitation = (
      await host("post", "/scrims", { team1Id: a.id, team2Id: b.id, scheduledAt: at(21) })
    ).scrim;
    await guest("patch", "/scrims/" + invitation.id, { scheduledAt: at(21, 19) }, 403);
    const directProposal = {
      ...proposal,
      teamId: b.id,
      kind: "scrims",
      id: invitation.id,
      formatId: mode.id,
      start: at(21, 19),
      durationMinutes: 35,
    };
    await guest("post", "/offers", { ...directProposal, formatId: relay.id }, 400);
    const offer = await guest("post", "/offers", directProposal);
    const counteredAt = await reply(invitation.id);
    assert.ok(counteredAt);
    assert.equal((await games()).find((g) => g.id === invitation.id).offer, "incoming");
    await query("SAVEPOINT old_response");
    await guest("post", "/scrims/" + invitation.id + "/respond", { decision: "accepted" }, 409);
    await query("ROLLBACK TO old_response");
    await host("patch", "/offers/" + offer.id, { teamId: a.id, decision: "accept" });
    const accepted = (await games()).find((g) => g.id === invitation.id);
    assert.equal(await reply(invitation.id), counteredAt);
    assert.equal(accepted.status, "confirmed");
    assert.equal(accepted.format.lineupSize, 2);
    assert.equal(accepted.scheduledAt, at(21, 19));
    const change = await guest("post", "/offers", { ...directProposal, start: at(22) });
    await host("patch", "/offers/" + change.id, { teamId: a.id, decision: "decline" });
    const second = await guest("post", "/offers", { ...directProposal, start: at(22) });
    // A competing confirmation can arrive after the proposal. A failed final
    // approval must not change the old booking or consume the offer.
    const intervening = (
      await host("post", "/scrims", { team1Id: a.id, team2Id: c.id, scheduledAt: at(22) })
    ).scrim;
    await guest("post", "/scrims/" + intervening.id + "/respond", { decision: "accepted" }, 200);
    await host("patch", "/offers/" + second.id, { teamId: a.id, decision: "accept" }, 409);
    const stillPending = (await guest("get", rival + "/activity")).offers.find(
      (o) => o.id === second.id,
    );
    assert.equal(stillPending.status, "pending");
    assert.deepEqual(stillPending.approvals, [b.id]);
    await guest("patch", "/offers/" + second.id, { teamId: b.id, decision: "withdraw" });
    assert.equal((await games()).find((g) => g.id === invitation.id).scheduledAt, at(21, 19));
    const manage = "/practice/scrims/" + invitation.id;
    const latest = (await host("get", manage)).dates[0];
    const proposed = await host("patch", manage, {
      action: "edit",
      scope: "one",
      dates: [latest],
      durationMinutes: 35,
      formatId: solo.id,
    });
    assert.ok(proposed.offerId);
    assert.equal((await games()).find((g) => g.id === invitation.id).format.id, mode.id);
    await guest("patch", "/offers/" + proposed.offerId, { teamId: b.id, decision: "accept" });
    assert.equal((await games()).find((g) => g.id === invitation.id).format.id, solo.id);
    const historyRoute = url + "/activity/history";
    await guest("get", historyRoute, undefined, 403);
    const testPost = (
      await host("post", "/scrim-posts", {
        hostTeamId: a.id,
        startsAt: at(23),
        endsAt: at(23, 19),
      })
    ).post;
    const apply = async (message) =>
      (
        await guest("post", "/scrim-posts/" + testPost.id + "/applications", {
          requestingTeamId: b.id,
          message,
        })
      ).application;
    const initial = await apply("first attempt");
    const withdraw = "/scrim-applications/" + initial.id + "/withdraw";
    await host("patch", withdraw, { teamId: b.id }, 403);
    await host("patch", withdraw, { teamId: a.id }, 409);
    const live = await host("post", "/offers", {
      ...proposal,
      id: initial.id,
      start: at(23, 20),
    });
    const pendingReply = (await guest("get", rival + "/activity?pending=1")).offers.find(
      (o) => o.id === live.id,
    );
    assert.equal(pendingReply.expiresAt, at(23));
    await guest("patch", withdraw, { teamId: b.id });
    await guest("patch", withdraw, { teamId: b.id }, 409);
    await guest("patch", "/offers/" + live.id, { teamId: b.id, decision: "accept" }, 409);
    const retry = await apply("second attempt");
    assert.notEqual(initial.id, retry.id);
    await host("patch", "/scrim-applications/" + retry.id + "/decision", {
      decision: "rejected",
    });
    assert.ok(await reply(retry.id, true));
    const final = await apply("last attempt");
    await query(
      "UPDATE scrim_posts SET starts_at='2020-01-01',ends_at='2020-01-01 01:00' WHERE id=$1",
      [testPost.id],
    );
    await query(
      "UPDATE application_terms SET starts_at='2020-01-01',ends_at='2020-01-01 01:00' WHERE application_id=$1",
      [final.id],
    );
    await host(
      "patch",
      "/scrim-applications/" + final.id + "/decision",
      { decision: "accepted" },
      409,
    );
    const decisions = (await host("get", historyRoute + "?filter=applications")).entries;
    assert.equal(decisions.find((r) => r.id === initial.id).status, "withdrawn");
    assert.equal(decisions.find((r) => r.id === initial.id).start, at(23));
    assert.equal(decisions.find((r) => r.id === retry.id).status, "declined");
    assert.equal(decisions.find((r) => r.id === final.id).status, "expired");
    assert.equal(
      (await host("get", historyRoute + "?filter=offers")).entries.find((r) => r.id === live.id)
        .status,
      "superseded",
    );
    // A new response to the original terms after a counteroffer timed out
    // must not rewrite that earlier offer's recorded outcome.
    const elapsed = await guest("post", "/offers", { ...directProposal, start: at(20) });
    assert.equal(
      (await host("get", url + "/activity?pending=1")).offers.find((o) => o.id === elapsed.id)
        .expiresAt,
      at(20),
    );
    await query(
      "UPDATE practice_offers SET created_at='2020-01-01',expires_at='2020-01-02' WHERE id=$1",
      [elapsed.id],
    );
    await host("patch", "/offers/" + elapsed.id, { teamId: a.id, decision: "accept" }, 409);
    assert.ok(
      !(await host("get", url + "/activity?pending=1")).offers.some((o) => o.id === elapsed.id),
    );
    // Confirmed bookings stay private before and after the start. A historical booking
    // stays private even if both clients submit the retired opt-in.
    const routes = [url + "/scrims?upcoming=false", "/scrims?teamId=" + a.id, "/scrims"];
    for (const route of routes)
      assert.ok(!(await outsider("get", route)).scrims.some((m) => m.id === invitation.id));
    await query("UPDATE scrims SET scheduled_at='2020-01-03' WHERE id=$1", [invitation.id]);
    assert.equal(
      (await host("get", historyRoute + "?filter=offers")).entries.find(
        (o) => o.id === elapsed.id,
      ).status,
      "expired",
    );
    const previous = (await host("get", historyRoute + "?filter=completed")).entries;
    assert.equal(previous[0].opponentId, b.id);
    assert.equal(previous[0].id, invitation.id);
    const legacy = { ...profile, shareHistory: true, shareWindows: true };
    await host("put", url + "/competition", legacy);
    await guest("put", rival + "/competition", legacy);
    for (const path of [url, rival]) {
      const response = await outsider("get", path + "/competition");
      assert.equal(response.history, undefined);
      assert.equal(response.team.shareHistory, undefined);
      assert.equal(response.team.shareWindows, true);
    }
    assert.equal((await discover()).history, 1);
    for (const route of routes) {
      assert.ok(!(await outsider("get", route)).scrims.some((m) => m.id === invitation.id));
      assert.ok((await host("get", route)).scrims.some((m) => m.id === invitation.id));
      assert.ok((await guest("get", route)).scrims.some((m) => m.id === invitation.id));
    }
    const posts = "/scrim-posts?hostTeamId=" + a.id;
    assert.ok(!(await outsider("get", posts)).posts.some((p) => p.id === testPost.id));
    assert.ok((await host("get", posts)).posts.some((p) => p.id === testPost.id));
    assert.deepEqual((await outsider("get", posts + "&status=closed")).posts, []);
    assert.deepEqual((await outsider("get", posts + "&status=canceled")).posts, []);
  } finally {
    await query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
