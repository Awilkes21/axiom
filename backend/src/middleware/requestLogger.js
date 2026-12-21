import { randomUUID } from "node:crypto";
import { logger } from "../services/logger.service.js";

export function requestLogger(req, res, next) {
  const requestId = randomUUID();
  res.set("X-Request-Id", requestId);
  const startedAt = process.hrtime.bigint();

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";

    const metadata = {
      requestId,
      release: process.env.RELEASE ?? "local",
      method: req.method,
      path: req.route?.path ?? "unmatched",
      statusCode: res.statusCode,
      durationMs: Number(durationMs.toFixed(2)),
      accountId: req.auth?.accountId,
    };
    if (level === "error") logger.error("HTTP request failed", null, metadata);
    else logger[level]("HTTP request completed", metadata);
  });

  next();
}
