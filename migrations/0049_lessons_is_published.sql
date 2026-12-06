-- Add is_published flag to lessons so new chapters can be staged
-- without being visible to users until the originator approves them.
-- Default 0 (hidden). The progress-tab query filters WHERE is_published = 1.

ALTER TABLE lessons ADD COLUMN is_published INTEGER NOT NULL DEFAULT 0;
