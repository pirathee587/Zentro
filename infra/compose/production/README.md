# Azure production preparation

The five local backend environment files use the shared transaction pooler on port 6543, database postgres, and sslmode=require. These are local configuration observations. Verify the live database names, role grants, project topology and migration history with the owner. Configure the production services with session endpoints on port 5432 after isolated tests. Retain the existing roles and credentials.

This project uses existing Supabase databases. Supply one protected env file for each of S1–S5 and Keycloak under the ignored secrets directory alongside compose.yml. Keep these files root-owned with mode 0600. Keep release.env separate from secrets, use image digests, and generate a stable Kafka cluster ID for the VM. Prepare writable Kafka and Caddy data directories on the managed OS disk with the appropriate image ownership. Keep the existing Keycloak theme path when staging the repository layout.

Each S1–S5 file requires DB_URL, DB_USER and DB_PASSWORD. Use the existing approved database and role for each service. Use JDBC with sslmode=verify-full and sslrootcert=/run/supabase/root.crt, mount the CA downloaded from Supabase Database Settings, and avoid conflicting JDBC TLS options. Make the public CA files root-owned and readable by the application UIDs. If services use different project CAs, mount a verified CA bundle. Confirm each pool endpoint with the owner. Prefer session pooling for IPv4 and JDBC prepared statements. Group the five application pools (up to 20 sessions in total) and Keycloak (up to 10) by actual Supabase project. Compare the resulting per-project and per-pooler totals, plus existing clients, against the dashboard connection limits. Confirm JWT_AUDIENCE matches zentro-api and set per-service SERVICE_CLIENT_ID and SERVICE_CLIENT_SECRET where used. The Gateway also needs the least-privilege `zentro-gateway-service` client secret in `GATEWAY_SERVICE_CLIENT_SECRET`; it uses that short-lived SERVICE token only for the scoped merchant API-key validation RPC. Provision this client with `infra/keycloak/service-clients.json` and the existing service-client provisioner; never store its secret in the repository. Supply APP_BASE_URL, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and SMTP_FROM to S1 as needed. S3 uses POD_CLIENT_ID, POD_CLIENT_SECRET, POD_STORAGE_URL, POD_STORAGE_BUCKET and POD_STORAGE_SERVICE_KEY. Compose supplies POD_TOKEN_URI. Set S5 WEBHOOK_SECRET_KEY and DEEPSEEK_API_KEY only when their features are enabled. Confirm outbox, consumer and worker flags in the repository configuration inventory. Confirm effective service settings against an isolated fixture.

For Keycloak use the existing KC_DB_URL, KC_DB_USERNAME and KC_DB_PASSWORD with certificate and hostname verification and the existing keycloak schema. Confirm the running Keycloak version and database changelog with the owner before using the image. Keycloak startup can change its schema and runtime state. Keep the existing instance serving until a single-instance cutover is approved. Use an administrator SSH tunnel for private administration, or the approved existing admin route.

For live compatibility use an owner-approved read-only account and transaction. Inspect current database, role grants, schema and Flyway history (version, checksum and success), and check TLS with pg_stat_ssl. Compare with the committed migrations and rehearse on an isolated restore. Keep application Flyway disabled on the live stack. Confirm Supabase backup plan, retention, PITR and restore permissions. Rehearse restoration to an isolated destination. Confirm a separate backup and recovery process for Storage assets, including proof photos.

Run configuration-only validation with docker compose --env-file release.env.example -f compose.yml config --quiet --no-env-resolution. Use disposable env files, certificates and database fixtures for runtime validation. Verify readiness probes, Kafka topics and event flow before enabling business traffic. Test Caddy public routes, OIDC, CORS, SSE and Worker deep links.

## GitHub, Azure and Cloudflare

The confirmed Worker origin is `https://zentro.jeyakumaranpiratheepan120.workers.dev`. Compose sets Gateway `CORS_ALLOWED_ORIGINS` and S1 `APP_BASE_URL` from `FRONTEND_ORIGIN`. The `keycloak-client-origins.json.template` fragment uses the same origin for Web Origins and the exact `/callback` and `/silent-callback` sign-in URLs. After separate approval, substitute the origin and update these fields in the existing `zentro-web` client. Keep the client's other settings and attributes. The post-logout list includes the home URL, the home URL with the signed-out marker, and the `/login/*` entry scoped to the frontend host for account switching and dynamic login hints. Check logout against the deployed Keycloak version.

