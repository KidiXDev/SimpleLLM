-- Permissions the user approved for each plugin. A plugin whose manifest asks for more stays off until approved again.
ALTER TABLE plugin_state ADD COLUMN granted_json TEXT NOT NULL DEFAULT '[]';

UPDATE plugin_state
SET granted_json = '["model","workspace:read","workspace:write","process:exec","web"]'
WHERE id = 'simplellm.agent' AND enabled = 1;

-- Plugin folders loaded in development mode. Local to this installation, so not in backups.
CREATE TABLE local_plugins (
  path TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL
);
