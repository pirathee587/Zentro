# Isolated SwiftDrop workflow demo

Use an isolated stack and synthetic accounts for customer, dispatcher, courier and merchant. Check every database, storage, callback and broker destination before startup. See TEST_REPORT.md for the scenario results and open verification.

1. Register a loopback webhook receiver for an approved synthetic Merchant. Book a Merchant order and assign it to the test courier from Dispatcher.
2. Accept it in Courier, advance through pickup, transit and out for delivery, then submit proof with a synthetic photo.
3. Reject the first proof with a correction reason. Resubmit it in Courier, then approve the corrected proof and complete delivery in Dispatcher. Confirm tracking shows delivery for that parcel once.
4. Check the courier inbox and match the signed delivery webhook to the successful attempt in Merchant history.
5. Configure a synthetic LKR rate, verify exactly one earning and record a confirmed manual payout. Verify the grouped payment reference, amount and delivery count in Courier history, and confirm the payout notice reached the inbox.
6. Sign out and verify protected routes and browser navigation keep the session closed.

Capture timestamps, sanitized IDs and observed outcomes. Use a new parcel for retry or failure demonstrations where history would otherwise overlap.


## Reproduce the gateway photo and earnings scenario

From `backend`, run the targeted fixture with Docker Desktop's Linux engine available. If the six application JARs have already been packaged from this checkout, reuse them. On Windows, quote dotted Maven properties as shown.

```powershell
mvn.cmd -B -ntp -f merchant-order-webhook-e2e/pom.xml -DrunE2E '-Dzentro.e2e.privatePhoto=true' '-Dzentro.e2e.python=python' '-Dit.test=PrivatePhotoWorkflowIT' '-Dfailsafe.failIfNoSpecifiedTests=false' verify
```

If the application JARs are missing or outdated, build the reactor with the fixture:

```sh
mvn -B -ntp -pl merchant-order-webhook-e2e -am -DrunE2E \
  -Dzentro.e2e.privatePhoto=true -Dzentro.e2e.python=python \
  -Dit.test=PrivatePhotoWorkflowIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Dtest=ProofPostgresIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false verify
```

The runner creates ephemeral PostgreSQL, Kafka and Keycloak instances, snapshots the packaged services into private JARs and checks connection targets before each application process starts. Its Storage server implements the upload and signed-preview HTTP contract and injects an upload failure and a lost acknowledgement. The runner exercises HTTP APIs and checks tracking, inbox, the merchant webhook signature and attempt history on the same parcel. Use a separately isolated Supabase Storage deployment for actual bucket-policy verification.
