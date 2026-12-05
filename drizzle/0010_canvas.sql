ALTER TABLE conversations ADD COLUMN canvas_layout TEXT;
CREATE TABLE canvas_assets (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0,
  x REAL NOT NULL,
  y REAL NOT NULL
);
CREATE INDEX canvas_assets_owner ON canvas_assets(user_id,conversation_id);
