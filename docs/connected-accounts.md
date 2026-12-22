# Connected accounts

Each player has one Axiom account. Teams, invitations, scrims and permissions stay with that account. A connected provider adds a way to sign in. The connection proves control of that provider account only. It conveys no game rank, team role or moderation privileges.

## Player flow

- **Existing player** — Sign in as usual. In **Profile → Connected accounts**, choose **Connect**, confirm your current password or Google-only account, and approve the provider. Sign in again after connecting. Disconnect in the same panel. Changing connections revokes existing sessions on all devices.
- **First sign-in with a game account or Discord** — Complete the provider prompt, then create an Axiom account with email and password. Already have an account? Choose **Sign in** to confirm it and connect. Google-only players can sign in with Google and connect from Profile. The browser has ten minutes to finish setup.
- **Returning player** — Choose the same provider to go directly to your existing workspace. Axiom never merges accounts by handle or matching email.
- **Discord** — This login is independent of team notification webhooks and the Discord contact field on a profile.

## Configure a provider

Use `backend/.env` for local development and the release host’s private `.env` for a deployment. Run migrations through 036 before starting the new API. Restart or recreate the API after configuration changes. Keep secrets out of frontend variables, logs, commits and chat. Use separate credentials for each environment.

| Provider | Server settings | Registration |
| --- | --- | --- |
| Google | `GOOGLE_CLIENT_ID` | Follow the [existing Google setup](../README.md#google-sign-in). |
| Steam | `STEAM_LOGIN_ENABLED=true` | [Steam OpenID](https://partner.steamgames.com/doc/features/auth) uses the callback origin as its realm. No Web API key is needed. |
| Discord | `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` | Add a redirect in [Developer Portal](https://discord.com/developers/applications) under OAuth2. Axiom requests [identify](https://docs.discord.com/developers/topics/oauth2) only. |
| Riot Games | `RIOT_CLIENT_ID` and `RIOT_CLIENT_SECRET` | Use an approved Riot Sign On client with HTTP Basic client authentication. A Riot game API key cannot authorize sign-in. See the draft below. |
| Battle.net | `BATTLENET_CLIENT_ID` and `BATTLENET_CLIENT_SECRET` | Register a confidential web client in [Battle.net Developer Portal](https://develop.battle.net/access/clients). The [global issuer](https://oauth.battle.net/.well-known/openid-configuration) supplies the OpenID identity. |

Axiom lists a new OAuth provider only when both settings are present. Existing connections remain visible in Profile for removal. Check players have another sign-in method before disabling a provider, particularly Google. Configuration alone does not verify client credentials.

### Redirect URLs

Register the exact URL used by your environment. The direct local API assumes the web app is at `http://localhost:3001`. For production replace `app.example.com` with your public hostname. Use an approved HTTPS staging origin when a provider restricts localhost.

| Provider | Local | Release behind the Axiom proxy |
| --- | --- | --- |
| Discord | `http://localhost:4000/auth/providers/discord/callback` | `https://app.example.com/api/auth/providers/discord/callback` |
| Riot Games | `http://localhost:4000/auth/providers/riot/callback` | `https://app.example.com/api/auth/providers/riot/callback` |
| Battle.net | `http://localhost:4000/auth/providers/battlenet/callback` | `https://app.example.com/api/auth/providers/battlenet/callback` |

The callback base defaults to `http://localhost:4000` for the direct local app, otherwise `FRONTEND_ORIGIN` plus `/api`. For custom routing set `AUTH_CALLBACK_BASE_URL` to the public API base, including its path prefix. Keep the same hostname and scheme as the frontend so the browser can return its cookie. Exclude query strings from proxy and analytics logs.

## Riot application draft

[Riot’s approval process](https://developer.riotgames.com/docs/faqs) requires an approved production application ID before requesting Riot Sign On. One RSO client can serve multiple titles. Review the [developer portal](https://developer.riotgames.com/docs/portal) and [VALORANT policy](https://developer.riotgames.com/docs/valorant) before submitting.

**Product description**

> Axiom helps competitive teams schedule practice. Players and coaches publish availability, arrange scrims, and manage rosters and invitations. We want to offer optional Riot Sign On so players can return to the same Axiom account across devices and games. Players can also use Axiom without connecting Riot.

**Consent and data use**

> Players choose Continue with Riot Games or connect Riot from Profile. We request only the openid scope. Our server verifies the signed identity and stores the Riot subject identifier privately with the account and connection date. We discard provider tokens after verification. Players can disconnect from Profile. We do not request match history, rank or live game data, publish Riot identifiers, or infer account ownership from a display name.

**Before submitting**

1. Supply the owner contact, public product and support URLs, privacy policy and terms. Complete domain verification and include required legal notices for the titles in scope.
2. Provide reviewer access or a walkthrough showing the scrim workflow, opt-in prompt, connection settings and removal. Describe the planned Riot step as pending access.
3. After production approval, use Riot’s RSO invitation and register the HTTPS callback above. Confirm authorization code flow, `openid`, S256 PKCE and `client_secret_basic` against the [issuer metadata](https://auth.riotgames.com/.well-known/openid-configuration) and the assigned client.

## Release verification

Use a dedicated test account for each configured provider on staging. Check cancellation, first-time setup, repeat login, a conflict with an existing connection and removal. Verify the same teams return, old sessions stop working and the original sign-in method still works. For Discord also confirm notification settings are unchanged. The CI suite uses simulated provider responses and a real PostgreSQL database. Live consent and registered callback URLs require a separate staging check.
