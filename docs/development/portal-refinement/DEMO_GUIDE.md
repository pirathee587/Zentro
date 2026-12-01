# Isolated SwiftDrop workflow demo

Use an isolated stack and synthetic accounts for customer, dispatcher, courier and merchant. Check every database, storage, callback and broker destination before startup. See TEST_REPORT.md for the scenario results and open verification.

| Step | Action | Expected result |
| --- | --- | --- |
| 1 | Use Customer to quote and book a parcel with synthetic contacts. Record the quoted fee and tracking reference. For the merchant sequence, use a synthetic approved Merchant to register a local receiver, send the endpoint test, and book a separate Merchant order. | Customer and Merchant each see their own booking. The receiver sees a signed `webhook.test` and the Merchant endpoint shows Verified. |
| 2 | In Dispatcher, find the synthetic parcel and assign an active courier. In Courier, open Today and accept the delivery. | Today and Dispatcher show the same tracking reference and assignment. A separate courier receives a forbidden response for that assignment. |
| 3 | Advance through `PICKED_UP`, `IN_TRANSIT` and `OUT_FOR_DELIVERY`. Submit a synthetic PNG, JPG or WebP with the recipient and proof reference. | Tracking reflects each supported transition. The parcel remains out for delivery while the first proof awaits review. |
| 4 | Open Dispatcher Proof Reviews, view the signed photo, and reject it with a correction reason. Resubmit corrected evidence as Courier. Approve the new revision and complete the parcel as Dispatcher. | The first revision and its rejection remain in history. The corrected revision completes and tracking shows one `DELIVERED` event. The image cannot be fetched without the signed URL or server credentials. |
| 5 | Check Courier notifications, Merchant order status, and Merchant and Dispatcher webhook history. Match the successful `parcel.status.updated` event to the receiver's event ID and verify its HMAC. | The same parcel appears in each authorized view. A repeated event has one delivery record. |
| 6 | Configure a synthetic LKR rate as Dispatcher. Select the eligible earning, enter a synthetic payment reference and date, then confirm the manual payout. | The Courier ledger contains one earning. Its historical rate remains the same after future rate changes. Payout history shows the payment once, and the Courier receives the payout notice. |
| 7 | Sign out from each role, refresh, navigate back and forward, and open a protected URL. Explicitly sign in as a second synthetic account. | The original session stays closed and the second account sees its own data. |

Capture timestamps, sanitized IDs and observed outcomes. Use a new parcel for retry or failure demonstrations where history would otherwise overlap.

For failure scenarios, try an unsupported status transition and attempt a duplicate completion or payout with the same synthetic parcel. Expect valid retries to preserve the existing record and invalid operations to return a conflict or validation response. For temporary upload failure, use the isolated Storage fixture and retry the same photo and idempotency key. Use a separate parcel for a failed delivery. For a webhook outage, have the isolated receiver return HTTP 503, restore it, then check retry or audited replay in the attempt history.

If status stops propagating, compare the parcel's last authoritative event, the tracking projection, and the relevant consumer group in that order. If assignment times out, inspect the gateway status and the fixture's Dispatch log before retrying the mutation. Inspect the existing assignment first if the server may already have processed it. The production configuration reference is in DEPLOYMENT_GUIDE.md.


## Reproduce the gateway photo and earnings scenario

From `backend`, run the targeted fixture with Docker Desktop's Linux engine available. If the six application JARs have already been packaged from this checkout, reuse them. On Windows, quote dotted Maven properties as shown.

```powershell
mvn.cmd -B -ntp -f merchant-order-webhook-e2e/pom.xml -DrunE2E '-Dzentro.e2e.privatePhoto=true' '-Dzentro.e2e.python=python' '-Dit.test=PrivatePhotoWorkflowIT' '-Dfailsafe.failIfNoSpecifiedTests=false' verify
```

To run the full four-portal Chrome walkthrough (`PortalDeliveryBrowserIT` + `frontend/zentro-web/tests/status-sync/verify-portal-delivery.mjs`):

```powershell
mvn.cmd -B -ntp -f merchant-order-webhook-e2e/pom.xml -DrunE2E '-Dzentro.e2e.privatePhoto=true' '-Dzentro.e2e.portalBrowser=true' '-Dzentro.e2e.python=python' '-Dit.test=PortalDeliveryBrowserIT' '-Dfailsafe.failIfNoSpecifiedTests=false' verify
```

If the application JARs are missing or outdated, build the reactor with the fixture:

```sh
mvn -B -ntp -pl merchant-order-webhook-e2e -am -DrunE2E \
  -Dzentro.e2e.privatePhoto=true -Dzentro.e2e.python=python \
  -Dit.test=PrivatePhotoWorkflowIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Dtest=ProofPostgresIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false verify
```

The runner creates ephemeral PostgreSQL, Kafka and Keycloak instances, snapshots the packaged services into private JARs and checks connection targets before each application process starts. Its Storage server implements the upload and signed-preview HTTP contract and injects an upload failure and a lost acknowledgement. The runner exercises HTTP APIs and checks tracking, inbox, the merchant webhook signature and attempt history on the same parcel. Use a separately isolated Supabase Storage deployment for actual bucket-policy verification.
