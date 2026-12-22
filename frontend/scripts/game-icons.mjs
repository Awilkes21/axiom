// Explicit opt-in only. See docs/game-icons.md for sources and release considerations.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

const assets = [
  {
    file: "counter-strike-2.jpg",
    url: "https://shared.akamai.steamstatic.com/community_assets/images/apps/730/8dbc71957312bbd3baea65848b545be9eae2a355.jpg",
    sha256: "9498210d8f9b4268d4396c6e0756a0f414895ae89c8ed5ea972e13b172e4dcd3",
  },
  {
    file: "deadlock.jpg",
    url: "https://shared.akamai.steamstatic.com/community_assets/images/apps/1422450/f6da1420a173324d49bcd470fa3eee781ad0fa5e.jpg",
    sha256: "d22d95b356f62d59dfb7f9210367377fe4381d099c44ca8398ed14b9a669c0a7",
  },
  {
    file: "dota-2.jpg",
    url: "https://shared.fastly.steamstatic.com/community_assets/images/apps/570/48eb825bb93787945065b460bdc109e395384ebf.jpg",
    sha256: "8be286488efe2c9791a7648147780291c622554e129bdde2164b34e6c9ea87f8",
  },
  {
    file: "league-of-legends.png",
    url: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/content_organization_live/fe7ae6c859e8c5a66324d6eea597f23bdc1f354a-104x104.png?accountingTag=LoL",
    sha256: "84a4e3ea06d6ac1734d6991ea591954d08731a61f22196a7292a295b2cbe335a",
  },
  {
    file: "overwatch-2.ico",
    url: "https://static.playoverwatch.com/images/favicon.988844a2b97828442775a674abf32ada4f722334.ico",
    sha256: "b8089e10c96d1e6540ecd35d7e7e078831b43b2b2ed90985f302962281d09133",
  },
  {
    file: "valorant.png",
    url: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/news/cbf4460132cdfeb2a97fad5f9dd25ba0bc058f76-128x128.png?accountingTag=VAL",
    sha256: "d947a1f3afddaa19a0405cd900ec63efeb813dea4993f30a2153fed4dbc5e364",
  },
];
const bySlug = new Map(assets.map((asset) => [asset.file.split(".")[0], asset]));
const requested = new Set(process.argv.slice(2));
const icons =
  requested.has("--all") && requested.size === 1
    ? assets
    : Array.from(requested, (slug) => bySlug.get(slug));

if (!icons.length || icons.includes(undefined)) {
  throw Error("Choose --all or one or more game slugs: " + [...bySlug.keys()].join(", "));
}

// Verify every file before installing any. Do not accept a CDN error page or changed artwork.
const downloads = await Promise.all(
  icons.map(async ({ file, url, sha256 }) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
    if (!response.ok) throw Error(file + " returned " + response.status);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
      throw Error(
        file + " changed. Review the source and usage rights before updating its checksum.",
      );
    }
    return { file, bytes };
  }),
);

const folder = new URL("../public/game-icons/", import.meta.url);
await mkdir(folder, { recursive: true });
for (const { file, bytes } of downloads) {
  await writeFile(new URL(file, folder), bytes);
  console.log("Installed " + file);
}