Protect the GitHub production environment with main-only deployments and required reviewers. Set AZURE_CLIENT_ID, AZURE_TENANT_ID, AZURE_SUBSCRIPTION_ID, AZURE_RESOURCE_GROUP (zentro-production-rg), AZURE_VM_NAME (zentro-production-vm), CLOUDFLARE_ACCOUNT_ID and FRONTEND_ORIGIN there. Store CLOUDFLARE_API_TOKEN there with Account Workers Scripts Edit on the target account. The workflow uses its built-in GITHUB_TOKEN with packages write for publishing and grants id-token write only for Azure login. The frontend inputs and Wrangler version are pinned in the workflow.

Bind the existing Entra federated credential to `repo:pirathee587@173920912/Zentro@1428763563:environment:production`. Scope VM read and Microsoft.Compute/virtualMachines/runCommand/action to zentro-production-vm and verify the Linux VM agent. Keep any private GHCR pull credential on the VM. Verify that zentro-production.indiasouthcentral.cloudapp.azure.com resolves to the VM's public IP. Permit inbound 80/443, restrict 22 to the administrator IP and verify outbound DNS, HTTPS and Supabase session port 5432. Keep the managed disk paths under /opt/zentro, including Kafka and Caddy state, with image-appropriate ownership.

Keep the current Cloudflare Workers Builds settings for the focused frontend fix. Its root is `frontend/zentro-web`, its production branch is `main`, and its commands are `npm run build` and `npx wrangler deploy`. Retry only after the reviewed frontend configuration reaches `main`. The Worker uses `wrangler.jsonc` and the `_headers` policy for its static assets and SPA routes. Same-origin framing permits the silent OIDC callback. Disconnect Workers Builds only as part of a separately approved cutover to GitHub Actions as the deployment controller.

The public issuer is https://zentro-production.indiasouthcentral.cloudapp.azure.com/auth/realms/zentro. The proxy preserves /auth. The service network uses http://keycloak:8080/auth for JWKS, token and private administration calls. Check the realm's stored frontend URL for an override of the public issuer. Keep the existing zentro-web public client, verify PKCE S256, and register the verified Worker origin's /callback and /silent-callback. Set the client's approved post-logout destinations for the Worker origin's home and login flows, including the query parameters sent by the app. If Google is enabled, update its authorized callback to https://zentro-production.indiasouthcentral.cloudapp.azure.com/auth/realms/zentro/broker/google/endpoint. Verify the discovery document, JWT audience, login, logout, preflight and SSE from a browser. Check that Keycloak admin and management paths return 404 through Caddy.

## Production release gates

Create main-only environments named `production-publication`, `production` and `production-frontend`. Require independent reviewers, prevent self-review and disable administrator bypass on each. Keep Azure settings in `production`; configure `CLOUDFLARE_ACCOUNT_ID`, `FRONTEND_ORIGIN` and the existing `CLOUDFLARE_API_TOKEN` secret in `production-frontend`. Set the repository variable `RELEASE_TRIVY_IMAGE` to an approved digest-pinned `aquasec/trivy@sha256:?` reference.

Record the approved full main commit in `production-publication` variable `AUTHORIZED_RELEASE_SHA` only after reviewing CI and scan results, environment protection, OIDC, VM-scoped role, Supabase compatibility and recovery evidence. Keep `AZURE_DEPLOYMENT_AUTHORIZED` unset in `production` until administrators confirm the VM-scoped role and the owner approves cutover. Keep `WORKERS_ACTIONS_ENABLED` unset in `production-frontend` until the frontend cutover and deployment controller have been separately approved. The existing Git integration can publish on pushes to main even if the Actions frontend flag is false.

## VM inventory and rollback

Stage `compose.yml`, `Caddyfile`, `release.env` and the six `secrets/*.env` files under `/opt/zentro/infra/compose/production`. Install `deploy-app-images.sh` and `check-tracking-sse.sh` as `/opt/zentro/bin/deploy-app-images` and `/opt/zentro/bin/check-tracking-sse` with owner root and mode 0750. Use root ownership and mode 0600 for release.env and service secret files. Stage the Keycloak theme, CA files and persistent Kafka and Caddy data paths referenced by Compose. Authenticate Docker on the VM for read access to private GHCR images using the approved credential.

