-- 005: Field staff role, and no staff phone numbers.
-- Roles are now Admin, Board (stored as 'editor', so existing accounts keep working) and
-- Field staff ('field'), who can only use the field app. Safe to run more than once.
-- Run with the RDS master user: npm run db:migrate (take a snapshot first).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_users_role_check') THEN
    ALTER TABLE staff_users DROP CONSTRAINT staff_users_role_check;
  END IF;
  ALTER TABLE staff_users ADD CONSTRAINT staff_users_role_check CHECK (role IN ('admin', 'editor', 'field'));
END $$;

-- Staff phone numbers were only for text-message codes, which the site no longer uses.
UPDATE staff_users SET phone = NULL, mfa_method = 'email' WHERE phone IS NOT NULL OR mfa_method <> 'email';
