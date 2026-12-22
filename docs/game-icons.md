# Game icons

Axiom pairs small game icons with plain text when a player selects a team or game. The homepage keeps its original Axiom artwork. If an icon is missing, the app uses a game abbreviation. No request goes to a publisher from a player’s browser.

## Local preview

Run this command from the repository root, then restart the development server or rebuild the frontend.

```sh
npm --prefix frontend run game-icons -- --all
```

For a subset, pass game slugs instead of `--all`. For example, use `npm --prefix frontend run game-icons -- dota-2 deadlock`. Installation is additive. The [installer](../frontend/scripts/game-icons.mjs) checks each download against its recorded SHA-256 checksum before writing files. A changed file needs review.

The Next.js build discovers files named `<game-slug>.png`, `.jpg` or `.ico` in `frontend/public/game-icons/`. Use one file per slug. To disable an icon, remove its local file and restart or rebuild. New games can use the same mechanism without schema changes. The selector works without any installed files.

## Source record

Checked December 22, 2026. The files are the small icons used by these publisher sites and store listings. They retain their original colors and proportions.

| Game slug | Source | Asset |
| --- | --- | --- |
| `counter-strike-2` | [Counter-Strike 2 on Steam](https://store.steampowered.com/app/730/CounterStrike_2/) | Steam app icon |
| `deadlock` | [Deadlock on Steam](https://store.steampowered.com/app/1422450/Deadlock/) | Steam app icon |
| `dota-2` | [Dota 2 on Steam](https://store.steampowered.com/app/570/Dota_2/) | Steam app icon |
| `league-of-legends` | [League of Legends](https://www.leagueoflegends.com/en-us/) | Site icon |
| `overwatch-2` | [Overwatch](https://overwatch.blizzard.com/en-us/) | Site icon |
| `valorant` | [VALORANT](https://playvalorant.com/en-us/) | Site icon |

## Publishing

Publisher permission for Axiom has not been verified. These links document provenance only. Git and Docker exclude the optional image directory. A native Next.js build serves every file in its public directory, so keep local previews private and build releases from a clean checkout.

Before including a particular asset in the release, document the basis for its use and any required notices. Include only cleared files in the build context and update the Docker exclusion for those specific paths. Check the rendered notices and asset URLs on staging.

- [Riot developer policies](https://developer.riotgames.com/policies/general) limit press-kit logo use and specify a visible disclaimer. Review the [Riot IP policy](https://www.riotgames.com/en/legal) as well.
- [Blizzard’s logo and trademark guidelines](https://www.blizzard.com/en-us/legal/574308ba-d8db-44e9-bc64-76173f84a57e/blizzard-entertainment-logo-and-trademark-guidelines) tie permitted uses to specific activities and address commercial use and attribution.
- [Valve’s legal information](https://store.steampowered.com/legal/trademark_policy) identifies trademarks. Check usage rights for the specific game and placement before publication.