The SSE check requires a production-owner-approved tracking fixture and a root-owned mode-0750 executable at `/opt/zentro/bin/tracking-probe-token` that returns a fresh access token authorized to read that fixture. Put the tracking reference alone in the root-owned mode-0600 file `/opt/zentro/secrets/tracking-probe.env`. Configure the provider through the existing authorized identity and token mechanism. Provisioning the provider and fixture is part of the separately approved production setup.

Prepare healthy Keycloak and running Caddy before application rollout. The devops operator should verify the Kafka data directory and cluster identity before deployment. The deploy script starts the approved Kafka service if needed and initializes missing approved topics idempotently. Its capacity check requires 8 GiB of free space on the production and Docker filesystems and 12 GiB of total RAM. The VM needs Docker Compose, Bash, curl, jq and flock. Verify an existing release before seeding its `images.env`. Leave `images.env` absent for a first app deployment. The deployment creates it after successful health checks and saves the former verified manifest as `images.previous.env` on subsequent releases.

The production workflow publishes nine ordered digest-pinned entries: `GATEWAY_IMAGE`, `S1_IMAGE`–`S5_IMAGE`, `KAFKA_IMAGE`, `KEYCLOAK_IMAGE` and `CADDY_IMAGE`. The VM helper also accepts a six-entry application-only manifest for an already provisioned VM. The publication job uploads the full manifest as `production-image-manifest`. The VM script keeps the last healthy manifest during candidate startup and verification. On pull failure the running release stays in place. On startup or release-check failure the script restores and verifies the previous apps, or stops the first candidate when there is no previous release. Database and Storage recovery remain owner-controlled.

### Patched Kafka publication and data-preserving cutover

The existing `candidates/kafka.Dockerfile` supplies the patched Kafka 4.4.0 image. The **Patched Kafka candidate** workflow rebuilds that Dockerfile, runs the broker fixture and the pinned Trivy HIGH/CRITICAL gate, and uploads the exact tested image archive. Publication is a separate job, opt-in only, and waits for approval in the main-only `kafka-publication` environment. Configure that environment with an independent required reviewer, prevent self-review and disable bypass before using it. Do not use the published mutable candidate tag as a deployment reference: the workflow verifies its registry manifest and prints a `ghcr.io/.../kafka@sha256:...` pin.

Run a build and scan from `main`; review the uploaded reports before requesting publication:

```bash
gh workflow run kafka-candidate.yml --ref main -f publish=false
gh run list --workflow kafka-candidate.yml --limit 5
gh run watch RUN_ID --exit-status
gh run download RUN_ID --name patched-kafka-candidate --dir kafka-candidate-review
```

Only after reviewing the SBOM, vulnerability report, and successful fixture result, request the publication job. Its protected environment approval is the publication gate:

```bash
gh workflow run kafka-candidate.yml --ref main -f publish=true
gh run list --workflow kafka-candidate.yml --limit 5
gh run watch RUN_ID --exit-status
gh run download RUN_ID --name patched-kafka-publication --dir kafka-publication
cat kafka-publication/kafka.image
```

Copy that exact digest into `candidates/kafka.image` in a reviewed follow-up PR. S3 V9–V11 provide proof revisions and Earnings tables; application Flyway stays disabled and neither this workflow nor the application release runs migrations. Merchant webhook delivery is controlled only by `WEBHOOKS_ENABLED` in `secrets/s5.env` (unset means off); Compose never forces it. Enabling it requires the existing `WEBHOOK_SECRET_KEY` (never rotate it) and is a separate, approved change to that file. The S5 health gate uses `/actuator/health/readiness`, so a failing merchant endpoint (component `webhooks`) cannot fail or roll back a release.

Before any broker change, confirm the approved image was built from the same Kafka 4.4.0 release, record the current Kafka digest, cluster ID, topic names/configuration, committed consumer-group offsets, and each partition's latest end offset, and get an operator-approved maintenance window. Verify there are no Kafka clients outside the listed Compose services or stop them too. Stop if the Kafka data directory, cluster ID, migration state, backup recovery, or topic/group baseline is unclear. Do not reset offsets, delete/recreate topics, change retention, or replace the data directory as part of the forward cutover. The `kafka-get-offsets.sh` snapshots include internal topics; do not add `--exclude-internal-topics`.

