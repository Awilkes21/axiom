"use client";

import Image from "next/image";
import { useState, type CSSProperties } from "react";
import type { Game } from "@/types/domain";
import "./game-icon.css";

const installed = new Map(
  (process.env.AXIOM_GAME_ICON_FILES || "")
    .split(",")
    .filter(Boolean)
    .map((file) => [file.split(".")[0], "/game-icons/" + file]),
);

function source(game: Game | undefined) {
  return game && installed.get(game.slug);
}

// Native option menus can show the source image on browsers with customizable selects.
export function gameOptionStyle(game: Game | undefined) {
  const src = source(game);
  return src ? ({ "--game-image": "url(" + src + ")" } as CSSProperties) : undefined;
}

// The adjacent text stays the accessible label even when an asset fails.
export function GameIcon({ game }: { game?: Game }) {
  const src = source(game);
  const [failed, setFailed] = useState("");
  if (!game) return null;
  if (!src || src === failed) {
    const initials =
      game.shortName ||
      game.name
        .split(/\s+/u)
        .map((word) => Array.from(word)[0])
        .join("");
    return (
      <span aria-hidden="true" className="game-icon game-initials">
        {Array.from(initials).slice(0, 3).join("")}
      </span>
    );
  }
  return (
    <Image
      unoptimized
      className="game-icon"
      width={28}
      height={28}
      src={src}
      alt=""
      onError={() => setFailed(src)}
    />
  );
}
