import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { seedFeedback } from "./feedback.js";
import { seedRecruitment } from "./recruitment.js";
import { seedInsights } from "./insights.js";
import { seedReliability } from "./reliability.js";
import bcrypt from "bcryptjs";
import pg from "pg";
import { games, people, roster } from "./clubs.js";
import { getOrCreateTeamConversation } from "../src/services/messages.service.js";

const password = "practice-room";
const zone = "America/New_York";
const horizon = 28;

async function createWorld(db) {
  await db.query(
    await readFile(new URL("../seeds/001_seed_titles.sql", import.meta.url), "utf8"),
  );
  const titles = (await db.query("SELECT id, name FROM titles")).rows;
  const hash = await bcrypt.hash(password, 10);
  const accounts = new Map();
  async function account({ handle, name, bio }) {
    if (accounts.has(handle)) return accounts.get(handle);
    const email = handle + "@axiom.test";
    const { rows } = await db.query(
      `INSERT INTO accounts (email, password_hash, display_name, bio, timezone, discord_handle)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (email) DO NOTHING RETURNING id`,
      [email, hash, name, bio, zone, handle + ".gg"],
    );
    if (!rows.length)
      throw new Error(
        "Demo email already in use: " + email + ". Use a separate development database.",
      );
    accounts.set(handle, rows[0].id);
    return rows[0].id;
  }

  const world = [];
  for (const [g, game] of games.entries()) {
    const title = titles.find((t) => t.name === game.name).id;
    const clubs = [];
    for (const [i, name] of game.clubs.entries()) {
      const {
        rows: [team],
      } = await db.query(
        "INSERT INTO teams (title_id,name,visibility) VALUES ($1,$2,$3) RETURNING id,practice_format(teams) AS format",
        [title, name, i === 0 && (g === 2 || g === 5) ? "private" : "public"],
      );
      const members = [];
      for (const person of roster(g, i, team.format.lineupSize)) {
        const id = await account(person);
        await db.query(
          "INSERT INTO team_memberships (account_id,team_id,role) VALUES ($1,$2,$3)",
          [id, team.id, person.role],
        );
        members.push(id);
      }
      clubs.push({ id: team.id, title, lead: members[0] });
    }
    world.push(clubs);
  }

  const scout = await account({ handle: "scout", name: people.scout[0], bio: people.scout[1] });
  for (const [team, person, role] of [
    [world[0][2], accounts.get("avery"), "coach"],
    [world[1][4], accounts.get("avery"), "sub"],
    [world[0][0], scout, "player"],
    [world[0][1], accounts.get("kit"), "sub"],
  ]) {
    await db.query(
      `INSERT INTO team_invitations(team_id,invited_account_id,invited_by_account_id,role)
       VALUES ($1,$2,$3,$4)`,
      [team.id, person, team.lead, role],
    );
  }
  return world;
}

// Convert Eastern wall times once in Postgres. Application timestamp columns store UTC.
async function calendar(db, state) {
  const { rows } = await db.query(
    `WITH days AS (
       SELECT (now() AT TIME ZONE $1)::date + n AS date FROM generate_series(0,$2::int-1) AS n
     )
     SELECT date::text, to_char(date,'Mon DD') AS label,
            date - coalesce($3::date,(now() AT TIME ZONE $1)::date) AS ordinal,
            extract(isodow from date) AS weekday,
            array_agg((date + h * interval '30 minutes') AT TIME ZONE $1 ORDER BY h) AS times
     FROM days CROSS JOIN generate_series(0,51) AS h
     WHERE date > coalesce($4::date, '-infinity'::date)
     GROUP BY date ORDER BY date`,
    [zone, horizon, state?.start, state?.through],
  );
  return rows.map((d) => ({ ...d, at: (hour) => d.times[hour * 2].toISOString() }));
}

