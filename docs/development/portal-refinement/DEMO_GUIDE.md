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

From `backend`, run the targeted reactor command below with Docker Desktop's Linux engine available. On Windows, set the Python property to the available `python` executable.

```sh
mvn -B -ntp -pl merchant-order-webhook-e2e -am -DrunE2E \
  -Dzentro.e2e.privatePhoto=true -Dzentro.e2e.python=python \
  -Dit.test=PrivatePhotoWorkflowIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Dtest=ProofPostgresIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false verify
```

The runner creates ephemeral PostgreSQL, Kafka and Keycloak instances and routes all service traffic to the local fixture. Its Storage server implements the upload and signed-preview HTTP contract. It injects one upload failure and one lost acknowledgement. The test verifies that the dispatcher can reject and approve a corrected revision, S2 confirms delivery, the first configured LKR rate is preserved, and a confirmed payout cannot be recorded twice. The extended scenario checks tracking, inbox, webhook signature and Merchant attempt history for the same parcel. Verify actual bucket policies with a separately isolated Supabase Storage deployment. The runner exercises HTTP APIs.
