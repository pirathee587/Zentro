# SwiftDrop portal refinement progress

Branch `feature/zentro-portal-refinement` started clean at `8b58085426ed8195c9545c42bb2771bd94a387bd`. The prior stash `2f89d5d` and backup branch remain intact. A read-only fetch found main still at the starting commit.

| Change | State and continuation |
| --- | --- |
| 01 | Partial. Shared portal palette and focus styles inherit the landing tokens. Audit remaining page-specific legacy colors and verify data-filled views, dialogs and dark mode. |
| 03 | Partial. Align shared content widths, simplify the Courier delivery summary and retain one tracking link. The first browser smoke revealed overflow at 390 px in Courier, Dispatcher and Merchant. The header now puts the scrollable navigation on its own mobile row. All four shells passed the final fixture viewport check. Continue with populated screens and dark mode. |
| 02 | Partial. Courier detail previously fetched the 50-row Today dashboard for every visit. It now requests fallback data only after assignment data is available and lacks tracking or status. Regression coverage checks zero GraphQL calls in the enriched-detail case. Collect cold and warm route and API timings across portals, including the fallback and S3 dependency chain. |
| 06 | Partial. Visibility and renewal callbacks now respect explicit logout. Other open tabs clear tokens and private queries on a storage event. Verify RP-initiated Keycloak logout, network failures, browser history, federation and multi-role sessions in an isolated stack. The existing transport still attempts a best-effort POST and requires further review. |
| 05 | Partial. Validate form fields before staging, reject attempts to reuse a key with different photo bytes, and report persisted upload state instead of returning true unconditionally. The reported production upload error was not reproduced. Next, isolate Storage and verify multipart routing, ownership, rejected revision resubmission, DB transaction boundaries and uncertain upload acknowledgements. Check that the legacy worker cannot complete photo proof before review. |
| 04 | Pending. The earnings page is explicitly unavailable. Implement the S3 ledger after establishing a durable approved-completion boundary. Cover missing rates, idempotency and concurrent confirmed payouts. |
| 08 | Pending. S2 writes merchant identity to status outbox events for merchant parcels. S5 has an independent merchant webhook consumer on `parcel.created` and `parcel.status.updated`; it is gated by `WEBHOOKS_ENABLED`, which defaults to false. Effective production configuration is unknown, so zero attempts have no confirmed production root cause. Trace a synthetic merchant event through the isolated consumer and retry pipeline before changing the UI. |
| 07 | Pending. No complete synthetic browser workflow has been run. Start with the repository's disposable Gateway stack and extend it once the dependent stages are ready. |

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
- The gateway fixture still needs a passing full run on the latest code. Use the existing command in DEMO_GUIDE.md. Direct live production checks remain outside this work.
