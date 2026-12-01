# SwiftDrop portal refinement progress

Branch `feature/zentro-portal-refinement` started clean at `8b58085426ed8195c9545c42bb2771bd94a387bd`. The prior stash `2f89d5d` and backup branch remain intact. A read-only fetch found main still at the starting commit.

| Change | State and continuation |
| --- | --- |
| 01 | Partial. Shared palette and focus styles cover portal shells, dialogs, buttons and notifications. Chrome checked nine populated views in both themes, with representative screenshots inspected. Unchecked legacy screens remain. |
| 02 | Partial. Chrome measures one fewer request and a 191 ms faster cold median on enriched Courier detail. Courier Today now fetches authoritative parcel status in bounded batches while retaining the final ownership check and compatibility with older S2. The local PostgreSQL median for 12 parcels fell from 44.148 to 4.087 ms. Comparable full traces across roles remain open. |
| 03 | Partial. Chrome checked nine populated pages at 1440, 768 and 390 px, including orders, history, notifications, profile and active dialogs. The Merchant order detail grid now fits the narrow viewport. Broader workflow coverage remains open. |
| 04 | Partial. S3 ledger and rates, role-scoped portal views, payout history and manual payment protections are implemented. Disposable Postgres and gateway checks verified rate retention, one earning and payment, and duplicate rejection. End-to-end Kafka inbox coverage and populated portal verification remain open. |
| 05 | Partial. The isolated gateway passed the upload failure, private signed preview, rejection, corrected photo and authoritative delivery scenario. Actual Supabase Storage bucket policies and the specific reported production failure remain unverified. |
| 06 | Complete in the isolated environment. Customer, Courier, Dispatcher and Merchant passed Keycloak logout, an anonymous OIDC probe, cross-tab cleanup, refresh, back and forward navigation, a protected-route check and explicit re-login. Customer re-login with a separate account displayed only that account's synthetic history. Real Google federation requires test credentials that were unavailable. |
| 07 | Partial. The gateway photo and finance scenario passed with a synthetic customer parcel. The merchant-originated scenario adds tracking, inbox and signed webhook checks. Courier History now exposes confirmed approved deliveries from the durable ledger, including tracking links, completion-date filters and pagination. An archive of older failed and reassigned records still needs authoritative historical courier ownership and parcel status. The full browser demonstration remains open. |
| 08 | Partial. Signed delivery, retry and history, merchant verification, audited replay and pinned HTTPS transport have targeted coverage. S5's independent consumer defaults to disabled. The effective Azure setting and the original missing-attempt cause remain unknown. |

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
- The first gateway photo and finance scenario passed with real local service processes. The earlier merchant run timed out after concurrent Maven packaging damaged the JAR view used by the running Dispatch process. The fixture now snapshots executable JARs. The final run includes signed endpoint verification and both attempt histories. Use the command in DEMO_GUIDE.md.

## Release readiness

Hold release. The full merchant-originated workflow and browser demo remain open. Actual Supabase Storage bucket-policy validation needs an isolated project or local Storage deployment. The checked-in production Compose file delegates S5 settings to a protected environment file. Effective Azure webhook enablement and the reported missing-attempt cause remain unresolved. The full Courier performance comparison and broader populated visual review also remain open.
