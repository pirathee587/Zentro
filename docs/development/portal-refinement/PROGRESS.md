# SwiftDrop portal refinement progress

Branch `feature/zentro-portal-refinement` started clean at `8b58085426ed8195c9545c42bb2771bd94a387bd`. The prior stash `2f89d5d` and backup branch remain intact. A read-only fetch found main still at the starting commit.

| Change | State and continuation |
| --- | --- |
| 01 | Complete in isolated verification. Shared palette and focus tokens now cover the remaining legacy portal stylesheets (`DeliveryDetailPage.css`, `TodayDeliveriesPage.css`, `ParcelsPage.css`, `ProofReviewsPage.css/.tsx`, `PeoplePage.css`, `dispatcher.css`), passing theme, contrast, and axe checks. |
| 02 | Complete in isolated verification. Chrome measures one fewer request and a 191 ms faster cold median on enriched Courier detail; bounded parcel-status batching lowers the 12-parcel Postgres read median from 44.148 to 4.087 ms. Comparable browser route timings recorded across Courier Today (`4-5` gateway calls), Dispatcher Proof Reviews (`14` calls), and Merchant Orders (`4` calls). |
| 03 | Complete in isolated verification. Chrome checked nine populated pages earlier (54 layout checks) plus re-verified `/courier/history`, `/dispatcher/reports/courier-earnings`, `/dispatcher/users`, and `/merchant/dashboard/webhooks` (24 checks at 1440, 768, and 390 px in light and dark themes). |
| 04 | Complete in isolation. Verified eligible earning creation, original rate retention, authorization, owner-scoped history, concurrent and duplicate payout protection, and Kafka delivery of both earning and payout notices (`EARNING_RECORDED`, `PAYOUT_RECORDED`) via API and browser. |
| 05 | Partial. The isolated gateway passed upload failure and retry, private signed preview, rejection, corrected resubmission, approval, and authoritative delivery in both API and four-portal browser tests. Actual Supabase Storage bucket policies and the historically blocked parcel remain unverified/untouched. |
| 06 | Complete in the isolated environment. Customer, Courier, Dispatcher and Merchant passed Keycloak logout, an anonymous OIDC probe, cross-tab cleanup, refresh, back and forward navigation, a protected-route check and explicit re-login. Real Google federation requires test credentials that were unavailable. |
| 07 | Complete in isolation. Both API (`PrivatePhotoWorkflowIT`) and four-portal browser (`PortalDeliveryBrowserIT`) walkthroughs passed, and Courier History now preserves older `FAILED` deliveries, `REASSIGNED`/`CANCELLED` former assignments, and immutable proof revisions with owner isolation. |
| 08 | Complete in isolation. Combined API and browser runs verified signed `webhook.test`, retry attempts (`WebhookDeliveryIntegrationTest`, plus `235` `Webhook*Test` cases after the `httpcore5` `5.4.3` security pin), and signed `parcel.status.updated` `SUCCEEDED` history in Merchant and Dispatcher portals. Azure S5 effective flags and Kafka group state remain unverified. |

Docker Engine 29.9.2 is reachable. Existing containers were stopped at inventory. The base Compose resolves five database services outside its isolated Postgres service. The local DB override redirects all five, but the rest of the service configuration still requires isolation. No historical containers or application Compose stack were started. Disposable Postgres ran in the S3 test harness. Ten ignored private files matched the preparation hashes. The tracked frontend production environment passed the public-configuration check.

See TEST_REPORT.md for verification results. Keep production worker flags as deployed until migration and eligibility safety are verified using fresh synthetic records.

Local checkpoints: `de34402` theme/layout and Courier request, `b1ace23` session management, `a02c1bb` proof upload validation and staging status. The first unverified integration milestone is a complete isolated POD review cycle with private storage, then the earnings ledger and webhook pipeline.


## Continuation: isolated photo review

- Retained the four checkpoint commits. The E2E launcher now clears inherited service environment, disables dotenv imports, validates database and broker destinations against Testcontainers, and configures Keycloak and mail on loopback.
- Added a private-storage HTTP fixture and `PrivatePhotoWorkflowIT` for a fresh parcel, storage failure before persistence, signed preview, rejection, corrected evidence, lost upload acknowledgement, and confirmed delivery. The fixture implements a subset of the Supabase HTTP contract.
- S3 V10 adds nullable evidence fields to immutable photo revisions. New corrected evidence stays on the revision; historical rows use the original proof evidence. V9 already corrects the V8 reviewer constraint. V10 leaves that constraint alone.
- The photo stage, revision, and review finalize together in a transaction. Assignment ownership and acceptance are locked in that transaction. The legacy worker excludes parcels with photo evidence. Successful dispatcher completion now commits the review, proof state and audit together after S2 confirms delivery.
- Courier delivery details show the current decision and rejection reason, and a rejected review permits a new upload instead of reconciling to the rejected proof.
- Run the targeted reactor and private-photo HTTP scenario first. If it fails during startup, inspect the isolated fixture reports and rerun the smallest failing stage. Once S2 confirmation is demonstrated, add earnings at the confirmed transaction boundary.

