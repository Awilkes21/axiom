-- Look up the relationships for a particular picture owner without scanning history.
CREATE INDEX messages_by_author ON conversation_messages(sender_account_id,conversation_id)
  WHERE sender_account_id IS NOT NULL;
CREATE INDEX conversations_by_home ON conversations(team1_id) WHERE conversation_type='team';
CREATE INDEX conversations_by_away ON conversations(team2_id) WHERE conversation_type='team';
CREATE INDEX scrims_by_home ON scrims(team1_id);
CREATE INDEX scrims_by_away ON scrims(team2_id);
CREATE INDEX openings_by_host ON scrim_posts(host_team_id,starts_at) WHERE status='open';
