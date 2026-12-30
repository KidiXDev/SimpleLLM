UPDATE conversations SET web_search = 1 WHERE mode != 'roleplay' AND workspace_id IS NULL;
