-- Least-privilege database roles for RDS (IS 404 handoff lists these).
-- Run once as the RDS master user AFTER schema.sql. Replace the passwords, and store
-- them in AWS Secrets Manager, never in this file or in GitHub.

-- srca_app: the role the web app connects as. Read/write data, no schema changes.
CREATE ROLE srca_app LOGIN PASSWORD 'REPLACE_IN_SECRETS_MANAGER';
GRANT CONNECT ON DATABASE srca TO srca_app;
GRANT USAGE ON SCHEMA public TO srca_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO srca_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO srca_app;
-- The audit log is append-only for the app: it can add rows but never edit or delete them.
REVOKE UPDATE, DELETE ON audit_log FROM srca_app;
-- Session table used by connect-pg-simple (created automatically on first start).
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO srca_app;
GRANT CREATE ON SCHEMA public TO srca_app;

-- srca_readonly: for reporting tools and teammates checking data. Cannot change anything.
CREATE ROLE srca_readonly LOGIN PASSWORD 'REPLACE_IN_SECRETS_MANAGER';
GRANT CONNECT ON DATABASE srca TO srca_readonly;
GRANT USAGE ON SCHEMA public TO srca_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO srca_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO srca_readonly;

-- The RDS master user (created by AWS) keeps full ownership and is used only for migrations.