async function availability(db, clubs, days, game) {
  const teamIds = [],
    players = [],
    slots = [],
    answers = [];
  // Read the live roster so former members don't inflate later weeks' counts.
  const { rows } = await db.query(
    `SELECT tm.team_id, tm.account_id FROM team_memberships tm
     JOIN accounts a ON a.id=tm.account_id
     WHERE tm.team_id = ANY($1::int[]) AND a.email LIKE '%@axiom.test' ORDER BY tm.id`,
    [clubs.map((t) => t.id)],
  );
  for (const [c, team] of clubs.entries()) {
    const members = rows.filter((m) => m.team_id === team.id).map((m) => m.account_id);
    for (const day of days) {
      const pattern = (day.ordinal + game + c) % 7;
      members.forEach((member, p) => {
        function block(start, end, available = true) {
          for (let h = start; h < end; h += 0.5) {
            teamIds.push(team.id);
            players.push(member);
            slots.push(day.at(h));
            answers.push(available);
          }
        }
        // Aim for a full core block, some marginal starts, and a lighter recovery day.
        const start = 16 + ((p * 3 + pattern) % 7) / 2;
        const end = 21.5 + ((p + 2 * pattern) % 5) / 2;
        if (pattern !== 4 || p % 3 !== 0) block(start, end);
        else if (p % 2 === 0) block(17, 22, false);
        if (day.weekday >= 6 && p % 4 !== 1) block(10 + (p % 3) * 0.5, 13.5 + (p % 2));
        if (pattern === 6 && p < 4) block(0, 1.5);
      });
    }
  }
  await db.query(
    `INSERT INTO team_availability(team_id,account_id,slot_start,available)
     SELECT * FROM unnest($1::int[],$2::int[],$3::timestamp[],$4::boolean[]) ON CONFLICT DO NOTHING`,
    [teamIds, players, slots, answers],
  );
}

async function scrim(db, host, guest, start, status, requester) {
  await db.query(
    `INSERT INTO scrims(team1_id,team2_id,scheduled_at,status,requested_by_team_id)
     VALUES ($1,$2,$3,$4,$5)`,
    [host.id, guest.id, start, status, requester.id],
  );
}

async function message(db, from, to, body, age, type = "message", meta = {}) {
  const thread = await getOrCreateTeamConversation(db, {
    team1Id: from.id,
    team2Id: to.id,
    createdByAccountId: from.lead,
    scrimPostId: meta.scrimPostId,
    scrimApplicationId: meta.scrimApplicationId,
  });
  await db.query(
    `INSERT INTO conversation_messages(conversation_id,sender_team_id,sender_account_id,body,message_type,metadata,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,now()-$7 * interval '1 minute')`,
    [thread.id, from.id, from.lead, body, type, meta, age],
  );
}

async function opening(db, host, day, hour, notes, requests = []) {
  const startsAt = day.at(hour);
  const accepted = requests.some(([, status]) => status === "accepted");
  const {
    rows: [post],
  } = await db.query(
    `INSERT INTO scrim_posts(host_team_id,title_id,starts_at,ends_at,notes,status,created_by_account_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [
      host.id,
      host.title,
      startsAt,
      day.at(hour + 2),
      notes,
      accepted ? "closed" : "open",
      host.lead,
    ],
  );
  for (const [i, [team, status, body]] of requests.entries()) {
    const {
      rows: [application],
    } = await db.query(
      `INSERT INTO scrim_applications(scrim_post_id,requesting_team_id,requested_by_account_id,message,status)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [post.id, team.id, team.lead, body, status],
    );
    const meta = { scrimPostId: post.id, scrimApplicationId: application.id, startsAt };
    const age = 60 + (day.ordinal % 28) * 9 + i * 14;
    await message(db, team, host, day.label + " · " + body, age, "scrim_request", meta);
    if (status === "pending") continue;
    if (status === "accepted") await scrim(db, host, team, startsAt, "confirmed", team);
    await message(
      db,
      host,
      team,
      status === "accepted" ? "Accepted the scrim request." : "Declined the scrim request.",
      age - 15,
      "scrim_response",
      { ...meta, decision: status },
    );
  }
}

