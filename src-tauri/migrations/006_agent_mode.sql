-- Migrations run in a transaction with foreign keys on, so PRAGMA foreign_keys = OFF is a no-op.
-- Messages move out first: dropping conversations while they exist would cascade-delete them.
DROP TRIGGER detach_deleted_character;

CREATE TABLE messages_tmp AS SELECT id, conversation_id, idx, data_json FROM messages;
DROP TABLE messages;

CREATE TABLE conversations_new (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('chat', 'roleplay', 'agent')),
  provider_id TEXT,
  model TEXT,
  system_prompt TEXT NOT NULL DEFAULT '',
  params_json TEXT NOT NULL DEFAULT '{}',
  web_search INTEGER NOT NULL DEFAULT 0,
  character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
  persona_id TEXT REFERENCES personas(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  workspace_id TEXT,
  project_id TEXT,
  archived INTEGER NOT NULL DEFAULT 0
);

INSERT INTO conversations_new (id, title, mode, provider_id, model, system_prompt, params_json,
  web_search, character_id, persona_id, created_at, updated_at, pinned, workspace_id, project_id,
  archived)
SELECT id, title, mode, provider_id, model, system_prompt, params_json, web_search, character_id,
  persona_id, created_at, updated_at, pinned, workspace_id, project_id, archived
FROM conversations;

DROP TABLE conversations;
ALTER TABLE conversations_new RENAME TO conversations;

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  data_json TEXT NOT NULL
);

INSERT INTO messages (id, conversation_id, idx, data_json)
SELECT id, conversation_id, idx, data_json FROM messages_tmp;
DROP TABLE messages_tmp;

CREATE INDEX messages_conversation ON messages(conversation_id, idx);

CREATE TRIGGER detach_deleted_character
BEFORE DELETE ON characters
BEGIN
  UPDATE conversations
  SET mode = 'chat', character_id = NULL
  WHERE character_id = OLD.id;
END;

-- Local to this installation: backups skip these tables, so a restore grants no folder access.
CREATE TABLE agent_chats (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  root TEXT NOT NULL DEFAULT '',
  permission TEXT NOT NULL DEFAULT 'manual'
);

CREATE TABLE agent_rules (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  rule TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX agent_rules_conversation ON agent_rules(conversation_id);

CREATE TABLE plugin_state (
  id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  settings_json TEXT NOT NULL DEFAULT '{}'
);
