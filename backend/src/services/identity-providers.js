import { discordPicture } from "./picture-image.js";
import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";

const steamEndpoint = "https://steamcommunity.com/openid/login";
const namespace = "http://specs.openid.net/auth/2.0";
const select = namespace + "/identifier_select";
const scopes = {
  discord: {
    issuer: "https://discord.com",
    authorize: "/oauth2/authorize",
    token: "/api/oauth2/token",
    scope: "identify",
  },
  riot: { issuer: "https://auth.riotgames.com", jwks: "/jwks.json" },
  battlenet: { issuer: "https://oauth.battle.net", jwks: "/jwks/certs" },
};

export const newVerifier = () => randomBytes(32).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest("base64url");
const pkce = (key) => digest(key);
const nonce = (key) => digest("openid:" + key);
function identity(subject, label) {
  if (typeof subject !== "string" || !subject.trim() || subject.length > 255)
    throw Error("Missing identity");
  return {
    subject,
    label: typeof label === "string" ? label.trim().slice(0, 100) || null : null,
  };
}

async function request(url, options) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Provider unavailable");
  return response;
}

function oauth(provider, clientId, secret, callback) {
  const {
    issuer,
    jwks,
    authorize = "/authorize",
    token = "/token",
    scope = "openid",
  } = scopes[provider];
  const keys = jwks && createRemoteJWKSet(new URL(jwks, issuer));
  const usePKCE = provider !== "battlenet";
  return {
    start({ state, verifier }) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: callback,
        response_type: "code",
        scope,
        state,
      });
      if (usePKCE) {
        params.set("code_challenge_method", "S256");
        params.set("code_challenge", pkce(verifier));
      }
      if (keys) params.set("nonce", nonce(verifier));
      return issuer + authorize + "?" + params;
    },
    async finish({ verifier }, params) {
      const code = params.get("code");
      if (
        !code ||
        params.getAll("code").length !== 1 ||
        (params.has("iss") && params.get("iss") !== issuer)
      )
        throw Error("Missing authorization");
      const body = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: callback,
      });
      if (usePKCE) body.set("code_verifier", verifier);
      const auth = Buffer.from(clientId + ":" + secret).toString("base64");
      const exchange = await request(issuer + token, {
        method: "POST",
        body,
        headers: { Authorization: "Basic " + auth },
      });
      const tokens = await exchange.json();
      if (provider === "discord") {
        if (!tokens.access_token) throw Error("Missing Discord authorization");
        const response = await request("https://discord.com/api/v10/users/@me", {
          headers: { Authorization: "Bearer " + tokens.access_token },
        });
        const user = await response.json();
        if (!/^\d{15,22}$/.test(user.id) || user.bot) throw Error("Expected a Discord user");
        const account = identity(user.id, user.username);
        if (discordPicture(user.id, user.avatar)) account.picture = user.avatar;
        return account;
      }
      const { payload } = await jwtVerify(tokens.id_token, keys, {
        issuer,
        audience: clientId,
        algorithms: ["RS256"],
        requiredClaims: ["exp", "iat", "sub", "nonce"],
      });
      if (
        payload.nonce !== nonce(verifier) ||
        (payload.azp !== undefined && payload.azp !== clientId) ||
        (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== clientId)
      )
        throw Error("Invalid authorization");
      return identity(payload.sub, provider === "battlenet" ? payload.battletag : null);
    },
  };
}

// Steam is a fixed OpenID 2.0 provider. Never fetch discovery metadata or
// verification URLs from the browser's assertion.
function steam(callback) {
  const returnTo = (state) => callback + "?state=" + state;
  return {
    start({ state }) {
      return (
        steamEndpoint +
        "?" +
        new URLSearchParams({
          "openid.ns": namespace,
          "openid.mode": "checkid_setup",
          "openid.realm": new URL(callback).origin + "/",
          "openid.return_to": returnTo(state),
          "openid.identity": select,
          "openid.claimed_id": select,
        })
      );
    },
    async finish({ state }, params) {
      const body = new URLSearchParams();
      for (const [name, value] of params) {
        if (!name.startsWith("openid.")) continue;
        if (body.has(name)) throw Error("Duplicate assertion parameter");
        body.set(name, value);
      }
      const field = (name) => body.get("openid." + name);
      const signed = new Set(field("signed")?.split(","));
      const required = [
        "op_endpoint",
        "claimed_id",
        "identity",
        "return_to",
        "response_nonce",
        "assoc_handle",
      ];
      const match = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/.exec(
        field("claimed_id"),
      );
      const issued = Date.parse(field("response_nonce")?.slice(0, 20));
      if (
        field("ns") !== namespace ||
        field("mode") !== "id_res" ||
        field("op_endpoint") !== steamEndpoint ||
        field("return_to") !== returnTo(state) ||
        !match ||
        field("identity") !== match[0] ||
        !field("sig") ||
        required.some((key) => !field(key) || !signed.has(key)) ||
        !Number.isFinite(issued) ||
        Math.abs(Date.now() - issued) > 600000
      )
        throw Error("Invalid Steam assertion");
      body.set("openid.mode", "check_authentication");
      const response = await request(steamEndpoint, { method: "POST", body });
      if (!(await response.text()).split(/\r?\n/).includes("is_valid:true"))
        throw Error("Steam did not confirm identity");
      return identity(match[1], "ID ending in " + match[1].slice(-4));
    },
  };
}

export function configuredProviders(frontend, env = process.env) {
  const base =
    env.AUTH_CALLBACK_BASE_URL?.replace(/\/$/, "") ||
    (frontend === "http://localhost:3001" ? "http://localhost:4000" : frontend + "/api");
  const url = new URL(base);
  if (
    url.hostname !== new URL(frontend).hostname ||
    url.protocol !== new URL(frontend).protocol ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw Error("Use the same host and scheme for authentication and the frontend.");
  const callback = (name) => base + "/auth/providers/" + name + "/callback";
  const providers = new Map();
  for (const name of ["discord", "steam", "riot", "battlenet"]) {
    if (name === "steam") {
      if (env.STEAM_LOGIN_ENABLED === "true") providers.set(name, steam(callback(name)));
      continue;
    }
    const clientId = env[name.toUpperCase() + "_CLIENT_ID"]?.trim();
    const secret = env[name.toUpperCase() + "_CLIENT_SECRET"]?.trim();
    if (clientId && secret) providers.set(name, oauth(name, clientId, secret, callback(name)));
  }
  return providers;
}