async function schedule(db, clubs, day, game, g) {
  const [home, ...rivals] = clubs;
  const n = day.ordinal;
  const cycle = Math.floor(n / 7) % 4;
  const [a, b, c, d, e, f] = [...rivals.slice(cycle), ...rivals.slice(0, cycle)];
  const index = n % 7;
  const topic = game.practice[(n + g) % game.practice.length];
  const region = ["East", "Central", "West"][(n + g) % 3];
  const opponent = clubs[1 + ((n + g) % 6)];
  const second = clubs[1 + ((n + g + 1) % 6)];
  const confirmed = (team, h) => scrim(db, home, team, day.at(h), "confirmed", team);
  const invite = (team, h, outgoing = false) =>
    scrim(db, home, team, day.at(h), "pending", outgoing ? home : team);

  switch (index) {
    case 0:
      await confirmed(c, 19);
      await invite(f, 21.5);
      break;
    case 1:
      await invite(a, 18.5);
      await confirmed(d, 21);
      break;
    case 2:
      await invite(e, 20, true);
      break;
    case 3:
      await scrim(db, home, b, day.at(17), "canceled", home);
      await confirmed(opponent, 20.5);
      break;
    case 4:
      // A free evening with an opening that has competing applicants.
      await opening(db, home, day, 19.5, topic + ". Two games, East preferred.", [
        [a, "pending", "Our starters can play both games. Can we use East?"],
        [b, "pending", "We can host and share the replay after practice."],
        [d, "rejected", "Could we push the start back an hour?"],
      ]);
      break;
    case 5:
      await opening(db, home, day, 19, topic + ". Review after game two.", [
        [f, "accepted", "Confirmed for both games. We’ll host."],
      ]);
      break;
    case 6:
      await confirmed(opponent, 17);
      await confirmed(second, 20);
      break;
  }

  // Keep multiple actionable states visible in both marketplace tabs.
  if (index === 1)
    await opening(db, home, day, 17, topic + ". Warm-up before the evening block.", [
      [c, "pending", "Ready for an early start. Is a short break between games okay?"],
    ]);
  if (index === 2)
    await opening(db, a, day, 17, topic + ". Coaches in observer slots.", [
      [home, "pending", "We can start early and have two observers joining."],
    ]);
  if (index === 3)
    await opening(db, c, day, 18, topic + ". Looking for a repeat partner.", [
      [home, "rejected", "Our usual block is 18:00–20:00. Happy to make this weekly."],
    ]);
  const host = [b, e, d, f, c, b, a][index];
  await opening(
    db,
    host,
    day,
    [17, 20, 19, 19.5, 21, 16.5, 19][index],
    topic +
      " · NA " +
      region +
      ". " +
      [
        "Server provided.",
        "Open to a second block.",
        "Two games, short break between.",
        "Please send your lineup.",
        "No streaming, please.",
        "Warm-up set.",
        "Looking for weekly practice.",
      ][index],
  );
  if (index === 0 || index === 4)
    await opening(db, e, day, 20.5, "Late block · " + game.practice[(n + 1) % 4] + ".");
}

async function chat(db, clubs, game) {
  const [home, one, two, three, four, five, six] = clubs;
  const threads = [
    [
      one,
      "Can we start half an hour later? Our last player is still commuting.",
      "That works. We’ll keep the same server.",
      "Perfect. I’ll send the lobby code ten minutes before.",
    ],
    [
      two,
      "We have an extra observer tonight. Is that okay?",
      "Yes, just keep both coaches muted during play.",
      "Thanks. Can you share the replay afterward?",
    ],
    [
      three,
      "What do you want to focus on in the first game?",
      game.practice[0] + ". Can we reset for ten minutes before game two?",
      "Works for us. We’ll set up the lobby.",
    ],
    [
      four,
      "Are you still looking for a weekly partner?",
      "Yes. Can your team play on Central?",
      "Central is good. Let’s try a two-hour block first.",
    ],
    [
      five,
      "Our starter is out. We have a sub if that’s okay.",
      "No problem. We’re testing a new lineup too.",
      "Great, thanks for being flexible.",
    ],
    [
      six,
      "Thanks for the games. That last one was close.",
      "Good practice for us too. Open to another set?",
      "Definitely. Send your availability for next week.",
    ],
  ];
  for (const [i, [other, first, reply, last]] of threads.entries()) {
    // Put the actual conversation after the automated application notices.
    const age = [31, 24, 38, 15, 3, 9][i];
    await message(db, other, home, first, age + 31);
    await message(db, home, other, reply, age + 12);
    await message(db, other, home, last, age);
  }
}

