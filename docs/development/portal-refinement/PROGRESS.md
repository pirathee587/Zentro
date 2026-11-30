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
