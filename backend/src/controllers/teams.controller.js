import { publishRealtimeEvent } from "../services/realtime.service.js";
import {
  hasAnyManagementAccess,
  hasAnyMembership,
  hasMembershipOnTeam,
  hasRoleOnTeam,
  hasTeamAdminAccess,
  hasTeamManagementAccess,
  countRoleOnTeam,
} from "../services/permissions.service.js";

const TEAM_ROLES = ["player", "sub", "coach", "manager", "admin"];
const ELEVATED_ROLES = ["manager", "admin"];
const TEAM_VISIBILITIES = ["public", "private"];

function toTeamDto(teamRow) {
  return {
    id: teamRow.id,
    name: teamRow.name,
    titleId: teamRow.title_id,
    visibility: teamRow.visibility,
    lineupSize: teamRow.lineup_size,
    formatId: teamRow.format_id,
    format: teamRow.format,
  };
}

function toMembershipDto(membershipRow) {
  return {
    teamId: membershipRow.team_id,
    accountId: membershipRow.account_id,
    displayName: membershipRow.display_name,
    role: membershipRow.role,
    lineupRole: membershipRow.lineup_role,
    hasProfile: membershipRow.has_profile,
  };
}

function toAccountSearchDto(accountRow) {
  return {
    id: accountRow.id,
    displayName: accountRow.display_name,
  };
}

function toTeamInvitationDto(invitationRow) {
  return {
    id: invitationRow.id,
    teamId: invitationRow.team_id,
    teamName: invitationRow.team_name,
    invitedAccountId: invitationRow.invited_account_id,
    invitedByAccountId: invitationRow.invited_by_account_id,
    role: invitationRow.role,
    status: invitationRow.status,
    createdAt: invitationRow.created_at,
  };
}

