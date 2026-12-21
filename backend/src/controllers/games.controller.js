import { slugifyGameName } from "../services/game-roles.service.js";

const catalog = `SELECT t.id,t.name,t.slug,t.short_name,t.positions,t.artwork,
  COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',f.id,'name',f.name,'lineupSize',f.lineup_size,'teamCount',f.team_count,
    'durationMinutes',f.duration_minutes) ORDER BY f.is_default DESC,f.id)
    FROM title_formats f WHERE f.title_id=t.id),'[]') AS formats
  FROM titles t ORDER BY t.name`;

function toGameDto(titleRow) {
  return {
    id: titleRow.id,
    slug: titleRow.slug ?? slugifyGameName(titleRow.name),
    formats: titleRow.formats,
    artwork: titleRow.artwork,
    name: titleRow.name,
    shortName: titleRow.short_name,
  };
}

export async function listGamesHandler(req, res) {
  try {
    const db = req.app.locals.pool;
    const result = await db.query(catalog);

    return res.status(200).json({
      games: result.rows.map(toGameDto),
    });
  } catch (error) {
    console.error("List games failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function listGameRolesHandler(req, res) {
  const gameSlug = String(req.params.gameId || "")
    .trim()
    .toLowerCase();

  if (!gameSlug) {
    return res.status(400).json({ message: "gameId is required." });
  }

  try {
    const db = req.app.locals.pool;
    const result = await db.query(catalog);

    const row = result.rows.find((r) => toGameDto(r).slug === gameSlug);

    if (!row) {
      return res.status(404).json({ message: "Game not found." });
    }

    return res.status(200).json({
      game: toGameDto(row),
      roles: row.positions ?? [],
    });
  } catch (error) {
    console.error("List game roles failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}