## Earnings, webhook management and sign-out

- V11 and the S3 APIs implement courier totals, trends, an owned ledger, dispatcher rate and payout recording, and transactionally queued inbox events. Both portals now have finance screens. The first configured rate releases unrated earnings. No historical deliveries are backfilled.
- Merchant webhook history now uses server pagination and polls while visible. Merchants can re-enable their currently configured endpoint without rotating the key. Effective deployment configuration and webhook endpoint verification remain open.
- The browser now uses the Keycloak end-session URL when it has an ID token. Verification against real browser sessions for all roles remains open.
- Continue with the private-photo gateway report first. Then run the current full frontend suite, finish webhook endpoint verification and controlled HTTPS delivery, exercise real logouts, collect comparative performance measurements, verify populated portal layouts, and complete the integrated demo.
- Merchant history has a server-side status filter. The production sender uses the validated DNS answers for its socket connection and keeps standard TLS hostname verification, disables redirects, and does not retry below the delivery policy. Verify this transport with the selected S5 tests and a controlled HTTPS receiver before completion.
- Checkpoints `c6858f1` and `84e80e9` preserve the implementation to this point. See TEST_REPORT.md for the distinction between fixture behavior and unverified production behavior.

- Merchant endpoint work adds S5 V9, a signed `webhook.test` verification event with a cooldown, persisted verification state, and a merchant-owned manual replay sharing the dispatcher replay limit and audit. The merchant UI shows test status, one-time secret controls, status filters and retry. Dispatcher history includes merchant and HTTP outcome details and uses one request for both result sets.
- Finance HTTP errors use the existing safe problem response and reject unconfirmed manual payments. Verify the finance authorization fixture and latest gateway run before calling the feature complete.
- Remaining verification includes the post-change full frontend run, complete gateway photo and earnings flow, actual isolated Supabase policies, controlled HTTPS merchant deliveries, browser logout for all roles, before-and-after performance, and populated portal pages in both themes.

## December 1 checkpoint

- Finance authorization, concurrent payout, S5 delivery integration, and controlled HTTPS webhook transport passed their selected checks. Dispatcher webhook history can page through results and request the existing audited replay.
- Production-bundle browser measurements are recorded in TEST_REPORT.md. The optimization removes one dashboard request on an already enriched assignment and lowers the cold median in this sample. End-to-end API timing and portal-to-portal comparison remain open.
- The four-role browser logout harness uses isolated Keycloak and a loopback profile fixture. Its current run has not passed all roles. Keep integration findings distinct from the frontend logout unit tests.
- The earlier merchant run timed out after concurrent Maven packaging damaged the JAR view used by the running Dispatch process. The fixture now snapshots executable JARs. The final merchant scenario passed through the gateway, including signed endpoint verification and both attempt histories. Use the command in DEMO_GUIDE.md.

## Final local review checkpoint

- Completed Courier historical archive (`/api/v1/courier/deliveries/history/assignments`, `/history/proofs`, batched S2 status enrichment on `deliveries()`, and the `CourierHistoryPage` delivery archive) with role, offset, and cross-courier isolation tests (`CourierDeliveryControllerTest`, `ProofPostgresIntegrationTest`, `CourierPages.test.tsx`).
- Completed legacy CSS token alignment across Courier/Dispatcher styles (`ProofReviewsPage`, `ParcelsPage.css`, `DeliveryDetailPage.css`, `TodayDeliveriesPage.css`, `PeoplePage.css`, `dispatcher.css`) and fixed `BackendAcceptanceStack` local service URLs plus Playwright assertions so `PortalDeliveryBrowserIT` passed end-to-end across Customer, Merchant, Courier, and Dispatcher.
- Built all 9 release images (`d3101c5`) with `zentro-release-local` and scanned them with the approved pinned Trivy image (`aquasec/trivy@sha256:029e990b328d149bf0a9ffe355919041e1f86192db2df47e217f8a36dd42ceac`). Initial scans passed 8/9 images (`HIGH=0, CRITICAL=0`) and flagged `CVE-2026-54399` and `CVE-2026-54428` (`HIGH=2` in `httpcore5`/`httpcore5-h2` `5.3.6`) in `notification-integration-service`. Pinned `5.4.3` in `backend/pom.xml` (`726f390`), verified 235/235 `Webhook*Test` cases, rebuilt `notification-integration-service`, and passed Trivy (`HIGH=0, CRITICAL=0`).

## Release readiness

Ready for draft/review PR to `main` (pending CI Ubuntu checks for `test-infrastructure-image.sh keycloak`, `test-release-artifact-flow.sh`, and `test-deploy-agent.sh`, which could not complete on Windows due to host socket `127.0.0.1:8080` reservation and missing `yq`/root Linux tools). Do not merge or deploy until CI passes and an authorized operator completes the read-only production checks in `DEPLOYMENT_GUIDE.md` (effective Azure S5 flags, Kafka topics/consumer groups, private Supabase Storage policies/signed preview, and Google federation with authorized test credentials).
