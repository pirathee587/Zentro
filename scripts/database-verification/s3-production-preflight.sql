\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';

-- Supavisor logins may append the project reference to a database role name.
-- Prefer an exact catalog match. A role that cannot be resolved fails closed.
SELECT COALESCE(
         (SELECT rolname FROM pg_roles WHERE rolname = :'app_login'),
         (SELECT rolname FROM pg_roles
          WHERE ends_with(:'app_login', substring(:'pooler_login' from '\.[^.]+$'))
            AND rolname = regexp_replace(:'app_login', '\.[^.]+$', ''))
       ) AS app_role,
       current_user AS migration_role
\gset

SELECT current_database() AS database_name, current_setting('transaction_read_only') AS read_only,
       :'app_role' AS dispatch_application_role, :'migration_role' AS tested_migration_role;

SELECT installed_rank, version, script, checksum, success
FROM dispatch.flyway_schema_history ORDER BY installed_rank;

WITH expected(version, script, checksum) AS (VALUES
  ('1', 'V1__dispatch_assignments.sql', -1504113838),
  ('2', 'V2__proof_of_delivery.sql', 1235203135),
  ('3', 'V3__proof_propagation_metadata.sql', 1269114452),
  ('4', 'V4__assignment_lifecycle_audit_outbox.sql', -1099548163),
  ('5', 'V5__assignment_acceptance_and_status.sql', 1530139319),
  ('6', 'V6__assignment_acceptance_and_status.sql', 1530139319),
  ('7', 'V7__ensure_assignment_coordination.sql', -1671723245),
  ('8', 'V8__pod_review_and_private_photo_metadata.sql', 2125172075)
), live AS (
  SELECT version, script, checksum FROM dispatch.flyway_schema_history
  WHERE version IS NOT NULL AND success AND type = 'SQL'
)
SELECT NOT EXISTS ((SELECT * FROM expected EXCEPT ALL SELECT * FROM live)
                   UNION ALL (SELECT * FROM live EXCEPT ALL SELECT * FROM expected))
       AND NOT EXISTS (SELECT FROM dispatch.flyway_schema_history
                       WHERE NOT success OR (version IS NOT NULL AND type <> 'SQL'))
       AS historical_v1_v8_exact_match;

SELECT to_regclass('dispatch.flyway_schema_history_v9') IS NULL AS new_history_absent,
       to_regclass('dispatch.courier_earning_rate') IS NULL
       AND to_regclass('dispatch.courier_earning') IS NULL
       AND to_regclass('dispatch.courier_payout') IS NULL AS v11_tables_absent,
       NOT EXISTS (SELECT FROM information_schema.columns
                   WHERE table_schema = 'dispatch' AND table_name = 'proof_revision'
                     AND column_name IN ('recipient_name', 'notes', 'proof_reference',
                                         'courier_user_id', 'courier_profile_id')) AS v10_columns_absent,
       NOT EXISTS (SELECT FROM pg_trigger WHERE tgname IN ('trg_assignment_inbox', 'trg_review_inbox')
                   AND tgrelid IN ('dispatch.assignment_audit'::regclass,
                                   'dispatch.proof_review'::regclass)) AS v9_triggers_absent,
       NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'dispatch.proof_review'::regclass
                   AND conname = 'ck_review_decision_reviewer') AS v9_reviewer_constraint_absent,
       to_regprocedure('dispatch.inbox_assignment_event()') IS NULL
       AND to_regprocedure('dispatch.inbox_review_event()') IS NULL
       AND to_regprocedure('dispatch.inbox_earnings_event()') IS NULL AS v9_v11_functions_absent;

SELECT count(*) AS v9_reviewer_constraint_violations
FROM dispatch.proof_review
WHERE (decision IN ('APPROVED', 'REJECTED', 'COMPLETION_PENDING', 'COMPLETED',
                    'COMPLETION_FAILED', 'BLOCKED'))
      IS DISTINCT FROM (reviewed_by_subject IS NOT NULL AND reviewed_at IS NOT NULL);

SELECT count(*) FILTER (WHERE completion_state = 'PENDING') AS pending_proofs,
       count(*) FILTER (WHERE completion_state = 'PENDING' AND lease_token IS NOT NULL
                         AND next_attempt_at > now()) AS active_proof_leases
FROM dispatch.proof_of_delivery;

SELECT count(*) FILTER (WHERE decision = 'COMPLETION_PENDING') AS pending_reviews,
       count(*) FILTER (WHERE decision = 'COMPLETION_PROCESSING') AS processing_reviews
FROM dispatch.proof_review;

SELECT count(*) FILTER (WHERE state = 'UPLOADING'
                         AND created_at > now() - interval '5 minutes') AS recent_uploads,
       count(*) FILTER (WHERE state = 'UPLOADED') AS uploaded_not_finalized
FROM dispatch.proof_upload_stage;

SELECT count(*) FILTER (WHERE published_at IS NULL) AS unpublished,
       count(*) FILTER (WHERE published_at IS NULL
                         AND (next_attempt_at IS NULL OR next_attempt_at <= now())) AS due_now
FROM dispatch.outbox_event;

SELECT pg_get_userbyid(nspowner) AS schema_owner, nspacl AS schema_grants,
       has_schema_privilege(:'app_role', oid, 'USAGE') AS app_schema_usage,
       has_schema_privilege(:'migration_role', oid, 'CREATE') AS migration_schema_create
FROM pg_namespace WHERE nspname = 'dispatch';

SELECT relname, pg_get_userbyid(relowner) AS owner, relacl AS explicit_grants,
       pg_has_role(:'migration_role', relowner, 'USAGE') AS migration_inherits_owner,
       has_table_privilege(:'app_role', c.oid, 'SELECT') AS app_select,
       has_table_privilege(:'app_role', c.oid, 'INSERT') AS app_insert,
       has_table_privilege(:'app_role', c.oid, 'UPDATE') AS app_update
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'dispatch' AND c.relkind IN ('r', 'p') ORDER BY relname;

SELECT pg_get_userbyid(defaclrole) AS creator, defaclobjtype AS object_type,
       defaclnamespace = 0 AS global_defaults, defaclacl AS default_grants
FROM pg_default_acl
WHERE pg_get_userbyid(defaclrole) = :'migration_role'
  AND (defaclnamespace = 0 OR defaclnamespace = 'dispatch'::regnamespace)
ORDER BY global_defaults, object_type;

ROLLBACK;