On the VM, use the staged Compose/release files and a separately mounted, approved backup destination. Gracefully stop all producers/consumers, then the broker; archive the complete KRaft data directory while Kafka is stopped. Keep the archive outside the VM/data-disk failure domain, protect it with mode `0600`, and verify its checksum and readability before proceeding:

Run this and the following cutover commands from one root shell (`sudo -i`). Substitute the published digest and the approved off-host backup mount; do not proceed if that mount is unavailable.

```bash
cd /opt/zentro/infra/compose/production
set -euo pipefail
umask 077
backup_root=/mnt/approved-backups/zentro-kafka
new_kafka_image=ghcr.io/pirathee587/zentro/kafka@sha256:REPLACE_WITH_PUBLISHED_DIGEST
[[ "$new_kafka_image" =~ ^ghcr\.io/pirathee587/zentro/kafka@sha256:[a-f0-9]{64}$ ]]
mountpoint -q /mnt/approved-backups
install -d -m 0700 "$backup_root"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
compose=(docker compose --env-file release.env --env-file images.env -f compose.yml)
topic_state() {
  awk '/PartitionCount:/ {
    topic = partitions = replicas = configs = ""
    for (i = 1; i <= NF; i++) {
      if ($i == "Topic:") topic = $(i + 1)
      else if ($i == "PartitionCount:") partitions = $(i + 1)
      else if ($i == "ReplicationFactor:") replicas = $(i + 1)
      else if ($i == "Configs:") for (j = i + 1; j <= NF; j++) configs = configs $j
    }
    print topic "\t" partitions "\t" replicas "\t" configs
  }' "$1" | LC_ALL=C sort
}
group_offsets() {
  awk 'NR > 1 && NF >= 4 && $1 != "GROUP" && $2 != "TOPIC" && $4 ~ /^(-|[0-9]+)$/ {
    print $1 "\t" $2 "\t" $3 "\t" $4
  }' "$1" | LC_ALL=C sort
}
"${compose[@]}" ps kafka
kafka_id="$("${compose[@]}" ps -q kafka)"
docker inspect --format 'configured={{.Config.Image}} image={{.Image}}' "$kafka_id"
[[ "$(grep -c '^KAFKA_CLUSTER_ID=' release.env)" == 1 ]]
awk -F= '$1 == "KAFKA_CLUSTER_ID" {print $2}' release.env > "$backup_root/cluster-id-$stamp.txt"
"${compose[@]}" stop api-gateway identity-partner-service parcel-pricing-service \
  dispatch-courier-service tracking-reporting-service notification-integration-service
"${compose[@]}" exec -T kafka kafka-topics --bootstrap-server kafka:9092 --list \
  > "$backup_root/topics-$stamp.txt"
"${compose[@]}" exec -T kafka kafka-topics --bootstrap-server kafka:9092 --describe \
  > "$backup_root/topic-details-$stamp.txt"
"${compose[@]}" exec -T kafka kafka-consumer-groups --bootstrap-server kafka:9092 \
  --all-groups --describe > "$backup_root/groups-$stamp.txt"
"${compose[@]}" exec -T kafka /opt/kafka/bin/kafka-get-offsets.sh \
  --bootstrap-server kafka:9092 --time -1 | LC_ALL=C sort > "$backup_root/partition-ends-$stamp.txt"
topic_state "$backup_root/topic-details-$stamp.txt" > "$backup_root/topic-state-$stamp.txt"
group_offsets "$backup_root/groups-$stamp.txt" > "$backup_root/group-offsets-$stamp.txt"
"${compose[@]}" stop kafka
tar --numeric-owner --acls --xattrs -cpf "$backup_root/kafka-data-$stamp.tar" \
  -C /opt/zentro/data/kafka .
chmod 0600 "$backup_root/kafka-data-$stamp.tar" "$backup_root/topics-$stamp.txt" \
  "$backup_root/topic-details-$stamp.txt" "$backup_root/groups-$stamp.txt" \
  "$backup_root/cluster-id-$stamp.txt"
sha256sum "$backup_root/kafka-data-$stamp.tar" | tee "$backup_root/kafka-data-$stamp.sha256"
tar -tf "$backup_root/kafka-data-$stamp.tar" >/dev/null
printf 'KAFKA_IMAGE=%s\n' "$new_kafka_image" > /run/zentro-kafka-candidate.env
chmod 0600 /run/zentro-kafka-candidate.env
candidate=(docker compose --env-file release.env --env-file images.env \
  --env-file /run/zentro-kafka-candidate.env -f compose.yml)
"${candidate[@]}" up -d --no-deps --wait --wait-timeout 180 kafka
kafka_id="$("${candidate[@]}" ps -q kafka)"
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$kafka_id")" == healthy ]]
"${candidate[@]}" exec -T kafka kafka-topics --bootstrap-server kafka:9092 --list \
  > "$backup_root/topics-after-$stamp.txt"
diff -u "$backup_root/topics-$stamp.txt" "$backup_root/topics-after-$stamp.txt"
"${candidate[@]}" exec -T kafka kafka-topics --bootstrap-server kafka:9092 --describe \
  > "$backup_root/topic-details-after-$stamp.txt"
"${candidate[@]}" exec -T kafka kafka-consumer-groups --bootstrap-server kafka:9092 \
  --all-groups --describe > "$backup_root/groups-after-$stamp.txt"
"${candidate[@]}" exec -T kafka /opt/kafka/bin/kafka-get-offsets.sh \
  --bootstrap-server kafka:9092 --time -1 | LC_ALL=C sort > "$backup_root/partition-ends-after-$stamp.txt"
topic_state "$backup_root/topic-details-after-$stamp.txt" > "$backup_root/topic-state-after-$stamp.txt"
group_offsets "$backup_root/groups-after-$stamp.txt" > "$backup_root/group-offsets-after-$stamp.txt"
diff -u "$backup_root/topic-state-$stamp.txt" "$backup_root/topic-state-after-$stamp.txt"
diff -u "$backup_root/group-offsets-$stamp.txt" "$backup_root/group-offsets-after-$stamp.txt"
diff -u "$backup_root/partition-ends-$stamp.txt" "$backup_root/partition-ends-after-$stamp.txt"
"${candidate[@]}" exec -T kafka /opt/kafka/bin/kafka-metadata-quorum.sh --bootstrap-server kafka:9092 \
  describe --status > "$backup_root/metadata-after-$stamp.txt"
grep -F "ClusterId: $(cat "$backup_root/cluster-id-$stamp.txt")" \
  "$backup_root/metadata-after-$stamp.txt"
"${compose[@]}" start api-gateway identity-partner-service parcel-pricing-service \
  dispatch-courier-service tracking-reporting-service notification-integration-service
rm -f /run/zentro-kafka-candidate.env
```

