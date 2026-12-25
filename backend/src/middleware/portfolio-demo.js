export function portfolioReadOnly(req, res, next) {
  // Image lookups use a POST body to batch IDs. The route only reads versions.
  const reads = ["GET", "HEAD", "OPTIONS"].includes(req.method);
  const path = req.path.toLowerCase();
  const pictureLookup = req.method === "POST" && path === "/pictures/lookup";
  if (path === "/auth" || path.startsWith("/auth/") || (!reads && !pictureLookup))
    return res.status(403).json({ message: "This portfolio demo is read-only." });
  return next();
}

// Refuse implicit access unless the API uses the dedicated database and role.
export async function loadPortfolioViewer(db) {
  const { rows } = await db.query(
    `SELECT account_id AS "accountId", team_id AS "demoTeamId"
     FROM portfolio_viewer
     WHERE current_database()='axiom_portfolio' AND current_user='axiom_demo_reader'`,
  );
  return rows[0];
}

export async function portfolioViewer(req, res, next) {
  try {
    const viewer = await loadPortfolioViewer(req.app.locals.pool);
    if (viewer) {
      req.auth = viewer;
      return next();
    }
  } catch (error) {
    console.error("Portfolio viewer unavailable:", error?.code ?? "unexpected");
  }
  return res.status(503).json({ message: "The portfolio demo is unavailable. Try again shortly." });
}
