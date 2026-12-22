import { randomUUID } from "node:crypto";

// Both discovery and retrieval enforce visibility. Knowing a version is not authorization.
const visible = `(
  p.account_id = $1
  OR EXISTS (SELECT FROM recruitment_listings l WHERE l.account_id=p.account_id)
  OR EXISTS (
    SELECT FROM team_memberships owner JOIN teams t ON t.id=owner.team_id
    WHERE owner.account_id=p.account_id AND
      (t.visibility='public' OR EXISTS (
        SELECT FROM team_memberships m WHERE m.team_id=t.id AND m.account_id=$1
      ))
  )
  OR EXISTS (
    SELECT FROM teams t WHERE t.id=p.team_id AND (t.visibility='public' OR EXISTS (
      SELECT FROM team_memberships m WHERE m.team_id=t.id AND m.account_id=$1
    ))
  )
  OR EXISTS (
    SELECT FROM conversation_messages cm
    JOIN conversations c ON c.id=cm.conversation_id AND c.conversation_type='team'
    JOIN team_memberships m ON m.team_id IN (c.team1_id,c.team2_id)
    WHERE cm.sender_account_id=p.account_id AND m.account_id=$1
  )
  OR EXISTS (
    SELECT FROM conversations c
    JOIN team_memberships m ON m.team_id IN (c.team1_id,c.team2_id)
    WHERE m.account_id=$1 AND c.conversation_type='team'
      AND (c.team1_id=p.team_id OR c.team2_id=p.team_id)
  )
  OR EXISTS (
    SELECT FROM scrim_posts sp WHERE sp.host_team_id=p.team_id AND sp.status='open'
      AND sp.starts_at>now() AT TIME ZONE 'UTC'
  )
  OR EXISTS (
    SELECT FROM scrim_participants theirs
    JOIN scrim_participants ours ON ours.scrim_id=theirs.scrim_id
    JOIN team_memberships m ON m.team_id=ours.team_id
    WHERE theirs.team_id=p.team_id AND m.account_id=$1
  )
)`;

// Keep the authorization check and mutation in one statement, including during a demotion.
const manager = `SELECT 1 FROM team_memberships WHERE account_id=$1 AND team_id=$2
    AND role IN ('admin','manager') FOR SHARE`;

// The HTTP contract only depends on version IDs and two named sizes. An external
// store can keep the same ownership index and use the version as its object prefix.
export const postgresPictures = {
  async lookup(db, viewer, players, teams) {
    const { rows } = await db.query(
      `SELECT p.version,p.account_id,p.team_id FROM pictures p
      WHERE (p.account_id=ANY($2::int[]) OR p.team_id=ANY($3::int[])) AND ${visible}`,
      [viewer, players, teams],
    );
    return Object.fromEntries(
      rows.map((row) => [
        row.team_id ? "team:" + row.team_id : "player:" + row.account_id,
        row.version,
      ]),
    );
  },
  async read(db, viewer, version, size, cached) {
    const column = size === "portrait" ? "portrait" : "thumbnail";
    const { rows } = await db.query(
      `SELECT ${cached ? "NULL" : "p." + column} AS bytes FROM pictures p
      WHERE p.version=$2 AND ${visible}`,
      [viewer, version],
    );
    return rows[0]?.bytes;
  },
  async replace(db, actor, team, { thumbnail, portrait }) {
    const owner = team ? "team_id" : "account_id";
    const version = randomUUID();
    const { rowCount } = await db.query(
      `INSERT INTO pictures(${owner},version,thumbnail,portrait)
      SELECT COALESCE($2::int,$1::int),$3,$4,$5 WHERE $2::int IS NULL OR EXISTS (${manager})
      ON CONFLICT (${owner}) DO UPDATE SET version=excluded.version,
      thumbnail=excluded.thumbnail,portrait=excluded.portrait`,
      [actor, team, version, thumbnail, portrait],
    );
    return rowCount === 1 ? version : null;
  },
  async remove(db, actor, team) {
    if (!team) {
      await db.query("DELETE FROM pictures WHERE account_id=$1", [actor]);
      return true;
    }
    const result = await db.query(
      `WITH permitted AS (${manager}), removed AS (
      DELETE FROM pictures WHERE team_id=$2 AND EXISTS (SELECT FROM permitted)
    ) SELECT 1 FROM permitted`,
      [actor, team],
    );
    return result.rowCount === 1;
  },
};