If the candidate fails before applications resume, first roll back only the broker image using the same live data directory. Both images are Kafka 4.4.0; this avoids discarding records or committed offsets written after the backup. Stop if health or the saved topic/offset checks fail:

```bash
# Set these to the exact recorded values; do not use a mutable tag.
old_kafka_image=ghcr.io/pirathee587/zentro/kafka@sha256:REPLACE_WITH_RECORDED_OLD_DIGEST
backup_root=/mnt/approved-backups/zentro-kafka
stamp=REPLACE_WITH_THE_CUTOVER_UTC_TIMESTAMP
cd /opt/zentro/infra/compose/production
set -euo pipefail
rollback_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
[[ "$old_kafka_image" =~ ^ghcr\.io/pirathee587/zentro/kafka@sha256:[a-f0-9]{64}$ ]]
compose=(docker compose --env-file release.env --env-file images.env -f compose.yml)
topic_state() {
  awk '/PartitionCount:/ {
    topic = partitions = replicas = configs = ""
    for (i = 1; i <= NF; i++) {
      if ($i == "Topic:") topic = $(i + 1)
      else if ($i == "PartitionCount:") partitions = $(i + 1)
      else if ($i == "ReplicationFactor:") replicas = $(i + 1)
      else if ($i == "Configs:") for (j = i + 1; j <= NF; j++) configs = configs $j
    }
    print topic "\t" partitions "\t" replicas "\t" configs
  }' "$1" | LC_ALL=C sort
}
group_offsets() {
  awk 'NR > 1 && NF >= 4 && $1 != "GROUP" && $2 != "TOPIC" && $4 ~ /^(-|[0-9]+)$/ {
    print $1 "\t" $2 "\t" $3 "\t" $4
  }' "$1" | LC_ALL=C sort
}
"${compose[@]}" stop kafka
printf 'KAFKA_IMAGE=%s\n' "$old_kafka_image" > /run/zentro-kafka-rollback.env
chmod 0600 /run/zentro-kafka-rollback.env
rollback=(docker compose --env-file release.env --env-file images.env \
  --env-file /run/zentro-kafka-rollback.env -f compose.yml)
"${rollback[@]}" up -d --no-deps --wait --wait-timeout 180 kafka
rollback_id="$("${rollback[@]}" ps -q kafka)"
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$rollback_id")" == healthy ]]
"${rollback[@]}" exec -T kafka kafka-topics --bootstrap-server kafka:9092 --list
"${rollback[@]}" exec -T kafka kafka-topics --bootstrap-server kafka:9092 --describe \
  > "$backup_root/topic-details-rollback-$rollback_stamp.txt"
"${rollback[@]}" exec -T kafka kafka-consumer-groups --bootstrap-server kafka:9092 \
  --all-groups --describe > "$backup_root/groups-rollback-$rollback_stamp.txt"
"${rollback[@]}" exec -T kafka /opt/kafka/bin/kafka-get-offsets.sh \
  --bootstrap-server kafka:9092 --time -1 | LC_ALL=C sort > "$backup_root/partition-ends-rollback-$rollback_stamp.txt"
topic_state "$backup_root/topic-details-rollback-$rollback_stamp.txt" \
  > "$backup_root/topic-state-rollback-$rollback_stamp.txt"
group_offsets "$backup_root/groups-rollback-$rollback_stamp.txt" \
  > "$backup_root/group-offsets-rollback-$rollback_stamp.txt"
diff -u "$backup_root/topic-state-$stamp.txt" "$backup_root/topic-state-rollback-$rollback_stamp.txt"
diff -u "$backup_root/group-offsets-$stamp.txt" "$backup_root/group-offsets-rollback-$rollback_stamp.txt"
diff -u "$backup_root/partition-ends-$stamp.txt" "$backup_root/partition-ends-rollback-$rollback_stamp.txt"
"${rollback[@]}" exec -T kafka /opt/kafka/bin/kafka-metadata-quorum.sh \
  --bootstrap-server kafka:9092 describe --status > "$backup_root/metadata-rollback-$rollback_stamp.txt"
grep -F "ClusterId: $(cat "$backup_root/cluster-id-$stamp.txt")" \
  "$backup_root/metadata-rollback-$rollback_stamp.txt"
"${compose[@]}" start api-gateway identity-partner-service parcel-pricing-service \
  dispatch-courier-service tracking-reporting-service notification-integration-service
rm -f /run/zentro-kafka-rollback.env
```

