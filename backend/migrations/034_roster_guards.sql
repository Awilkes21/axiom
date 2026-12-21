-- Serialize admin departures on the parent, including cascading account deletes.
CREATE FUNCTION protect_roster() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.role = OLD.role THEN RETURN NULL; END IF;
  IF OLD.role = 'admin' THEN
    PERFORM 1 FROM teams WHERE id = OLD.team_id FOR UPDATE;
    IF FOUND AND NOT EXISTS (
      SELECT 1 FROM team_memberships WHERE team_id = OLD.team_id AND role = 'admin'
    ) THEN
      RAISE EXCEPTION 'Transfer team administration first' USING ERRCODE = 'AX001';
    END IF;
  END IF;
  IF OLD.role IN ('manager', 'admin') THEN
    UPDATE team_invitations SET status = 'canceled'
    WHERE team_id = OLD.team_id AND invited_by_account_id = OLD.account_id
      AND status = 'pending'
      AND (TG_OP = 'DELETE' OR NEW.role NOT IN ('admin','manager')
           OR (NEW.role = 'manager' AND role IN ('manager','admin')));
  END IF;
  IF TG_OP = 'DELETE' THEN
    DELETE FROM team_availability WHERE team_id = OLD.team_id AND account_id = OLD.account_id;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER roster_guard AFTER DELETE OR UPDATE OF role ON team_memberships
FOR EACH ROW EXECUTE FUNCTION protect_roster();

UPDATE team_invitations i SET status = 'canceled'
WHERE i.status = 'pending' AND NOT EXISTS (
  SELECT 1 FROM team_memberships m WHERE m.account_id = i.invited_by_account_id
    AND m.team_id = i.team_id AND (m.role = 'admin'
      OR (m.role = 'manager' AND i.role NOT IN ('manager','admin')))
);
