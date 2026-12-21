import express from "express";
import discordRoutes from "./routes/discord.routes.js";
import cors from "cors";
import pool from "./db.js";
import systemRoutes from "./routes/system.routes.js";
import authRoutes from "./routes/auth.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import teamsRoutes from "./routes/teams.routes.js";
import discoveryRoutes from "./routes/discovery.routes.js";
import scrimsRoutes from "./routes/scrims.routes.js";
import gamesRoutes from "./routes/games.routes.js";
import scrimMarketplaceRoutes from "./routes/scrim-marketplace.routes.js";
import messagesRoutes from "./routes/messages.routes.js";
import { requestLogger } from "./middleware/requestLogger.js";

const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || "http://localhost:3001";
const DEFAULT_JWT_SECRET = process.env.JWT_SECRET || "dev-secret";

const app = express();

app.locals.pool = pool;
app.locals.jwtSecret = DEFAULT_JWT_SECRET;

app.use(
  cors({
    origin: FRONTEND_ORIGIN,
    credentials: true,
  }),
);
app.use(express.json());
app.use(requestLogger);

app.use(systemRoutes);
app.use(authRoutes);
app.use(profileRoutes);
app.use(teamsRoutes);
app.use(discordRoutes);
app.use(scrimsRoutes);
app.use(discoveryRoutes);
app.use(scrimMarketplaceRoutes);
app.use(messagesRoutes);
app.use(gamesRoutes);

export default app;
