import type { Game } from "@/types/domain";

// Original tile patterns share a grid, with a distinct crop for each title.
const prints: Record<string, [string, string]> = {
  "counter-strike-2": ["#e8b674", "M0 0H32V32H0Z M40 0H72V32H40Z M0 40H32V72H0Z"],
  deadlock: ["#9bbaa6", "M0 0H72A72 72 0 0 1 0 72Z"],
  "dota-2": ["#dd8673", "M0 0H32L72 40V72H40L0 32Z"],
  "league-of-legends": ["#9db9d1", "M36 0L72 36 36 72 0 36Z"],
  "overwatch-2": ["#ded5bb", "M0 0H72V18H0Z M0 27H52V45H0Z M0 54H32V72H0Z"],
  valorant: ["#e58189", "M0 0H72L0 72Z M72 19V72H19Z"],
};
export function GameArt({ game }: { game: Game }) {
  const [color, path] = prints[game.slug] ?? ["#e0f478", "M0 0H32V72H0Z"];
  return (
    <div className="print-tile" style={{ background: color }} aria-hidden="true">
      <b>{game.shortName || game.name.slice(0, 3)}</b>
      <svg viewBox="0 0 240 152" preserveAspectRatio="xMaxYMid slice">
        <g transform="translate(58 -1) skewX(-12)">
          {Array.from({ length: 6 }, (_, i) => (
            <path
              key={i}
              fill="#14191c"
              d={path}
              transform={"translate(" + (i % 3) * 80 + " " + Math.floor(i / 3) * 80 + ")"}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}
