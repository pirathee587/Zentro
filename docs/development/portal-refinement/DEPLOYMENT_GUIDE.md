# SwiftDrop release verification and rollout

Release readiness is pending. The baseline CI runs Node 22 install, tests, lint, TypeScript and build, plus Java 21 Maven verify with Docker. Image security validates production Compose and tests and scans release images. Relevant pushes to main start the production release path, with GHCR publication and a VM pull deployment behind configured environment gates. Azure OIDC authentication is a separate manual smoke test. Frontend deployment through the manual production workflow has its own environment.

Before approving a release, record the actual migrations and activation order, Kafka topic and consumer requirements, private storage requirements and runtime variable names. Validate fresh and representative upgrade schemas in isolation. Review currently inactive production workers before enabling them. Preserve existing image digests and prior frontend release identifiers for rollback. Any additive schema changes should be evaluated for compatibility with those prior images before rollout. Never place runtime credentials in browser builds or compose archives.

No production changes from this work have been executed.


## Photo review migration

S3 V10 adds nullable evidence columns to `dispatch.proof_revision` and leaves the immutable-history trigger intact. V9 already replaces the V8 reviewer check. Apply V10 through the approved schema process after validating the target migration lineage, before rolling out the S3 code that reads the new columns. Existing revisions have no new values and continue to display the original proof evidence. Keep the application Flyway setting and worker flags at their approved production values. Rolling back the image can leave the additive columns in place, but the previous image must not run a legacy worker with new photo reviews present. Verify the signed preview and a complete rejected-and-corrected synthetic delivery in an isolated environment before authorizing activation.

## Courier earnings migration and notifications

Apply S3 V11 after V10. V11 creates the rate, earnings and payout tables without backfilling. Earned amounts belong to the approved revision's courier. A confirmed delivery without a rate remains awaiting rate until the first dispatcher rate is set. Future rate changes apply prospectively. The earnings service records manual payments only.

Before enabling earnings notifications, provision the `notification.earnings` Kafka topic and roll out the S5 inbox consumer that understands it. Earnings and payout events are written with the S3 transactions and use the existing outbox and inbox deduplication. An image rollback should leave the additive schema in place. Reconcile manual payouts before replaying any interrupted operational step.


## Merchant endpoint verification

Apply S5 V9 before rolling out the S5 code that reads endpoint verification. The migration adds fields to each merchant subscription and defaults historical endpoints to unverified. Rollback can leave the columns in place. Confirm the effective S5 webhook flag, broker configuration, outbox publishing and encryption key provisioning before enabling delivery. The verification action will only send when webhook delivery is enabled. Use a controlled HTTPS receiver to verify TLS, signing, retry handling and recorded history.