export async function seed(db) {
  await db.query("BEGIN");
  try {
    await db.query("SET LOCAL TIME ZONE 'UTC'");
    await db.query("SELECT pg_advisory_xact_lock(417011)");
    // Only the opt-in demo command creates this marker. Track IDs and dates so
    // re-running never clears data or undoes decisions made during a walkthrough.
    await db.query(`CREATE TABLE IF NOT EXISTS axiom_demo_seed (
      id int PRIMARY KEY, start_day date NOT NULL, through_day date NOT NULL, clubs jsonb NOT NULL
    )`);
    const {
      rows: [state],
    } = await db.query(
      "SELECT start_day::text AS start, through_day::text AS through, clubs FROM axiom_demo_seed WHERE id=1",
    );
    const days = await calendar(db, state);
    const world = state?.clubs ?? (await createWorld(db));
    // Add example competition data only to teams created by this demo. A
    // second run leaves manager edits and their saved partners untouched.
    for (const clubs of world) {
      let newProfile = false;
      const levels = [
        "Advanced",
        "Advanced",
        "Elite",
        "Intermediate",
        "Advanced",
        "Professional",
        "Elite",
      ];
      for (const [i, club] of clubs.entries()) {
        const inserted = await db.query(
          `INSERT INTO team_profiles(team_id,level,region,servers,languages,league,objectives,preferences,share_windows)
        SELECT t.id,$2,$3,$4,$5,$6,$7,$8,true FROM teams t WHERE t.id=$1 ON CONFLICT DO NOTHING`,
          [
            club.id,
            levels[i],
            i === 5 ? "Europe" : "North America",
            i === 5
              ? ["Frankfurt", "London"]
              : i % 3 === 2
                ? ["Oregon", "California"]
                : i % 2
                  ? ["Virginia", "Illinois"]
                  : ["Illinois", "Texas"],
            i % 3 === 0 ? ["English", "Spanish"] : ["English"],
            [
              "Challenger League",
              "North Cup",
              "Pro Division",
              "Academy",
              "Challenger League",
              "Masters",
              "Regional Series",
            ][i],
            [
              "Mid-round calls and resets",
              "Opening plays and tempo",
              "Late-game decision making",
              "New lineup practice",
              "Tournament preparation",
              "Pressure testing",
              "Communication drills",
            ][i],
            i % 2
              ? "Two blocks with a short break."
              : "Competitive settings. Confirm server before start.",
          ],
        );
        if (i === 0 && inserted.rowCount) newProfile = true;
      }
      if (newProfile && clubs[1])
        await db.query(
          "INSERT INTO practice_partners SELECT a.id,b.id FROM teams a JOIN teams b USING(title_id) WHERE a.id=$1 AND b.id=$2 AND b.visibility='public' ON CONFLICT DO NOTHING",
          [clubs[0].id, clubs[1].id],
        );
    }
    if (days.length) {
      for (const [g, clubs] of world.entries()) {
        await availability(db, clubs, days, g);
        for (const day of days) await schedule(db, clubs, day, games[g], g);
        if (!state) {
          // Make rematches and expired invitations available on a fresh demo.
          const past = days[0].at(19);
          const earlier = (daysAgo) =>
            new Date(Date.parse(past) - daysAgo * 86400000).toISOString();
          await scrim(db, clubs[0], clubs[1], earlier(2), "confirmed", clubs[1]);
          await scrim(db, clubs[0], clubs[2], earlier(3), "pending", clubs[0]);
          await chat(db, clubs, games[g]);
        }
      }
      await db.query(
        `INSERT INTO axiom_demo_seed VALUES (1,$1,$2,$3)
        ON CONFLICT (id) DO UPDATE SET through_day=excluded.through_day`,
        [days[0].date, days.at(-1).date, JSON.stringify(world)],
      );
    }
    await seedFeedback(db);
    await seedRecruitment(db);
    await seedInsights(db);
    await seedReliability(db);
    await db.query("COMMIT");
    console.log(
      "Added " +
        days.length +
        " practice days across " +
        world.length +
        " games. Demo schedule through " +
        (days.at(-1)?.date ?? state.through) +
        ".",
    );
    console.log("Demo sign-in: avery@axiom.test / " + password);
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

async function run() {
  const url = process.env.DB_URL;
  if (
    !url ||
    process.env.NODE_ENV === "production" ||
    !["127.0.0.1", "localhost", "[::1]", "db"].includes(new URL(url).hostname)
  ) {
    throw new Error("Use an explicit local development DB_URL or the Docker Compose db service.");
  }
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    await seed(db);
  } finally {
    await db.end();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    console.error("Demo seed failed:", error.message);
    process.exitCode = 1;
  });
}
