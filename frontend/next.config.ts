import type { NextConfig } from "next";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Only advertise installed files. Clean builds don't request missing icons.
const icons = join(process.cwd(), "public", "game-icons");
const files = existsSync(icons)
  ? readdirSync(icons).filter((file) => /^[a-z0-9-]+\.(jpg|png|ico)$/.test(file))
  : [];

const nextConfig: NextConfig = {
  env: { AXIOM_GAME_ICON_FILES: files.join(",") },
  devIndicators: false,
  output: process.env.AXIOM_STANDALONE ? "standalone" : undefined,
};

export default nextConfig;
