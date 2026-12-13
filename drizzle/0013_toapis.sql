ALTER TABLE api_profiles ADD COLUMN provider TEXT NOT NULL DEFAULT 'jitu' CHECK (provider IN ('jitu','toapis'));
ALTER TABLE tasks ADD COLUMN provider TEXT NOT NULL DEFAULT 'jitu' CHECK (provider IN ('jitu','toapis'));
ALTER TABLE tasks ADD COLUMN upstream_expires_at INTEGER;
ALTER TABLE tasks ADD COLUMN upstream_media TEXT;
ALTER TABLE tasks ADD COLUMN upstream_billing TEXT;
ALTER TABLE tasks ADD COLUMN next_upstream_query INTEGER;