Do not restore the archive over a live data directory. Only if the current data directory cannot be read, and only with separate owner approval and no unreviewed writes since the snapshot, restore the verified archive while Kafka and all applications are stopped. Preserve the failed candidate directory for diagnosis, extract as root with numeric ownership, then verify the original cluster ID, topics and offsets before restarting anything:

```bash
backup_file=/mnt/approved-backups/zentro-kafka/kafka-data-REPLACE_WITH_UTC_TIMESTAMP.tar
backup_hash_file=/mnt/approved-backups/zentro-kafka/kafka-data-REPLACE_WITH_UTC_TIMESTAMP.sha256
backup_root=/mnt/approved-backups/zentro-kafka
stamp=REPLACE_WITH_THE_SAME_UTC_TIMESTAMP
old_kafka_image=ghcr.io/pirathee587/zentro/kafka@sha256:REPLACE_WITH_RECORDED_OLD_DIGEST
set -euo pipefail
[[ "$old_kafka_image" =~ ^ghcr\.io/pirathee587/zentro/kafka@sha256:[a-f0-9]{64}$ ]]
sha256sum -c "$backup_hash_file"
compose=(docker compose --env-file release.env --env-file images.env -f compose.yml)
"${compose[@]}" stop api-gateway identity-partner-service parcel-pricing-service \
  dispatch-courier-service tracking-reporting-service notification-integration-service kafka
mv /opt/zentro/data/kafka "/opt/zentro/data/kafka.failed-$stamp"
install -d -m 0750 /opt/zentro/data/kafka
tar --numeric-owner --acls --xattrs -xpf "$backup_file" -C /opt/zentro/data/kafka
printf 'KAFKA_IMAGE=%s\n' "$old_kafka_image" > /run/zentro-kafka-rollback.env
chmod 0600 /run/zentro-kafka-rollback.env
rollback=(docker compose --env-file release.env --env-file images.env \
  --env-file /run/zentro-kafka-rollback.env -f compose.yml)
"${rollback[@]}" up -d --no-deps --wait --wait-timeout 180 kafka
rollback_id="$("${rollback[@]}" ps -q kafka)"
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$rollback_id")" == healthy ]]
```

