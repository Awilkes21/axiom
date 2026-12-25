import recruitmentRoutes from "./routes/recruitment.routes.js";
import pictureRoutes from "./routes/picture.routes.js";
import { postgresPictures } from "./services/picture-store.js";
import { randomBytes } from "node:crypto";
import { configuredProviders } from "./services/identity-providers.js";
import { googleProvider } from "./services/google.service.js";
import { sessions } from "./services/sessions.js";
import { browserSecurity } from "./middleware/security.js";
import { portfolioReadOnly } from "./middleware/portfolio-demo.js";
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
const configured = process.env.JWT_SECRET;
if (process.env.NODE_ENV === "production") {
  if (!configured || configured.trim().length < 32)
    throw new Error("Set a strong JWT_SECRET of at least 32 characters.");
  if (
    !process.env.FRONTEND_ORIGIN ||
    new URL(FRONTEND_ORIGIN).origin !== FRONTEND_ORIGIN ||
    (!/^https:\/\//.test(FRONTEND_ORIGIN) &&
      !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(FRONTEND_ORIGIN))
  )
    throw new Error("Set FRONTEND_ORIGIN to the public HTTPS origin.");
}

const app = express();
app.locals.portfolioDemo = process.env.AXIOM_PORTFOLIO_DEMO === "true";

app.locals.pool = pool;
app.locals.pictures = postgresPictures;
app.locals.frontendOrigin = FRONTEND_ORIGIN;
app.locals.providers = app.locals.portfolioDemo ? new Map() : configuredProviders(FRONTEND_ORIGIN);
app.locals.google = app.locals.portfolioDemo ? null : googleProvider(process.env.GOOGLE_CLIENT_ID?.trim());
app.locals.sessions = sessions;
app.locals.jwtSecret =
  configured?.trim().length >= 32 ? configured : randomBytes(32).toString("hex");
app.disable("x-powered-by");
if (process.env.TRUST_PROXY_HOPS === "2") app.set("trust proxy", 2);
app.use(requestLogger);
app.use(browserSecurity(FRONTEND_ORIGIN));

app.use(
  cors({
    origin: FRONTEND_ORIGIN,
    credentials: true,
  }),
);
if (app.locals.portfolioDemo) app.use(portfolioReadOnly);
app.use(express.json());

app.use(systemRoutes);
app.use(authRoutes);
app.use(profileRoutes);
app.use(pictureRoutes);
app.use(recruitmentRoutes);
app.use(teamsRoutes);
app.use(discordRoutes);
app.use(scrimsRoutes);
app.use(discoveryRoutes);
app.use(scrimMarketplaceRoutes);
app.use(messagesRoutes);
app.use(gamesRoutes);

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status === 413) return res.status(413).json({ message: "Request too large." });
  if (error.status >= 400 && error.status < 500)
    return res.status(error.status).json({ message: "Invalid request." });
  return res.status(500).json({ message: "Internal server error." });
});

export default app;
