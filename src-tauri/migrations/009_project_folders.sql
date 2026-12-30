-- Local to this installation: backups skip this table, so a restore grants no folder access.
CREATE TABLE project_folders (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  idx INTEGER NOT NULL,
  PRIMARY KEY (project_id, path)
);
