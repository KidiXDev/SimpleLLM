-- The plugin mode that answers in a chat whose conversations.mode is 'agent'.
ALTER TABLE agent_chats ADD COLUMN mode TEXT NOT NULL DEFAULT 'agent';
