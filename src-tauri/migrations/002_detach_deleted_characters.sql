UPDATE conversations
SET mode = 'chat', character_id = NULL
WHERE (mode = 'roleplay' OR character_id IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM characters WHERE id = conversations.character_id);

CREATE TRIGGER detach_deleted_character
BEFORE DELETE ON characters
BEGIN
  UPDATE conversations
  SET mode = 'chat', character_id = NULL
  WHERE character_id = OLD.id;
END;
