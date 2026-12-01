# SwiftDrop portal release plan

Baseline: `8b58085426ed8195c9545c42bb2771bd94a387bd`. Follow the order below. Validate each phase before calling it complete.

| Change | Scope and acceptance |
| --- | --- |
| 01 | Landing-derived tokens across four portals. Verify representative surfaces in light and dark mode without changing public or login designs, navigation or semantic status colors. |
| 03 | Align layout widths, hierarchy and spacing. Improve delivery details and verify no overflow on desktop, tablet and mobile. |
| 02 | Compare equivalent Courier, Customer and Dispatcher traces. Address measured timing, duplicate requests, revalidation and backend bottlenecks. Verify principal isolation and mutation invalidation. |
| 06 | Terminate Keycloak and local sessions, clear private state and stop background work. Verify role coverage, multiple tabs, browser history, explicit login and federation as available. |
| 05 | Diagnose the proof lifecycle using synthetic parcels. Verify private photo authorization, upload constraints, review, rejection and resubmission, authoritative completion and failures. |
| 04 | Persist idempotent earnings only after approved proof and authoritative delivery. Require configured LKR rates, preserve applied amounts, authorize and audit manual payouts, and test concurrency and notifications. |
| 08 | Trace ownership and events from the parcel transaction to delivery history. Verify persisted attempts, security, signing, retry, endpoint lifecycle, isolation and active-view refresh. |
| 07 | Demonstrate the complete synthetic courier lifecycle and supported exceptions, including tracking, notifications, earnings, payouts and logout. |

Final gate: run frontend and Maven verification, verify local and production Compose schema, test fresh and upgrade schemas for new migrations and validate the isolated browser workflow. Fetch main, integrate safely if required, rerun affected checks and commit the verified changes locally.

The gateway fixture runs from private executable JAR copies so service processes and Maven packaging have independent artifacts. Reuse passing module evidence during development and rerun the affected suites for code changes. Use the runtime dependency and read-only verification steps in DEPLOYMENT_GUIDE.md for production prerequisites.
