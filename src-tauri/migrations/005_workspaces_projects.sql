CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider_id TEXT,
  model TEXT,
  system_prompt TEXT NOT NULL DEFAULT '',
  params_json TEXT NOT NULL DEFAULT '{}',
  web_search INTEGER NOT NULL DEFAULT 0,
  vision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

INSERT INTO workspaces (id, name, system_prompt, params_json, created_at)
SELECT id, name, system_prompt, params_json, created_at FROM presets;

DROP TABLE presets;

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  workspace_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE project_files (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX project_files_project ON project_files(project_id);

CREATE TABLE prompts (
  id TEXT PRIMARY KEY,
  command TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

ALTER TABLE conversations ADD COLUMN workspace_id TEXT;
ALTER TABLE conversations ADD COLUMN project_id TEXT;
ALTER TABLE conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
