ALTER TABLE conversations ADD COLUMN workspace TEXT NOT NULL DEFAULT 'canvas'
  CHECK (workspace IN ('chat', 'canvas'));

CREATE INDEX conversations_user_workspace ON conversations(user_id, workspace, updated_at);
