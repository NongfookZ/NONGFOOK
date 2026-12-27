-- Clips stay in the editor's own Google Drive; a draft only remembers which file.
ALTER TABLE drafts RENAME COLUMN r2_key TO drive_id;
ALTER TABLE drafts DROP COLUMN upload_id;
ALTER TABLE drafts DROP COLUMN status;
