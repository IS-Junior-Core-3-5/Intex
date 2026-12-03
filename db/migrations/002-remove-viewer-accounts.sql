-- Removes the retired viewer role and normalizes remaining staff-account records.
BEGIN;

ALTER TABLE contact_notes ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE ai_overrides ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE consents ALTER COLUMN recorded_by DROP NOT NULL;
ALTER TABLE field_entries ALTER COLUMN recorded_by DROP NOT NULL;
ALTER TABLE page_versions ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_name VARCHAR(120);

UPDATE staff_users
SET approved_by = NULL
WHERE approved_by IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE contacts
SET owner_user_id = NULL
WHERE owner_user_id IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE inquiries
SET ai_owner_user_id = NULL
WHERE ai_owner_user_id IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE contact_notes
SET user_id = NULL
WHERE user_id IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE ai_overrides
SET user_id = NULL
WHERE user_id IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE consents
SET recorded_by = NULL
WHERE recorded_by IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE field_entries
SET recorded_by = NULL
WHERE recorded_by IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE field_entries
SET reviewed_by = NULL
WHERE reviewed_by IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE page_versions
SET created_by = NULL
WHERE created_by IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE page_versions
SET published_by = NULL
WHERE published_by IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

UPDATE audit_log
SET actor_name = (SELECT full_name FROM staff_users WHERE staff_users.user_id = audit_log.user_id),
    user_id = NULL
WHERE user_id IN (SELECT user_id FROM staff_users WHERE role = 'viewer');

DELETE FROM staff_users WHERE role = 'viewer';

ALTER TABLE staff_users DROP CONSTRAINT IF EXISTS staff_users_role_check;
-- Every migration re-runs on each db:migrate, so this check must also allow the later 'field'
-- role (migration 005); otherwise a re-run would fail once field staff accounts exist.
ALTER TABLE staff_users ADD CONSTRAINT staff_users_role_check CHECK (role IN ('admin', 'editor', 'field'));

COMMIT;
