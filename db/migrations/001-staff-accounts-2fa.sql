-- Adds staff sign-up with admin approval and two-step sign-in (email or SMS code)
-- to a database that was created before this change. Safe to run more than once.
-- The app runs this automatically at startup; if its database user can't change tables,
-- run `npm run db:migrate` once with the RDS master user instead.
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS phone VARCHAR(30);
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS mfa_method VARCHAR(5) NOT NULL DEFAULT 'email';
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS contact_verified_at TIMESTAMPTZ;
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS approval_status VARCHAR(10) NOT NULL DEFAULT 'approved';
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS approved_by INT REFERENCES staff_users(user_id);
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_users_mfa_method_check') THEN
    ALTER TABLE staff_users ADD CONSTRAINT staff_users_mfa_method_check CHECK (mfa_method IN ('email','sms'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_users_approval_status_check') THEN
    ALTER TABLE staff_users ADD CONSTRAINT staff_users_approval_status_check CHECK (approval_status IN ('pending','approved','rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_users_sms_needs_phone') THEN
    ALTER TABLE staff_users ADD CONSTRAINT staff_users_sms_needs_phone CHECK (mfa_method = 'email' OR phone IS NOT NULL);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS verification_codes (
  code_id     SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES staff_users(user_id) ON DELETE CASCADE,
  purpose     VARCHAR(10) NOT NULL CHECK (purpose IN ('signup','login')),
  channel     VARCHAR(5)  NOT NULL CHECK (channel IN ('email','sms')),
  code_hash   VARCHAR(64) NOT NULL,
  attempts    INT         NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS verification_codes_user_idx ON verification_codes (user_id, purpose);

-- Let the least-privilege app role use the new table (skipped if roles.sql hasn't been run).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srca_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON verification_codes TO srca_app;
    GRANT USAGE, SELECT ON SEQUENCE verification_codes_code_id_seq TO srca_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srca_readonly') THEN
    GRANT SELECT ON verification_codes TO srca_readonly;
  END IF;
END $$;