In the same root shell, define the comparison helpers from the cutover block above, then compare the restored snapshot before restarting applications:

```bash
"${rollback[@]}" exec -T kafka kafka-topics --bootstrap-server kafka:9092 --list \
  > "$backup_root/topics-restored-$stamp.txt"
diff -u "$backup_root/topics-$stamp.txt" "$backup_root/topics-restored-$stamp.txt"
"${rollback[@]}" exec -T kafka kafka-topics --bootstrap-server kafka:9092 --describe \
  > "$backup_root/topic-details-restored-$stamp.txt"
"${rollback[@]}" exec -T kafka kafka-consumer-groups --bootstrap-server kafka:9092 \
  --all-groups --describe > "$backup_root/groups-restored-$stamp.txt"
"${rollback[@]}" exec -T kafka /opt/kafka/bin/kafka-get-offsets.sh \
  --bootstrap-server kafka:9092 --time -1 | LC_ALL=C sort > "$backup_root/partition-ends-restored-$stamp.txt"
topic_state "$backup_root/topic-details-restored-$stamp.txt" \
  > "$backup_root/topic-state-restored-$stamp.txt"
group_offsets "$backup_root/groups-restored-$stamp.txt" \
  > "$backup_root/group-offsets-restored-$stamp.txt"
diff -u "$backup_root/topic-state-$stamp.txt" "$backup_root/topic-state-restored-$stamp.txt"
diff -u "$backup_root/group-offsets-$stamp.txt" "$backup_root/group-offsets-restored-$stamp.txt"
diff -u "$backup_root/partition-ends-$stamp.txt" "$backup_root/partition-ends-restored-$stamp.txt"
"${rollback[@]}" exec -T kafka /opt/kafka/bin/kafka-metadata-quorum.sh \
  --bootstrap-server kafka:9092 describe --status > "$backup_root/metadata-restored-$stamp.txt"
grep -F "ClusterId: $(cat "$backup_root/cluster-id-$stamp.txt")" \
  "$backup_root/metadata-restored-$stamp.txt"
```

The archive preserves Kafka records, KRaft metadata and committed offsets at its recorded point; it does not replace the separate S3 migration backup/recovery process. Verify the restored image's data-directory ownership against the recorded VM state; if it differs, stop and have the operator restore the recorded ownership rather than guessing. Keep the old image digest and data archive until the patched broker and application release have passed their health, topic, consumer-group and courier/Earnings checks.

Only after the separately approved S3 V9–V11 migration is applied and verified, and the approved Kafka cutover is complete, merge the reviewed pin PR. The merge's automatic Production release re-scans and publishes all nine digest-pinned images, then pauses at the protected `production` environment before the VM release. Review its reports and publication manifest; approve `production` only after confirming the VM runs the new Kafka digest, all S3 migration checks pass, and the feature flags are correct. The normal VM release helper then sees the candidate Kafka image already running, while its health-check rollback remains available. Leave frontend deployment off. If any approval or check is pending, do not approve the VM release.


## Approved workflow execution

