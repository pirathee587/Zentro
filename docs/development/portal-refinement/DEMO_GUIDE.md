# Isolated SwiftDrop workflow demo

This sequence is pending end-to-end verification. Use an isolated stack and synthetic accounts for customer, dispatcher, courier and merchant. Check every database, storage, callback and broker destination before startup.

1. Book a synthetic customer parcel and assign it to the test courier from Dispatcher.
2. Accept it in Courier, advance through pickup, transit and out for delivery, then submit proof with a synthetic photo.
3. Approve proof in Dispatcher and verify authoritative delivery in tracking. Exercise rejection and resubmission on a separate parcel.
4. Verify role notifications and test a separate merchant-originated parcel through a controlled webhook receiver.
5. With a test earning rate configured, verify exactly one earning and record a synthetic confirmed manual payout. Verify the courier's history.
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

The runner creates ephemeral PostgreSQL, Kafka and Keycloak instances and routes all service traffic to the local fixture. Its Storage server implements only the HTTP contract needed for upload and signed preview. It injects one upload failure and one lost acknowledgement. The scenario then checks that the dispatcher can reject and approve a corrected revision, S2 alone confirms delivery, the first configured LKR rate is preserved for the resulting earning, and a confirmed payout cannot be recorded twice. Use a separately isolated Supabase Storage deployment to verify actual bucket policies. These tests do not exercise the browser.
