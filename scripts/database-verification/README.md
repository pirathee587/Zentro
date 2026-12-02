# Five database recovery drill

## Production migration readiness

Use the offline inventory to prepare the DBA review. It verifies the owner-approved
historical S3 V1–V7 manifest and SQL files, reads the requested release's SQL directly
from Git, and prints filenames, SHA-256 hashes and Flyway checksums. It opens no database
connection and writes no files. From the repository root in PowerShell:

```powershell
python scripts/database-verification/production-migration-inventory.py `
  --historical-backup (Join-Path $env:LOCALAPPDATA 'ZentroBackups/s3-deployment-preflight') `
  --release (git rev-parse main)
```

The approved DBA can collect live history separately using their read-only PostgreSQL
service profile. Replace the profile name and `history_schema` for each service.
Use `identity` for S1, `pricing` for S2, `dispatch` for S3, `tracking` for S4 and
`notification` for S5.

```bash
psql -X 'service=approved-readonly-s2' -v history_schema=pricing \
  -f scripts/database-verification/production-migration-history.sql
```

Compare each applied row's script and checksum with the inventory. Record missing
versions, failed rows and unexpected entries separately. Treat a history mismatch as
a release blocker until the DBA resolves the lineage. For `636b8fa621df`, check S1
through V9, S2 through V11, S3 through V11, S4 through V3 and S5 through V9. The private S1 V10
unique-email migration is a separate change.