1. From Actions, choose **Azure OIDC authentication smoke test**, select `main`, and dispatch after separate authorization. Approve the `production` job. Verify the immutable subject and Entra exchange, then obtain administrator confirmation of the role assignment at VM scope.
2. Choose **Production release** on `main` with `publish_images=false`, `deploy_backend=false`, and `deploy_frontend=false` for build and scan verification. Review `production-image-security` and the CI results.
3. With approved prerequisites and separate dispatch and publication approvals, select `publish_images=true`, `deploy_backend=false`, `deploy_frontend=false` to publish and verify the six digests. Approve `production-publication` and retain the manifest.
4. For a separately approved backend rollout from step 3, use `publish_images=false`, `deploy_backend=true`, `deploy_frontend=false`, and set `publication_run_id` to the successful publication-only run ID for the same main commit. Approve the `production` job and review the Azure invocation and health result. To publish and deploy in the same run, set `publish_images=true` and `deploy_backend=true`, leave `publication_run_id` empty, and approve publication and deployment independently.
5. Use `deploy_frontend=true` with either approved backend rollout option only after approving the frontend cutover. Approve `production-frontend` after the backend job succeeds. Verify the Worker and callback routes. Use the existing Worker Deployments interface to restore a prior working frontend after a failed cutover.

## Automatic releases (VM pull agent)

Azure run-command deployment is replaced by a pull agent because the deployment identity has no Azure role and port 22 is restricted to the administrator. A merge to main that touches `backend/`, `contracts/`, `infra/compose/production/` or the release workflows starts **Production release** automatically: CI, nine image builds and Trivy scans, then the `production-publication` approval and digest publication, then the `production` approval. The `vm-release` job records a GitHub deployment (task `zentro-vm-deploy`, environment `production-vm`) carrying only the release and publication run IDs, and waits for the VM's result.

`deploy-agent.sh` runs on the VM from `zentro-deploy-agent.timer` every two minutes over outbound HTTPS. It processes each deployment ID once and supersedes older pending ones. It checks that GitHub Actions created the deployment for a commit on main, that both runs are this repository's production workflow on main for that commit with approved `production-publication` and `production` reviews and a successful publish job, and that the publication run's own `production-image-manifest` artifact lists nine digests equal to the commit-tagged GHCR images. The payload is never trusted for images. It then runs `deploy-app-images`, which keeps locking, health checks and rollback, and reports `ZENTRO_*` markers as the deployment status. `test-deploy-agent.sh` covers these rules offline in CI.

`production-publication` and `production` must each have at least one required reviewer. The agent rejects a deployment unless GitHub records an approved review for both environments on the runs it deploys, so an environment protected only by a branch policy is refused with "release run provenance or production approval missing". A run published without an approval cannot be redeployed. After adding reviewers, merge a new change so a fresh release records both approvals.

Merges keep the manual `AUTHORIZED_RELEASE_SHA` gate until the repository owner sets `AUTOMATIC_RELEASES_AUTHORIZED=true` in `production-publication`; from then on, that environment's required reviewers authorize each merge. Manual dispatches keep the per-commit gate. Environment reviewers must be someone other than the merger when self-review is prevented.

VM setup after merge: update the clone at `/home/azureuser/Zentro`, then install `deploy-agent.sh` as `/opt/zentro/bin/deploy-agent` (root, 0750) and the two units from `systemd/` into `/etc/systemd/system`. Store a fine-grained token, limited to this repository with Actions read, Deployments read and write, Contents read and Metadata read and expiring with the hosting period, as `GITHUB_DEPLOY_TOKEN` in `/opt/zentro/secrets/github-deploy.env` (root, 0600). Keep the separate read-only GHCR login for root. Enable `zentro-deploy-agent.timer` and follow `journalctl -u zentro-deploy-agent`. A failed health or release check rolls back automatically; to return to older code, revert the change on main so the reverted commit goes through the same approvals.

## Cloudflare release controller cutover

Before the separately approved cutover, record the current Worker deployment ID, Git integration settings, and a known-good rollback version. Confirm the production-frontend protection settings and dry-run the assets build from the reviewed main commit. Schedule the switch with the Worker owner and keep merges to main paused during the handoff. After explicit approval to disconnect the Git integration, verify that Workers Builds can no longer publish production deployments, enable `WORKERS_ACTIONS_ENABLED`, and dispatch the separately approved release. Confirm the Worker serves the home page, SPA routes, both OIDC callbacks and the security headers. If verification fails, restore the recorded Worker version and disable the GitHub Actions frontend gate pending review.
