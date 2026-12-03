-- 006: Let admins delete staff accounts without losing audit history.
-- The app's database role can't update audit_log (it is append-only), so the audit_log -> staff_users
-- link becomes ON DELETE SET NULL; Postgres clears it as the table owner. actor_name already holds the
-- person's name on rows written by the app; older rows get it filled in here first.
-- Safe to run more than once. Run with the RDS master user: npm run db:migrate (take a snapshot first).
UPDATE audit_log a SET actor_name = u.full_name
FROM staff_users u
WHERE a.user_id = u.user_id AND a.actor_name IS NULL;

DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT con.conname FROM pg_constraint con
    JOIN pg_class t ON t.oid = con.conrelid
    WHERE t.relname = 'audit_log' AND con.contype = 'f' AND con.confrelid = 'staff_users'::regclass
  LOOP
    EXECUTE format('ALTER TABLE audit_log DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE audit_log ADD CONSTRAINT audit_log_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES staff_users(user_id) ON DELETE SET NULL;
END $$;