For S3, retain the historical V5. The inventory reports both the standard V8 Flyway
checksum and the separately documented value recorded in production. The V7 runner
in the private backup accepts only its original V1–V7 bundle. Keep application
Flyway disabled. See the
[S3 lineage notes](../../docs/development/s3-flyway-safety.md) and
[notification migration notes](../../docs/events/role-based-notifications.md#prepared-migrations-and-activation-requirements).

The locally recoverable V8 SQL is Git blob `cedb270aa5ed109b8b9c1961a06c65cbb80ac03c`.
Its full-file CRC32 is `2125172075`, but standard Flyway resolves it as
`1645854167`. The full-file match identifies likely source bytes and does not
establish Flyway compatibility. The local V7 runner could not have applied V8;
it verifies the original seven-file manifest and caps migration at V7. The V8
execution record and runner were unavailable. The recorded checksum is consistent
with an external process that hashed the raw SQL, but does not identify that process.

### S3 forward-only history proposal

The operator confirmed production V1–V8 are successful and match the historical
inventory, including the recorded V8 checksum `2125172075`. V9–V11 are pending.
The sanitized production schema rehearsal passed on PostgreSQL 17.12 with
Flyway 11.7.2. The comparison against historical V1–V7 plus release V8 found only
equivalent text casts in 11 CHECK constraints and one partial index. The existing
history was unchanged, including V5 and V8. The new history held baseline V8 and
successful V9–V11 (`1443512182`, `1184101895`, `-1510832890`). The V9 reviewer
constraint and event triggers, V10 proof revision columns, and V11 earnings and
payout tables were verified. The private export and evidence remain outside Git.

DBA sign-off remains required for production schema equivalence, ownership and
grants, live data compatibility, backup recovery, and the new history table.
The schema-only rehearsal did not test live rows. In particular, the DBA should
confirm a read-only count of rows violating the new V9 reviewer constraint is
zero. A nonzero result requires a separately approved remediation decision:

```sql
BEGIN READ ONLY;
SELECT count(*) AS violating_review_rows
FROM dispatch.proof_review
WHERE (decision IN ('APPROVED','REJECTED','COMPLETION_PENDING','COMPLETED',
                    'COMPLETION_FAILED','BLOCKED'))
      IS DISTINCT FROM (reviewed_by_subject IS NOT NULL AND reviewed_at IS NOT NULL);
ROLLBACK;
```

**Requires DBA review and explicit execution approval.** Establish the live schema
as V8 independently of the checksum. Obtain an owner-approved sanitized post-V8
restore and a recoverable backup. Compare the live schema definitions with a fresh
reconstruction from the historical V1–V7 artifact and release V8 SQL. Review all
differences in constraints, indexes, triggers, functions, ownership and grants,
including ambiguities in V8 data invariants. Record the migration history and
confirm V1–V8 are successful, with the known V5/V8 values and no V9+ objects or
history from a partial attempt. Stop on unexplained drift or missing evidence.

After the DBA confirms equivalence, freeze `dispatch.flyway_schema_history` and
create a separate Flyway history with an explicit V8 baseline. The baseline is a
new marker acknowledging the verified V8 state. Flyway uses standard checksums to
validate V9 and later. Preserve the old table in place and retain a protected export
of its full rows before and after. Use the same new table name for future S3 migrations
and retain all files from V9 onward. Keep runtime Flyway disabled. See [Flyway baseline
behavior](https://documentation.red-gate.com/flyway/reference/commands/baseline).

Courier proof-detail and Earnings deployment is blocked until this separately
approved S3 V9–V11 migration is executed and verified. Neither the production
workflow nor application startup applies it. Do not approve the backend release
while the migration approval or any post-migration check is pending.

Use this candidate on the sanitized isolated restore before seeking production
approval. Supply the approved Flyway 11.7.2 connection profile and a directory
containing **only** the three release S3 migrations V9–V11, verified against the
inventory SHA-256 values. Use the same approved database for every step and a single
DBA migration window. Confirm `dispatch.flyway_schema_history_v9` is absent before
the first baseline. If it already exists, inspect both histories and review any
partial execution separately before proceeding.

```bash
s3_flyway=(flyway "-configFiles=$S3_APPROVED_FLYWAY_CONF"
  "-locations=filesystem:$S3_REVIEWED_V9_V11" -schemas=dispatch -defaultSchema=dispatch
  -table=flyway_schema_history_v9 -baselineVersion=8 -target=11
  -createSchemas=false -validateOnMigrate=true -baselineOnMigrate=false
  -outOfOrder=false -cleanDisabled=true)
"${s3_flyway[@]}" baseline && "${s3_flyway[@]}" info
# Review the V8 baseline and verify the pending set is exactly V9, V10 and V11.
"${s3_flyway[@]}" migrate && "${s3_flyway[@]}" validate
```

Compare the complete legacy history exports for equality, verify V9–V11 and checksums
in `dispatch.flyway_schema_history_v9`, and confirm the V9 reviewer constraint and
event triggers, V10 proof revision columns, and V11 earnings and payout tables.
If migration stops partway, retain the applied schema and both histories and have
the DBA reconcile the exact applied prefix before resuming. Keep the application
release paused until both the restore rehearsal and production migration are verified.

An isolated PostgreSQL 17 rehearsal with Flyway 11.7.2 applied historical V1–V7
and release V8 to the original history. The separate history then successfully
baselined at V8, applied V9–V11, and passed Flyway validation. The full legacy
history rows matched before and after, including the historical V5 row. The
synthetic V8 row had the standard Flyway checksum. The rehearsal demonstrates the
separation of histories. It does not establish that the live schema matches V8.

### S5 V9 operator procedure

**Production S5 verification is complete.** The operator confirmed successful
V1–V9 history and matching checksums, plus the V9 columns, defaults and validated
constraints. Skip the execution procedure below for production. Keep webhooks
disabled.

For release `636b8fa621dfbdfe9af0d6f0b50242a815723e86`, the inventory expects
`V9__webhook_endpoint_verification.sql` with Flyway checksum `1366071320`.
Before approval, compare read-only `notification.flyway_schema_history` against
the inventory, confirm a recoverable backup, and rehearse on an isolated restore.
Proceed only when V1–V8 match and V9 is the only pending migration. If V9 is
already successful with the expected checksum, skip migration.

After the owner authorizes execution, use a protected DBA connection profile
for the approved S5 database and an absolute path to the S5 migration directory
from that exact release. Use the approved Flyway PostgreSQL distribution for S5.

```bash
s5_flyway=(flyway "-configFiles=$S5_APPROVED_FLYWAY_CONF"
  "-locations=filesystem:$S5_REVIEWED_MIGRATIONS"
  -schemas=notification -defaultSchema=notification -target=9
  -createSchemas=false -validateOnMigrate=true -baselineOnMigrate=false
  -outOfOrder=false -cleanDisabled=true)
"${s5_flyway[@]}" info
# Stop unless the target database and migration state match the approved preflight.
"${s5_flyway[@]}" migrate && "${s5_flyway[@]}" validate
```

Recheck that V9 succeeded with checksum `1366071320`. Confirm the three
verification columns on `notification.webhook_subscription` and `actor_role`
on `notification.webhook_delivery_replay`. Existing subscriptions default to
`UNVERIFIED`. Keep application Flyway disabled and keep webhook activation under
its separate approval.

The isolated PostgreSQL 17 rehearsal also applied S5 V1–V8, upgraded to V9,
validated the history and confirmed checksum `1366071320`.

### Coordinated backend release gate

**Hold production approval pending DBA sign-off.** GitHub `main` advanced to
`20f7c4fe152f1d37eb2ea66a5125106ef7b752b2` in PR #428. The GitHub comparison shows
no migration file changes from the rehearsed release. PR #428 adds explicit S5
webhook and parcel-notification enablement to the repository Compose. Keep the
reviewed staged VM Compose as the release configuration if the owner approves that
intentional difference. Do not replace it with the repository version containing
those overrides. Check the resolved flags privately before approval. Automatic
Production release run `46726754488` failed the image security gate on the pinned
Kafka image. Its Alpine `libcrypto3`, `libssl3`, and `openssl` were at `3.5.9-r1`
and flagged HIGH for `CVE-2026-124709` (fixed in `3.5.9-r2`). The other eight image
reports had no HIGH or CRITICAL findings. Publication and VM release were skipped.
The Kafka candidate now requires the fixed package floor. A local candidate with
`3.5.10-r0` passed the Kafka fixture and the same pinned Trivy HIGH/CRITICAL gate.
The release pin still needs a separately approved patched broker image and on-disk broker cutover;
the application release must retain the existing Kafka image-change guard and
environment approvals.

Collect one read-only S3 preflight from Windows PowerShell. The script resolves
the application role from the running Dispatch configuration and reports the
effective PostgreSQL role behind the verified pooler login. The DBA must confirm
that this is the intended migration role, or review the grants for their separate
role. Enter the password only at the PostgreSQL prompt.

```powershell
$poolerHost = Read-Host 'Approved Supabase Session pooler host'
$poolerUser = Read-Host 'Approved Supabase Session pooler login'
.\scripts\database-verification\Invoke-S3ProductionPreflight.ps1 -PoolerHost $poolerHost -PoolerUser $poolerUser
```

Compare history with the inventory and require zero V9 reviewer-constraint
violations and no evidence of a partial migration. The DBA must confirm that the
proposed migration role can alter and create the required objects and the Dispatch
role will have the needed privileges on new tables, including through approved
default grants where applicable. Confirm a backup or PITR recovery point exists
and is restorable. Record only backup reference/time and the operator's recovery
confirmation. Check the job and outbox counts in the planned migration window.
Stop on in-flight work or if historical work could be picked up. Provide the DBA
with one approval covering the target, backup, data checks, migration window,
separate history, preservation of legacy history and planned post-migration checks.

If a separately approved on-demand backup is required, use the same approved
pooler settings and the actual Dispatch role from the preflight report:

```powershell
$role = Read-Host 'Dispatch application role from the preflight'
.\scripts\database-verification\Backup-S3Production.ps1 -PoolerHost $poolerHost -PoolerUser $poolerUser -DispatchRole $role
```

Keep the backup, validation reports and database passwords outside Git.

- [x] Gateway provisioning. The production operator verified the
  `zentro-gateway-service` client credentials and claims, staged the matching
  secret in `release.env`, and validated the target Compose candidate.
- [x] Production Compose staging. The operator staged target SHA-256
  `3d0e0e5284d7f49b53be64f708bb85d9c8e0583291b8a2af55db1e7d126f404d`
  without restarting containers. The operator keeps the protected rollback path
  in the private deployment record. The reviewed baseline SHA-256 is
  `520624bce5b62c76396077bc8657e40df5d7e176ace232fbd7ede4840ad3248d`.

1. The operator confirmed the required live S1, S2, and S4 migration versions,
   including S2 V11 (`-1228009360`) and S4 V3 (`-1416279098`). The remaining
   database gates are DBA sign-off on the passing S3 sanitized V8 rehearsal,
   live data compatibility and approval of the separate history. Verify S3 V9–V11 in the new history
   after separately approved execution. S5 V1–V9 checksums and the V9 schema
   are confirmed. No S5 migration is required for this release.
2. Keep live Storage credentials, worker flags and the S5 webhook encryption key
   as approved. The operator confirmed Kafka healthy, the existing parcel,
   delivery, assignment and proof topics present, and tracking and inbox groups
   active with zero lag. `notification.earnings` is missing and the default
   `merchant-webhooks` group was absent. Use the focused checks below.
   Confirm app Flyway remains off. The S2 unpublished outbox count was zero.
   Before rollout, check S3 unpublished outbox rows without inspecting payloads,
   pending legacy proof jobs,
   active leases and reviews in `COMPLETION_PROCESSING`. Stop for DBA/operator review
   if any historical rows could be processed by the preserved settings. Perform no
   replay, offset reset, queue drain or worker activation under this release.
3. Only after separately approved S3 V9–V11 has succeeded with the expected new
   history, and after the approved Kafka cutover and pin update, use the verified
   release SHA with both reviewer gates and keep frontend deployment off. Run `46726754488`
   has no eligible publication manifest. For a manual release that can reuse its
   manifest on a deployment retry, use a successful same-SHA publication-only run
   followed by a deploy-only run with its `publication_run_id`.
4. After rollout, verify the VM attests to the published digests and passes health
   checks. Use a fresh approved synthetic parcel for a POD photo upload and private
   dispatcher preview. Keep the known-good prior images and the working Storage
   settings available for application rollback. Preserve both schema histories.

#### Kafka topic initialization and webhook activation

- The installed VM deploy helper runs `kafka-topics` before starting candidate
  applications. The target Compose file creates `notification.earnings` with
  three partitions and replication factor one on `kafka:9092`. It supplies no
  topic-level overrides. Broker auto-creation is disabled and Compose configures
  48-hour and 128 MiB log retention limits. `--if-not-exists` leaves existing
  topic settings in place.
- The release agent reads the VM's staged Compose file and installed deploy
  helper. The GitHub workflow supplies the image manifest and does not stage
  those files. Before approval, check the VM files read-only:

  ```bash
  sudo grep -nF 'notification.earnings' /opt/zentro/infra/compose/production/compose.yml
  sudo grep -nF 'run --rm --no-deps kafka-topics' /opt/zentro/bin/deploy-app-images
  ```

  The helper command and staged target Compose are confirmed. The approved
  rollout creates the missing topic automatically. Describe the topic afterward
  to verify the partition and replication counts.
- The S5 listener and retry scheduler start only with `WEBHOOKS_ENABLED=true`,
  which defaults to `false` in both the old and target images. An absent default
  group is consistent with disabled delivery. Check the effective feature flag
  and `WEBHOOK_CONSUMER_GROUP` privately before attributing the absence. If enabled
  under the default group, check sanitized S5 listener startup and broker errors.
- Merchant activation requires S5 V9 on the target image, `WEBHOOKS_ENABLED=true`,
  the existing `WEBHOOK_SECRET_KEY` (Base64 encoding of 32 bytes),
  `WEBHOOKS_ALLOW_INSECURE_LOCAL=false`, and broker access to `parcel.created` and
  `parcel.status.updated` via `kafka:9092`. Preserve the approved consumer group
  and existing key. A group without committed offsets starts at `earliest` by
  default. Review retained events and queued webhook attempts before a separate
  activation approval. Keep existing settings for the backend release and leave
  offsets and historical records untouched.

## Disposable backup and restore

This procedure is for disposable, nonproduction PostgreSQL databases only. It
does not deploy services or alter application migrations. Each service owner
continues to own its Flyway migration tree.

Provide one connection URL per database through the environment variables
`S1_DB_URL` through `S5_DB_URL`. URLs must point to five distinct databases.
The script uses `pg_dump`/`pg_restore` and requires PostgreSQL client tools on
`PATH`. Use a dedicated restore target for every source; never restore over a
live database.

Run `scripts/database-verification/backup-restore.ps1 -BackupDirectory <path>
-RestoreTargets <s1>,<s2>,<s3>,<s4>,<s5>` from the repository root. The script
refuses missing URLs, duplicate source URLs, and existing backup files. Store
the resulting dump files and command output in access-controlled evidence
storage; do not commit database data or credentials. Run
`verify-restore.sql` against each restored database; it reports constraint
validation, indexes and continuity-table presence. Compare continuity row
counts captured before and after restore using the service-specific table
names. Do not treat table-presence output as row-count equality.

For each service, record source/restore row counts for representative business
tables, Flyway schema history, foreign-key and unique-constraint checks, and
outbox/dedup continuity where those tables exist. Record elapsed time and
recovery gaps. Validate cross-database denial with the service's normal
least-privilege role. This generic drill does not assert table names because
each service owns its schema.
