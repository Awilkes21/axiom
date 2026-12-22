import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import {
  browserCookie,
  enrollmentCookie,
  enrollmentId,
  enrollmentRef,
  linkedAccount,
  rememberPicture,
  confirmOwner,
  uuid,
} from "../services/identity.service.js";
import {
  cookieOptions,
  readCookie,
  readSession,
  issueSession,
  setSession,
  clearSession,
} from "../services/sessions.js";
import { newVerifier } from "../services/identity-providers.js";

const temporary = { ...cookieOptions, maxAge: 600000 };
const denied = { message: "Confirm your current sign-in method." };
const unavailable = { message: "That sign-in method is unavailable." };
const failed = { message: "Could not connect right now. Try again." };

export async function providers(req, res) {
  try {
    const { pool, providers, google } = req.app.locals;
    const id = enrollmentId(req);
    const pending =
      id &&
      (
        await pool.query(
          "SELECT provider,label FROM identity_enrollments WHERE id=$1 AND expires_at>now()",
          [id],
        )
      ).rows[0];
    return res.json({
      available: [...(google ? ["google"] : []), ...providers.keys()],
      pending:
        pending && providers.has(pending.provider)
          ? { ...pending, reference: enrollmentRef(id) }
          : null,
    });
  } catch {
    return res.status(503).json(failed);
  }
}

function destination(value) {
  return typeof value === "string" &&
    value.length <= 1500 &&
    /^\/(?![\\/])/.test(value) &&
    !/[\r\n\t]/.test(value)
    ? value
    : "/dashboard";
}

export async function start(req, res) {
  const name = req.params.provider;
  const { pool, providers } = req.app.locals;
  const adapter = providers.get(name);
  if (!adapter || req.get("X-Axiom-Client") !== "web") return res.status(404).json(unavailable);
  try {
    if (req.auth && !(await confirmOwner(req))) return res.status(403).json(denied);
    const state = randomUUID(),
      browser = randomUUID(),
      verifier = newVerifier();
    await pool.query("DELETE FROM identity_attempts WHERE expires_at<=now()");
    await pool.query("DELETE FROM identity_enrollments WHERE expires_at<=now()");
    await pool.query(
      `INSERT INTO identity_attempts(state,browser_id,provider,verifier,link_session,destination)
       VALUES($1,$2,$3,$4,$5,$6)`,
      [
        state,
        browser,
        name,
        verifier,
        req.auth?.sessionId ?? null,
        destination(req.body?.redirect),
      ],
    );
    res.cookie(browserCookie, browser, temporary);
    res.clearCookie(enrollmentCookie, cookieOptions);
    return res.json({ url: adapter.start({ state, verifier }) });
  } catch {
    return res.status(503).json(failed);
  }
}

export async function callback(req, res) {
  const name = req.params.provider;
  const { pool, providers, frontendOrigin, jwtSecret } = req.app.locals;
  const adapter = providers.get(name);
  const browser = readCookie(req, browserCookie);
  const params = new URL(req.originalUrl, frontendOrigin).searchParams;
  const state = params.get("state");
  res.set("Referrer-Policy", "no-referrer");
  let flow;
  function go(result, route = "/login") {
    const query = new URLSearchParams({ identity: result });
    if (flow?.destination && flow.destination !== "/dashboard")
      query.set("redirect", flow.destination);
    return res.redirect(303, frontendOrigin + route + "?" + query);
  }
  try {
    if (!adapter || !uuid(state) || !uuid(browser) || params.getAll("state").length !== 1)
      return go("expired");
    const used = await pool.query(
      `DELETE FROM identity_attempts WHERE state=$1 AND browser_id=$2 AND provider=$3 AND expires_at>now()
       RETURNING state,verifier,link_session,destination`,
      [state, browser, name],
    );
    flow = used.rows[0];
    if (!flow) return go("expired");
    res.clearCookie(browserCookie, cookieOptions);
    const fallback = flow.link_session ? "/profile" : "/login";
    if (params.has("error") || params.get("openid.mode") === "cancel")
      return go("canceled", fallback);
    if (flow.link_session) {
      const signed = jwt.verify(readSession(req), jwtSecret, { algorithms: ["HS256"] });
      if (signed.jti !== flow.link_session) return go("expired");
    }
    const { subject, label, picture } = await adapter.finish(flow, params);
    if (flow.link_session) {
      // Lock the originating session through the insert. A logout, password
      // change or different account in another tab invalidates this action.
      const result = await pool.query(
        `INSERT INTO account_identities(account_id,provider,subject,label,picture_source)
         SELECT account_id,$2,$3,$4,$5 FROM auth_sessions WHERE id=$1 AND expires_at>now() FOR UPDATE
         RETURNING account_id`,
        [flow.link_session, name, subject, label, picture],
      );
      if (!result.rowCount) return go("expired");
      clearSession(res);
      return go("linked");
    }
    const account = await linkedAccount(pool, name, subject);
    if (!account) {
      const id = randomUUID();
      await pool.query(
        "INSERT INTO identity_enrollments(id,provider,subject,label,picture_source) VALUES($1,$2,$3,$4,$5)",
        [id, name, subject, label, picture],
      );
      res.cookie(enrollmentCookie, id, temporary);
      return go("enroll", "/signup");
    }
    if (name === "discord") await rememberPicture(pool, account.id, name, subject, picture);
    const token = await issueSession(req.app.locals, account.id, null, {
      provider: name,
      subject,
    });
    if (!token) return go("expired");
    setSession(res, token);
    return go("success");
  } catch (error) {
    return go(
      error?.code === "23505" ? "conflict" : "failed",
      flow?.link_session ? "/profile" : "/login",
    );
  }
}

export async function disconnect(req, res) {
  try {
    const provider = req.params.provider;
    if (provider === "google")
      return res.status(400).json({ message: "Use the Google connection settings." });
    if (!(await confirmOwner(req))) return res.status(403).json(denied);
    const result = await req.app.locals.pool.query(
      `DELETE FROM account_identities i WHERE account_id=$1 AND provider=$2
       AND EXISTS(SELECT FROM auth_sessions s WHERE s.id=$3 AND s.account_id=$1 AND s.expires_at>now())`,
      [req.auth.accountId, provider, req.auth.sessionId],
    );
    if (!result.rowCount)
      return res.status(409).json({ message: "Refresh your connected accounts and try again." });
    clearSession(res);
    return res.json({ linked: false });
  } catch {
    return res.status(503).json(failed);
  }
}
