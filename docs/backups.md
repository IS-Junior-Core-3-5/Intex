# Backups and restore

How SRCA's data is backed up, what recovery is promised, and the restore test that must pass
before launch.

## What is configured

The production database template, `tools/devops/production/database.yml`, defines:

| Setting | Value | Effect |
|---|---|---|
| `BackupRetentionPeriod` | `7` | Automated daily backups, kept 7 days, with point-in-time restore inside that window |
| `DeletionProtection` | `true` | The database cannot be deleted by accident |
| `DeletionPolicy` | `Snapshot` | A final snapshot is taken if the stack is deleted |
| `StorageEncrypted` | `true` | Data and snapshots are encrypted at rest |
| `CopyTagsToSnapshot` | `true` | Snapshots keep the stack tags for identification |
| `MultiAZ` | `false` | Single Availability Zone — a failure needs a restore, not an automatic failover |
| `AllocatedStorage` | `20` GB gp3 | Backup storage is included up to the database size |

Recovery targets from the PRD:

- **RTO (recovery time):** 4 hours
- **RPO (acceptable data loss):** 24 hours

## Status

| Item | Status |
|---|---|
| Automated backups configured in the template | **Yes** |
| Backups verified on the live RDS instance | **Yes** — checked 3 Dec 2026: automated backups *Enabled (7 days)*, backup window 10:05–10:35 UTC, daily automated snapshots for 1, 2 and 3 Dec, plus manual snapshots before each migration |
| Restore executed and timed | **Yes** — 3 Dec 2026, about 10.5 minutes (record below) |
| Restore evidence attached to the handoff | **Yes** — record below, plus an RDS console screenshot taken during the drill |

A configured backup is not a tested backup. The drill below is the gate.

## Restore drill

Run this once against production, in a quiet period. The restore goes to a **new** instance and
never touches the live database.

1. **Record the baseline.** Note the live database identifier, current time, and row counts from
   `npm run check:db` (with the production `RDS_*` values). Save the output.
2. **Choose a restore point.** In RDS → **Maintenance & backups** → **Automated backups**, choose
   the latest snapshot, or use **Restore to point in time** and pick a timestamp a few minutes ago.
3. **Restore to a new instance.** Name it `srca-intex-restore-drill-YYYYMMDD`. Keep it private and
   in the same VPC. Do not reuse the production identifier.
4. **Wait for Available.** Record the start and finish time (this is the observed restore time).
5. **Check the data.** Point a local terminal at the restored host and run:
   `RDS_HOSTNAME=<restored> RDS_USERNAME=<master> RDS_PASSWORD=<...> npm run check:db`
   Confirm the tables, views, at least one active admin, and the lookup rows.
6. **Compare counts.** Compare contact, inquiry, field entry, photo and audit-log counts with the
   baseline. Small differences are expected only for rows written after the restore point.
7. **Verify the app can use it.** Optionally start a local copy with the restored host and open
   `/`, `/impact` and `/admin/login`. Do **not** send email or write data.
8. **Record the result** in the table below and attach the command output.
9. **Delete the drill instance** once the evidence is saved (it is billable).

## Restore drill record

| Field | Value |
|---|---|
| Date and operator | 3 Dec 2026, Jason Marks (from AWS CloudShell, `us-east-1`) |
| Source database / snapshot | `srca-intex-production`, point-in-time restore (`restore-db-instance-to-point-in-time --use-latest-restorable-time`) |
| Restore point (UTC) | 2026-12-03 19:32:01 (RDS event: "Restored from DB instance srca-intex-production to 2026-12-03 19:32:01") |
| Target instance | `srca-intex-restore-drill-20261203`: db.t4g.micro, PostgreSQL 17.12, 20 GB, encrypted, **not publicly accessible**, same DB subnet group and security group as production, database `srca` |
| Restore started / finished | 19:37:12 UTC / 19:47:36 UTC (status *Available*) |
| Observed restore time | **About 10.5 minutes**, well inside the 4-hour RTO. Data loss window: about 5 minutes before the restore started, inside the 24-hour RPO |
| Row counts matched? | **Not compared.** The VPC has no NAT gateway or VPC endpoints, so no shell could reach the private database and fetch its credentials at the same time. A temporary in-VPC Lambda was considered and skipped |
| `check:db` result | Not run (same network reason) |
| App smoke check | Not run (the live app was not pointed at the drill copy) |
| Issues found | None with the restore itself. The production app servers have no SSM agent access, so there is no easy in-VPC shell for data checks |
| Follow-up actions | For the next drill, run `npm run check:db` against the restored host from an in-VPC shell (for example, add SSM access to the Beanstalk instances) and compare row counts |
| Evidence attached | Yes: this record, the RDS events above and an RDS console screenshot showing both instances *Available* |
| Clean-up | Drill instance deleted at the end of the drill (`--skip-final-snapshot --delete-automated-backups`); nothing left running |

## Limitations and recommendations

- **Single-AZ database.** A zone failure needs a manual restore; the 4-hour RTO assumes the team is available.
  Moving to Multi-AZ roughly doubles the database line in [running-costs.md](running-costs.md).
- **Seven-day window.** A problem discovered after seven days cannot be restored from automated backups.
  Take a manual snapshot before major migrations or handoff changes.
- **No cross-region copy.** A regional AWS outage would need a separate copy. Consider a cross-region
  snapshot copy if SRCA's continuity requirements grow.
- **Backups contain personal data.** Restored instances must stay private, be used only for the drill,
  and be deleted afterwards. Do not copy a production snapshot to a laptop.
- **Test after every schema migration** that changes how data is written, and at least once a year.

Restore procedure in the operator runbook: [runbook.md](runbook.md#5-restore-the-database).