export async function listMyTeamsHandler(req, res) {
  try {
    const db = req.app.locals.pool;
    const result = await db.query(
      `SELECT t.id, t.name, t.title_id, t.visibility,t.lineup_size,t.format_id,practice_format(t) AS format
       FROM teams t
       JOIN team_memberships tm ON tm.team_id = t.id
       WHERE tm.account_id = $1
       ORDER BY t.id ASC`,
      [req.auth.accountId],
    );

    return res.status(200).json({
      teams: result.rows.map(toTeamDto),
    });
  } catch (error) {
    console.error("List my teams failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function searchPublicTeamsHandler(req, res) {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";

  try {
    const db = req.app.locals.pool;
    const result = await db.query(
      `SELECT id, name, title_id, visibility,lineup_size,format_id,practice_format(teams) AS format
       FROM teams
       WHERE visibility = 'public'
         AND ($1::text = '' OR name ILIKE ('%' || $1 || '%'))
       ORDER BY name ASC
       LIMIT 25`,
      [query],
    );

    return res.status(200).json({
      teams: result.rows.map(toTeamDto),
    });
  } catch (error) {
    console.error("Search public teams failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function searchAccountsHandler(req, res) {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";

  if (query.length < 2) {
    return res.status(200).json({ accounts: [] });
  }

  try {
    const db = req.app.locals.pool;
    if (!(await hasAnyManagementAccess(db, req.auth.accountId)))
      return res.status(403).json({ message: "Only managers can search for players." });
    const result = await db.query(
      `SELECT id, display_name
       FROM accounts
       WHERE id <> $2
         AND (lower(btrim(email)) = lower($1) OR strpos(lower(display_name), lower($1)) > 0)
       ORDER BY lower(btrim(email)) = lower($1) DESC, display_name, id
       LIMIT 10`,
      [query, req.auth.accountId],
    );

    return res.status(200).json({ accounts: result.rows.map(toAccountSearchDto) });
  } catch (error) {
    console.error("Search accounts failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function createTeamHandler(req, res) {
  const { name, titleId, visibility, formatId, lineupSize } = req.body ?? {};
  if (
    [formatId, lineupSize].some(
      (v) => v != null && (!Number.isInteger(v) || v < 1 || v > 2147483647),
    )
  ) {
    return res
      .status(400)
      .json({ message: "Choose a valid format and a positive player count." });
  }
  const effectiveVisibility = visibility ?? "private";

  if (typeof name !== "string" || name.trim().length === 0 || !Number.isInteger(titleId)) {
    return res.status(400).json({ message: "name and titleId are required." });
  }

  if (!TEAM_VISIBILITIES.includes(effectiveVisibility)) {
    return res.status(400).json({ message: "visibility must be public or private." });
  }

  try {
    const db = req.app.locals.pool;
    const alreadyOnTeam = await hasAnyMembership(db, req.auth.accountId);

    if (alreadyOnTeam) {
      const canCreate = await hasAnyManagementAccess(db, req.auth.accountId);
      if (!canCreate) {
        return res.status(403).json({
          message: "Only team owners/managers can create teams.",
        });
      }
    }

    const teamResult = await db.query(
      `INSERT INTO teams (name, title_id, visibility,format_id,lineup_size)
       VALUES ($1, $2, $3,$4,$5)
       RETURNING id, name, title_id, visibility,format_id,lineup_size,practice_format(teams) AS format`,
      [name.trim(), titleId, effectiveVisibility, formatId, lineupSize],
    );

    const team = teamResult.rows[0];
    await db.query(
      `INSERT INTO team_memberships (account_id, team_id, role,lineup_role)
       VALUES ($1, $2, 'admin',$3)
       ON CONFLICT DO NOTHING`,
      [req.auth.accountId, team.id, team.format?.lineupSize === 1 ? "starter" : null],
    );

    return res.status(201).json({ team: toTeamDto(team) });
  } catch (error) {
    if (error.code === "23503")
      return res.status(400).json({ message: "Choose a format for this game." });
    console.error("Create team failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function getTeamHandler(req, res) {
  const teamId = Number(req.params.teamId);
  if (!Number.isInteger(teamId)) {
    return res.status(400).json({ message: "teamId must be an integer." });
  }

  try {
    const db = req.app.locals.pool;
    const teamResult = await db.query(
      "SELECT id, name, title_id, visibility,lineup_size,format_id,practice_format(teams) AS format FROM teams WHERE id = $1",
      [teamId],
    );

    if (teamResult.rowCount === 0) {
      return res.status(404).json({ message: "Team not found." });
    }

    const team = teamResult.rows[0];
    if (team.visibility === "private") {
      const isMember = await hasMembershipOnTeam(db, req.auth.accountId, teamId);
      if (!isMember) {
        return res.status(403).json({ message: "This team is private." });
      }
    }

    const membersResult = await db.query(
      `SELECT tm.account_id, tm.team_id, tm.role, tm.lineup_role, a.display_name,
         EXISTS(SELECT FROM recruitment_listings l WHERE l.account_id=tm.account_id) AS has_profile
       FROM team_memberships tm
       JOIN accounts a ON a.id = tm.account_id
       WHERE tm.team_id = $1
       ORDER BY a.display_name, a.id`,
      [teamId],
    );

    return res.status(200).json({
      team: toTeamDto(team),
      members: membersResult.rows.map(toMembershipDto),
    });
  } catch (error) {
    console.error("Get team failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function updateTeamHandler(req, res) {
  const teamId = Number(req.params.teamId);
  const { name, titleId, visibility, formatId, lineupSize } = req.body ?? {};
  if (
    [formatId, lineupSize].some(
      (v) => v != null && (!Number.isInteger(v) || v < 1 || v > 2147483647),
    )
  ) {
    return res
      .status(400)
      .json({ message: "Choose a valid format and a positive player count." });
  }

  if (!Number.isInteger(teamId)) {
    return res.status(400).json({ message: "teamId must be an integer." });
  }

  if ([name, titleId, visibility, formatId, lineupSize].every((v) => v === undefined)) {
    return res.status(400).json({ message: "At least one field is required." });
  }

  if (name !== undefined && (typeof name !== "string" || name.trim().length === 0)) {
    return res.status(400).json({ message: "name must be a non-empty string." });
  }

  if (titleId !== undefined && !Number.isInteger(titleId)) {
    return res.status(400).json({ message: "titleId must be an integer." });
  }

  if (visibility !== undefined && !TEAM_VISIBILITIES.includes(visibility)) {
    return res.status(400).json({ message: "visibility must be public or private." });
  }

  try {
    const db = req.app.locals.pool;
    const canManage = await hasTeamManagementAccess(db, req.auth.accountId, teamId);
    if (!canManage) {
      return res.status(403).json({
        message: "Only team owners/managers can update team settings.",
      });
    }

    const result = await db.query(
      `UPDATE teams
       SET name = COALESCE($2, name),
           title_id = COALESCE($3, title_id),
           visibility = COALESCE($4, visibility),
           format_id = CASE WHEN $5 THEN $6 WHEN $3 IS NOT NULL AND $3 <> title_id THEN NULL ELSE format_id END,
           lineup_size = CASE WHEN $7 THEN $8 WHEN $3 IS NOT NULL AND $3 <> title_id THEN NULL ELSE lineup_size END
       WHERE id = $1
       RETURNING id, name, title_id, visibility,format_id,lineup_size,practice_format(teams) AS format`,
      [
        teamId,
        name?.trim() ?? null,
        titleId ?? null,
        visibility ?? null,
        formatId !== undefined,
        formatId,
        lineupSize !== undefined,
        lineupSize,
      ],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "Team not found." });
    }

    await publishRealtimeEvent({ type: "lineup:updated", teamId });
    return res.status(200).json({ team: toTeamDto(result.rows[0]) });
  } catch (error) {
    if (error.code === "23503")
      return res.status(400).json({ message: "Choose a format for this game." });
    console.error("Update team failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function deleteTeamHandler(req, res) {
  const teamId = Number(req.params.teamId);
  if (!Number.isInteger(teamId)) {
    return res.status(400).json({ message: "teamId must be an integer." });
  }

  try {
    const db = req.app.locals.pool;
    const isAdmin = await hasTeamAdminAccess(db, req.auth.accountId, teamId);
    if (!isAdmin) {
      return res.status(403).json({
        message: "Only team admins can delete teams.",
      });
    }

    const result = await db.query("DELETE FROM teams WHERE id = $1 RETURNING id", [teamId]);

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "Team not found." });
    }

    return res.status(200).json({ message: "Team deleted." });
  } catch (error) {
    console.error("Delete team failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function createTeamInvitationHandler(req, res) {
  const teamId = Number(req.params.teamId);
  const { accountId, role } = req.body ?? {};

  if (!Number.isInteger(teamId) || !Number.isInteger(accountId) || !TEAM_ROLES.includes(role)) {
    return res.status(400).json({ message: "teamId, accountId, and valid role are required." });
  }

  try {
    const db = req.app.locals.pool;
    const canManage = await hasTeamManagementAccess(db, req.auth.accountId, teamId);
    if (!canManage) {
      return res.status(403).json({
        message: "Only team owners/managers can invite players.",
      });
    }

    if (ELEVATED_ROLES.includes(role)) {
      const isAdmin = await hasTeamAdminAccess(db, req.auth.accountId, teamId);
      if (!isAdmin) {
        return res.status(403).json({
          message: "Only team admins can invite manager/admin roles.",
        });
      }
    }

    const accountResult = await db.query("SELECT id FROM accounts WHERE id = $1", [accountId]);
    if (accountResult.rowCount === 0) {
      return res.status(404).json({ message: "Account not found." });
    }

    const existingMembershipResult = await db.query(
      `SELECT 1
       FROM team_memberships
       WHERE account_id = $1 AND team_id = $2
       LIMIT 1`,
      [accountId, teamId],
    );

    if (existingMembershipResult.rowCount > 0) {
      return res.status(409).json({ message: "Account is already a member of this team." });
    }

    const result = await db.query(
      `INSERT INTO team_invitations
       (team_id, invited_account_id, invited_by_account_id, role, status)
       SELECT $1, $2, $3, $4::team_role, 'pending' FROM team_memberships m
       WHERE m.team_id=$1 AND m.account_id=$3 AND (m.role='admin' OR
         (m.role='manager' AND $4::team_role NOT IN ('manager','admin'))) FOR SHARE
       RETURNING id, team_id, invited_account_id, invited_by_account_id, role, status, created_at`,
      [teamId, accountId, req.auth.accountId, role],
    );
    if (!result.rowCount)
      return res.status(403).json({ message: "You can no longer send this invitation." });

    const decorated = await db.query(
      `SELECT ti.id, ti.team_id, t.name AS team_name, ti.invited_account_id,
              ti.invited_by_account_id, ti.role, ti.status, ti.created_at
       FROM team_invitations ti
       JOIN teams t ON t.id = ti.team_id
       WHERE ti.id = $1`,
      [result.rows[0].id],
    );

    return res.status(201).json({ invitation: toTeamInvitationDto(decorated.rows[0]) });
  } catch (error) {
    if (error?.code === "23505") {
      return res.status(409).json({ message: "Pending invite already exists." });
    }

    console.error("Create team invitation failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function listMyTeamInvitationsHandler(req, res) {
  try {
    const db = req.app.locals.pool;
    const result = await db.query(
      `SELECT ti.id, ti.team_id, t.name AS team_name, ti.invited_account_id,
              ti.invited_by_account_id, ti.role, ti.status, ti.created_at
       FROM team_invitations ti
       JOIN teams t ON t.id = ti.team_id
       WHERE ti.invited_account_id = $1
         AND ti.status = 'pending'
       ORDER BY ti.created_at ASC`,
      [req.auth.accountId],
    );

    return res.status(200).json({ invitations: result.rows.map(toTeamInvitationDto) });
  } catch (error) {
    console.error("List team invitations failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function respondToTeamInvitationHandler(req, res) {
  const invitationId = Number(req.params.invitationId);
  const { decision } = req.body ?? {};

  if (!Number.isInteger(invitationId) || !["accepted", "declined"].includes(decision)) {
    return res.status(400).json({ message: "invitationId and decision are required." });
  }

  try {
    const db = req.app.locals.pool;
    const invitationResult = await db.query(
      `SELECT id, team_id, invited_account_id, invited_by_account_id, role, status
       FROM team_invitations
       WHERE id = $1`,
      [invitationId],
    );

    if (invitationResult.rowCount === 0) {
      return res.status(404).json({ message: "Invitation not found." });
    }

    const invitation = invitationResult.rows[0];
    if (invitation.invited_account_id !== req.auth.accountId) {
      return res.status(403).json({ message: "Only the invited account can respond." });
    }

    if (invitation.status !== "pending") {
      return res.status(409).json({ message: "Only pending invitations can be answered." });
    }

    // Resolve the invitation and create membership in one atomic statement.
    const result = await db.query(
      `WITH authorized AS (
         SELECT 1 FROM team_memberships m
         WHERE m.team_id = $4 AND m.account_id = $5
           AND (m.role = 'admin' OR (m.role = 'manager' AND $6::team_role NOT IN ('admin','manager')))
         FOR SHARE
       ), answered AS (
         UPDATE team_invitations SET status = $2
         WHERE id = $1 AND invited_account_id = $3 AND status = 'pending'
           AND ($2 = 'declined' OR EXISTS(SELECT FROM authorized))
         RETURNING *
       ), joined AS (
         INSERT INTO team_memberships(account_id,team_id,role)
         SELECT invited_account_id,team_id,role FROM answered WHERE status = 'accepted'
         ON CONFLICT (account_id,team_id) DO NOTHING
       )
       SELECT a.*, t.name AS team_name FROM answered a JOIN teams t ON t.id = a.team_id`,
      [
        invitationId,
        decision,
        req.auth.accountId,
        invitation.team_id,
        invitation.invited_by_account_id,
        invitation.role,
      ],
    );
    if (!result.rowCount)
      return res.status(409).json({ message: "This invitation is no longer active." });
    return res.status(200).json({ invitation: toTeamInvitationDto(result.rows[0]) });
  } catch (error) {
    console.error("Respond to team invitation failed:", error?.code ?? "unexpected");
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function updateTeamMemberRoleHandler(req, res) {
  const teamId = Number(req.params.teamId);
  const accountId = Number(req.params.accountId);
  const { role, lineupRole } = req.body ?? {};
  if (lineupRole != null && !["starter", "sub", "staff"].includes(lineupRole)) {
    return res.status(400).json({ message: "Choose a valid practice role." });
  }

  if (!Number.isInteger(teamId) || !Number.isInteger(accountId) || !TEAM_ROLES.includes(role)) {
    return res.status(400).json({ message: "teamId, accountId, and valid role are required." });
  }

  try {
    const db = req.app.locals.pool;
    const canManage = await hasTeamManagementAccess(db, req.auth.accountId, teamId);
    if (!canManage) {
      return res.status(403).json({
        message: "Only team owners/managers can update member roles.",
      });
    }

    const existingResult = await db.query(
      `SELECT account_id, team_id, role
       FROM team_memberships
       WHERE team_id = $1 AND account_id = $2
       LIMIT 1`,
      [teamId, accountId],
    );

    if (existingResult.rowCount === 0) {
      return res.status(404).json({ message: "Membership not found." });
    }

    const currentRole = existingResult.rows[0].role;
    const roleChangeTouchesElevated =
      ELEVATED_ROLES.includes(currentRole) || ELEVATED_ROLES.includes(role);

    if (roleChangeTouchesElevated) {
      const isAdmin = await hasTeamAdminAccess(db, req.auth.accountId, teamId);
      if (!isAdmin) {
        return res.status(403).json({
          message: "Only team admins can assign or remove manager/admin roles.",
        });
      }
    }

    if (currentRole === "admin" && role !== "admin") {
      const adminCount = await countRoleOnTeam(db, teamId, "admin");
      if (adminCount <= 1) {
        return res.status(400).json({
          message: "Cannot remove the last team admin.",
        });
      }
    }

    const result = await db.query(
      `UPDATE team_memberships
       SET role = $3, lineup_role = CASE WHEN $4 THEN $5 ELSE lineup_role END
       WHERE team_id = $1 AND account_id = $2 AND role = $6
       AND EXISTS (SELECT FROM team_memberships actor
         WHERE actor.team_id = $1 AND actor.account_id = $7
         AND (actor.role='admin' OR (actor.role='manager' AND NOT $8::boolean)) FOR SHARE)
       RETURNING account_id, team_id, role, lineup_role`,
      [
        teamId,
        accountId,
        role,
        lineupRole !== undefined,
        lineupRole ?? null,
        currentRole,
        req.auth.accountId,
        roleChangeTouchesElevated,
      ],
    );
    if (!result.rowCount)
      return res.status(409).json({ message: "Team roles changed. Refresh the roster." });

    await publishRealtimeEvent({ type: "lineup:updated", teamId });
    return res.status(200).json({ membership: toMembershipDto(result.rows[0]) });
  } catch (error) {
    if (error.code === "AX001")
      return res.status(409).json({ message: "Assign another team admin first." });
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function removeTeamMemberHandler(req, res) {
  const teamId = Number(req.params.teamId);
  const accountId = Number(req.params.accountId);

  if (!Number.isInteger(teamId) || !Number.isInteger(accountId)) {
    return res.status(400).json({ message: "teamId and accountId must be integers." });
  }

  try {
    const db = req.app.locals.pool;
    if (accountId === req.auth.accountId) {
      return res.status(400).json({
        message: "Use Leave Team to remove yourself.",
      });
    }

    const canManage = await hasTeamManagementAccess(db, req.auth.accountId, teamId);
    if (!canManage) {
      return res.status(403).json({
        message: "Only team owners/managers can remove players.",
      });
    }

    const targetIsManager = await hasRoleOnTeam(db, accountId, teamId, "manager");
    const targetIsAdmin = await hasRoleOnTeam(db, accountId, teamId, "admin");
    const targetHasElevatedRole = targetIsManager || targetIsAdmin;

    if (targetHasElevatedRole) {
      const isAdmin = await hasTeamAdminAccess(db, req.auth.accountId, teamId);
      if (!isAdmin) {
        return res.status(403).json({
          message: "Only team admins can remove manager/admin roles.",
        });
      }
    }

    if (targetIsAdmin) {
      const adminCount = await countRoleOnTeam(db, teamId, "admin");
      if (adminCount <= 1) {
        return res.status(400).json({
          message: "Cannot remove the last team admin.",
        });
      }
    }

    const result = await db.query(
      `DELETE FROM team_memberships
       WHERE team_id = $1 AND account_id = $2
         AND EXISTS (SELECT FROM team_memberships actor
           WHERE actor.team_id=$1 AND actor.account_id=$3 AND (
             actor.role='admin' OR (actor.role='manager' AND team_memberships.role NOT IN ('admin','manager'))
           ) FOR SHARE)
       RETURNING account_id, team_id, role`,
      [teamId, accountId, req.auth.accountId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "Membership not found." });
    }

    return res.status(200).json({ message: "Member removed." });
  } catch (error) {
    if (error.code === "AX001")
      return res.status(409).json({ message: "Assign another team admin first." });
    return res.status(500).json({ message: "Internal server error." });
  }
}

export async function leaveTeamHandler(req, res) {
  const teamId = Number(req.params.teamId);

  if (!Number.isInteger(teamId)) {
    return res.status(400).json({ message: "teamId must be an integer." });
  }

  try {
    const db = req.app.locals.pool;
    const isMember = await hasMembershipOnTeam(db, req.auth.accountId, teamId);
    if (!isMember) {
      return res.status(404).json({ message: "Membership not found." });
    }

    const isAdmin = await hasRoleOnTeam(db, req.auth.accountId, teamId, "admin");
    if (isAdmin) {
      const adminCount = await countRoleOnTeam(db, teamId, "admin");
      if (adminCount <= 1) {
        return res.status(400).json({
          message: "Cannot leave team as the last team admin.",
        });
      }
    }

    await db.query(
      `DELETE FROM team_memberships
       WHERE team_id = $1 AND account_id = $2`,
      [teamId, req.auth.accountId],
    );

    return res.status(200).json({ message: "You left the team." });
  } catch (error) {
    if (error.code === "AX001")
      return res.status(409).json({ message: "Assign another team admin first." });
    return res.status(500).json({ message: "Internal server error." });
  }
}
