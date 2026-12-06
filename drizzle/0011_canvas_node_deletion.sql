ALTER TABLE tasks ADD COLUMN deleted_result_mask INTEGER NOT NULL DEFAULT 0;

CREATE TABLE canvas_file_deletions (
  user_id TEXT NOT NULL REFERENCES users(id),
  bucket TEXT NOT NULL CHECK(bucket IN ('canvas', 'results')),
  object_key TEXT NOT NULL,
  PRIMARY KEY (user_id, bucket, object_key)
);
