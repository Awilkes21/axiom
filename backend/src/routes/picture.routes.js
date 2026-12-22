import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../middleware/requireAuth.js";
import { hasTeamManagementAccess } from "../services/permissions.service.js";
import { normalizePicture, previewPicture } from "../services/picture-image.js";
import { uuid } from "../services/identity.service.js";

const router = Router();
const writes = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => String(req.auth.accountId),
  message: { message: "Too many picture changes. Try again in 15 minutes." },
});
const id = (n) => Number.isInteger(n) && n > 0 && n <= 2147483647;
const denied = { message: "Only team admins and managers can change this logo." };
const wrap = (handler) => (req, res, next) => handler(req, res, next).catch(next);

router.post(
  "/pictures/lookup",
  requireAuth,
  wrap(async (req, res) => {
    const { players, teams } = req.body ?? {};
    if (
      !Array.isArray(players) ||
      !Array.isArray(teams) ||
      players.length + teams.length > 100 ||
      !players.every(id) ||
      !teams.every(id)
    )
      return res.status(400).json({ message: "Invalid picture selection." });
    const { pool, pictures } = req.app.locals;
    const versions = await pictures.lookup(pool, req.auth.accountId, players, teams);
    res.json({ versions });
  }),
);

router.get(
  "/pictures/:version/:size",
  requireAuth,
  wrap(async (req, res) => {
    const { version, size } = req.params;
    const { pool, pictures } = req.app.locals;
    const etag = '"' + version + "-" + size + '"';
    const cached = req.get("If-None-Match") === etag;
    const bytes =
      uuid(version) && ["thumbnail", "portrait"].includes(size)
        ? await pictures.read(pool, req.auth.accountId, version, size, cached)
        : undefined;
    if (bytes === undefined) return res.status(404).json({ message: "Picture unavailable." });
    res.set({ "Cache-Control": "private, no-cache", ETag: etag });
    if (cached) return res.status(304).end();
    res.type("image/webp").send(bytes);
  }),
);

// Limit concurrent decoders as well as request frequency and encoded input size.
let processing = 0;
function capacity(req, res, next) {
  if (processing >= 4)
    return res.status(503).json({ message: "Image processing is busy. Try again shortly." });
  processing++;
  res.once("close", () => {
    processing--;
  });
  next();
}

router.post(
  "/profile/picture/import/:provider",
  requireAuth,
  writes,
  capacity,
  wrap(async (req, res) => {
    const { provider } = req.params;
    if (!["discord", "google"].includes(provider)) return res.sendStatus(404);
    const { rows } = await req.app.locals.pool.query(
      "SELECT provider,subject,picture_source FROM account_identities WHERE account_id=$1 AND provider=$2 AND picture_source IS NOT NULL",
      [req.auth.accountId, provider],
    );
    if (!rows[0])
      return res
        .status(404)
        .json({ message: "Sign in with this provider again to refresh your photo." });
    try {
      const preview = await previewPicture(rows[0]);
      res.type("image/webp").send(preview);
    } catch {
      res.status(502).json({
        message:
          "That photo couldn’t be loaded. Sign in with the provider again or upload a file.",
      });
    }
  }),
);

const paths = ["/profile/picture", "/teams/:teamId/picture"];
const authorize = wrap(async (req, res, next) => {
  if (req.params.teamId !== undefined) {
    const team = Number(req.params.teamId);
    if (!id(team)) return res.status(400).json({ message: "Invalid team." });
    if (!(await hasTeamManagementAccess(req.app.locals.pool, req.auth.accountId, team)))
      return res.status(403).json(denied);
    res.locals.team = team;
  }
  next();
});

router.put(
  paths,
  requireAuth,
  writes,
  authorize,
  capacity,
  express.raw({ type: ["image/webp", "image/jpeg", "image/png"], limit: "1mb", inflate: false }),
  wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body))
      return res.status(415).json({ message: "Use a JPEG, PNG or WebP image." });
    let sizes;
    try {
      sizes = await normalizePicture(req.body, req.get("Content-Type").split(";")[0]);
    } catch {
      return res.status(422).json({
        message: "Choose a valid, still JPEG, PNG or WebP image at least 32 pixels across.",
      });
    }
    const { pool, pictures } = req.app.locals;
    const version = await pictures.replace(
      pool,
      req.auth.accountId,
      res.locals.team ?? null,
      sizes,
    );
    if (!version) return res.status(403).json(denied);
    res.json({ version });
  }),
);

router.delete(
  paths,
  requireAuth,
  writes,
  authorize,
  wrap(async (req, res) => {
    const { pool, pictures } = req.app.locals;
    if (!(await pictures.remove(pool, req.auth.accountId, res.locals.team ?? null)))
      return res.status(403).json(denied);
    res.json({ version: null });
  }),
);

export default router;
