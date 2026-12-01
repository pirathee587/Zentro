# SwiftDrop release verification and rollout

Release readiness is pending. The baseline CI runs Node 22 install, tests, lint, TypeScript and build, plus Java 21 Maven verify with Docker. Image security validates production Compose and tests and scans release images. Relevant pushes to main start the production release path, with GHCR publication and a VM pull deployment behind configured environment gates. Azure OIDC authentication is a separate manual smoke test. Frontend deployment through the manual production workflow has its own environment.

Before approving a release, review currently inactive workers, validate representative schema upgrades in isolation, and record the prior image digests and frontend release identifiers. Keep runtime credentials in the server-side secret store.

No production changes from this work have been executed.


## Photo review migration

S3 V10 adds nullable evidence columns to `dispatch.proof_revision` and leaves the immutable-history trigger intact. V9 already replaces the V8 reviewer check. Apply V10 through the approved schema process after validating the target migration lineage, before rolling out the S3 code that reads the new columns. Existing revisions have no new values and continue to display the original proof evidence. Keep the application Flyway setting and worker flags at their approved production values. Rolling back the image can leave the additive columns in place, but the previous image must not run a legacy worker with new photo reviews present. Verify the signed preview and a complete rejected-and-corrected synthetic delivery in an isolated environment before authorizing activation.

## Courier earnings migration and notifications

Apply S3 V11 after V10. V11 creates the rate, earnings and payout tables without backfilling. Earned amounts belong to the approved revision's courier. A confirmed delivery without a rate remains awaiting rate until the first dispatcher rate is set. Future rate changes apply prospectively. The earnings service records manual payments only.

Before enabling earnings notifications, provision the `notification.earnings` Kafka topic and roll out the S5 inbox consumer that understands it. Earnings and payout events are written with the S3 transactions and use the existing outbox and inbox deduplication. An image rollback should leave the additive schema in place. Reconcile manual payouts before replaying any interrupted operational step.


## Merchant endpoint verification

Apply S5 V9 before rolling out the S5 code that reads endpoint verification. The migration adds fields to each merchant subscription and defaults historical endpoints to unverified. Rollback can leave the columns in place. Confirm the effective S5 webhook flag, broker configuration, outbox publishing and encryption key provisioning before enabling delivery. The verification action will only send when webhook delivery is enabled. Use a controlled HTTPS receiver to verify TLS, signing, retry handling and recorded history.

## Runtime dependencies

| Component | Required production configuration |
| --- | --- |
| Parcel/Pricing (S2) | `OUTBOX_PUBLISHER_ENABLED=true` to publish `parcel.created`, `parcel.status.updated` and `notification.parcel`. |
| Dispatch/Courier (S3) | `OUTBOX_ENABLED=true` for assignment, proof and earnings notifications. Set the private `POD_STORAGE_URL`, `POD_STORAGE_BUCKET` and server-only `POD_STORAGE_SERVICE_KEY`. Provision `POD_CLIENT_ID` and `POD_CLIENT_SECRET` with the required service permissions. Production Compose supplies `POD_TOKEN_URI`. |
| Tracking/Reporting (S4) | `KAFKA_CONSUMER_ENABLED=true` for tracking projections. Use the approved Tracking service credentials for S2 gRPC. Deploy S2 before S4 to use batched Courier status reads. Older S2 supports the individual-read fallback. |
| Notification/Integration (S5) | `WEBHOOKS_ENABLED=true` for merchant delivery, `INBOX_CONSUMER_ENABLED=true` for in-app notices, and `NOTIFICATIONS_CONSUMER_ENABLED=true` where parcel email is approved. Keep `WEBHOOKS_ALLOW_INSECURE_LOCAL=false`. Maintain the existing `WEBHOOK_SECRET_KEY`; an unplanned key change can make stored endpoint credentials unreadable. |
| Kafka | Production Compose uses `kafka:9092` and disables broker auto-creation. Its topic provisioner creates the parcel, notification and assignment topics including `notification.earnings`. Confirm the expected three partitions and current consumers before activation. |

### Minimal read-only production verification

1. Have the release operator report the deployed image digests and the effective Boolean flags above from the running containers. Report whether required values exist and whether their destinations match the approved inventory. Omit signing keys, service credentials, tokens, connection strings and the complete environment.
2. On the approved broker, describe the required topics and the S4 tracking, S5 inbox and S5 webhook consumer groups. Record partition counts, group presence and lag. Review sanitized consumer errors around a known synthetic event. Keep consumer offsets and topic data intact.
3. In the Supabase dashboard, confirm the configured bucket is private and inspect the effective Storage policies for unauthenticated users, ordinary authenticated users and the server-side identity. Confirm the application identity can upload and sign objects in that bucket using a separate isolated project. Inspect only metadata and policies in the production project. The Cloudflare frontend policy allows HTTPS images on `*.supabase.co`. Confirm that the signed preview hostname matches this policy and inspect the active response headers if a custom storage hostname is configured.
4. Verify the effective `POD_WORKER_ENABLED` value with the release operator. Keep its approved state until the operator reviews eligible legacy proof records and confirms the current worker excludes photo-review candidates. Never use the historically blocked delivery as a smoke test.

The repository establishes configuration compatibility, passes local Trivy (`aquasec/trivy@sha256:029e990b328d149bf0a9ffe355919041e1f86192db2df47e217f8a36dd42ceac`) HIGH/CRITICAL vulnerability checks across all nine built release images (including the `backend/pom.xml` `httpcore5`/`httpcore5-h2` `5.4.3` security pin for `notification-integration-service`), and passes isolated browser/API acceptance tests. GitHub Actions Ubuntu CI still needs to execute `test-infrastructure-image.sh keycloak`, `test-release-artifact-flow.sh`, and `test-deploy-agent.sh` alongside effective production verification (Azure S5 flags, Kafka topics/consumer groups, private Supabase Storage policies/signed preview, and Google federation) by an authorized operator.
