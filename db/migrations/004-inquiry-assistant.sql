-- Adds persisted assistant classification fields to existing inquiry records.
ALTER TABLE inquiries
  ADD COLUMN IF NOT EXISTS ai_spam BOOLEAN,
  ADD COLUMN IF NOT EXISTS spam_reviewed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ai_inquiry_type VARCHAR(20),
  ADD COLUMN IF NOT EXISTS ai_pillar_slugs JSONB,
  ADD COLUMN IF NOT EXISTS ai_source VARCHAR(10),
  ADD COLUMN IF NOT EXISTS reply_source VARCHAR(10),
  ADD COLUMN IF NOT EXISTS staff_value VARCHAR(10) CHECK (staff_value IN ('high','medium','low'));
