ALTER TABLE providers ADD COLUMN defaults_json TEXT NOT NULL DEFAULT '{}';

ALTER TABLE conversations ADD COLUMN context_tokens INTEGER;
ALTER TABLE conversations ADD COLUMN vision INTEGER;
UPDATE conversations
SET vision = (SELECT w.vision FROM workspaces w WHERE w.id = conversations.workspace_id);

-- NULL follows the provider. Chats that only hold the old default become NULL.
ALTER TABLE conversations ADD COLUMN search INTEGER;
UPDATE conversations SET search = web_search
WHERE workspace_id IS NOT NULL OR web_search != (mode != 'roleplay');
ALTER TABLE conversations DROP COLUMN web_search;
ALTER TABLE conversations RENAME COLUMN search TO web_search;
