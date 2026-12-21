import http from "http";
import { Server } from "socket.io";
import { logger } from "./logger.js";

const WS_PORT = Number(process.env.WS_PORT || 5000);
const WS_HEALTH_PORT = Number(process.env.WS_HEALTH_PORT || 5001);
const WS_EVENTS_TOKEN = process.env.WS_EVENTS_TOKEN;
const origin = process.env.FRONTEND_ORIGIN || "http://localhost:3001";
const membershipsUrl = process.env.MEMBERSHIPS_URL || "http://localhost:4000/teams";
if (
  process.env.NODE_ENV === "production" &&
  (!process.env.FRONTEND_ORIGIN ||
    !process.env.MEMBERSHIPS_URL ||
    !WS_EVENTS_TOKEN ||
    WS_EVENTS_TOKEN.trim().length < 24)
) {
  throw new Error("Configure the web origin, membership service and private event token.");
}
const BROADCAST_EVENT_TYPES = new Set([
  "notification",
  "scrim:invite",
  "scrim:invite:accepted",
  "scrim:invite:rejected",
  "scrim:created",
  "scrim:updated",
  "scrim:confirmed",
  "scrim:canceled",
  "message:created",
  "availability:updated",
  "lineup:updated",
]);

const io = new Server(WS_PORT, {
  cors: { origin, credentials: true },
  maxHttpBufferSize: 16384,
  allowRequest: (req, done) => done(null, !req.headers.origin || req.headers.origin === origin),
});

function getScopedTeamIds(event) {
  const scopedTeamIds = new Set();

  if (Number.isInteger(event.teamId)) {
    scopedTeamIds.add(event.teamId);
  }
  for (const teamId of event.teamIds ?? []) {
    if (Number.isInteger(teamId)) {
      scopedTeamIds.add(teamId);
    }
  }
  if (Number.isInteger(event.scrim?.team1Id)) {
    scopedTeamIds.add(event.scrim.team1Id);
  }
  if (Number.isInteger(event.scrim?.team2Id)) {
    scopedTeamIds.add(event.scrim.team2Id);
  }

  return scopedTeamIds;
}

async function allowedTeams(socket, requested) {
  if (!requested.size) return new Set();
  const token = socket.handshake.auth?.token;
  const headers = socket.handshake.headers;
  const cookie =
    headers.origin === origin &&
    headers.cookie
      ?.split(";")
      .map((value) => value.trim())
      .find((value) => /^(?:__Host-axiom|axiom_session)=/.test(value));
  if (!(typeof token === "string" && token) && !cookie) return new Set();
  try {
    const response = await fetch(membershipsUrl, {
      headers: token ? { Authorization: "Bearer " + token } : { Cookie: cookie },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return new Set();
    }
    const { teams } = await response.json();
    return new Set(teams.map((t) => t.id).filter((id) => requested.has(id)));
  } catch {
    logger.warn("Team subscription verification unavailable");
    return new Set();
  }
}

async function broadcastRealtimeEvent(event) {
  let deliveredCount = 0;
  const scopedTeamIds = getScopedTeamIds(event);
  // A live socket can outlast its session or roster membership.
  await Promise.all(
    [...io.sockets.sockets.values()].map(async (socket) => {
      const subscribed = socket.data.subscribedTeamIds;
      const matches = new Set([...scopedTeamIds].filter((id) => subscribed?.has(id)));
      if (!matches.size) return;
      const allowed = await allowedTeams(socket, matches);
      if (allowed.size && socket.connected && socket.data.subscribedTeamIds === subscribed) {
        socket.emit("realtime:event", event);
        deliveredCount++;
      }
    }),
  );
  logger.info("Broadcast realtime event", {
    eventType: event.type,
    deliveredCount,
    connectedClients: io.engine.clientsCount,
    scopedTeamIds: [...scopedTeamIds],
  });
}

function toTeamSubscriptionSet(teamIds) {
  if (!Array.isArray(teamIds)) {
    return new Set();
  }

  return new Set(teamIds.filter((teamId) => Number.isInteger(teamId)));
}

function isAuthorized(req) {
  if (!WS_EVENTS_TOKEN) return false;

  return req.headers.authorization === `Bearer ${WS_EVENTS_TOKEN}`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("Request body too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

io.on("connection", (socket) => {
  socket.data.subscribedTeamIds = new Set();
  logger.info("Socket.io client connected", { connectedClients: io.engine.clientsCount });

  let subscription = 0;
  socket.on("subscribe", async (payload) => {
    const revision = ++subscription;
    const requested = toTeamSubscriptionSet(payload?.teamIds);
    socket.data.subscribedTeamIds = new Set();
    const allowed = await allowedTeams(socket, requested);
    if (subscription !== revision || !socket.connected) return;
    socket.data.subscribedTeamIds = allowed;
    logger.info("Updated Socket.io client subscriptions", {
      subscribedTeamIds: [...socket.data.subscribedTeamIds],
    });
    socket.emit("subscription:updated", {
      type: "subscription:updated",
      teamIds: [...socket.data.subscribedTeamIds],
    });
  });

  socket.on("disconnect", () => {
    logger.info("Socket.io client disconnected", { connectedClients: io.engine.clientsCount });
  });

  socket.on("error", (error) => {
    logger.error("Socket.io client error", error);
  });
});

logger.info("Socket.io server started", { port: WS_PORT });

const healthServer = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
  } else if (req.url === "/events" && req.method === "POST") {
    if (!isAuthorized(req)) {
      logger.warn("Rejected unauthorized realtime publish");
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "Unauthorized." }));
      return;
    }

    readJsonBody(req)
      .then(async (event) => {
        if (!BROADCAST_EVENT_TYPES.has(event.type) || !getScopedTeamIds(event).size) {
          logger.warn("Rejected unsupported realtime publish event", { eventType: event.type });
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: "Unsupported event type." }));
          return;
        }

        await broadcastRealtimeEvent(event);
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ accepted: true }));
      })
      .catch((error) => {
        logger.warn("Rejected invalid realtime publish body", { errorType: error.name });
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Invalid JSON body." }));
      });
  } else {
    res.writeHead(404);
    res.end();
  }
});

healthServer.listen(WS_HEALTH_PORT, () => {
  logger.info("Socket.io health server started", { port: WS_HEALTH_PORT });
});
