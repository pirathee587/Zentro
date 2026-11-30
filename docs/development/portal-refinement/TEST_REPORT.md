# Portal refinement verification

- `npm ci --no-audit --no-fund` passed with the committed lockfile. The baseline used a stale Vitest 2.1.9 installation and failed before test collection. The clean install selected Vitest 5.1.2.
- `npm test -- --maxWorkers=2` on an intermediate snapshot passed 911 tests with one palette failure. Replaced the portal color literals with references to existing palette tokens. The subsequent focused palette, delivery and authentication run passed 62 tests.
- Lint completed with zero errors and 17 React Fast Refresh warnings. Type checking and the final production build completed. The build warned about a bundle exceeding 500 kB minified.
- Maven selected S3 proof tests with `mvn -B -ntp -pl dispatch-courier-service -am -Dtest=ProofImageValidatorTest,ProofCompletionWorkerTest,DispatcherProofReviewControllerTest,ProofPostgresIntegrationTest,ProofCompletionControllerTest -Dsurefire.failIfNoSpecifiedTests=false test`. 40 tests passed with zero skips, including 30 on disposable Postgres. This run compiled before the upload-status regression test was added. A second Testcontainers invocation of `ProofPostgresIntegrationTest#uploadStatusRequiresPersistedPhotoForTheSameCourier` passed (one test, zero skips).
- Docker Engine was reachable and both development Compose configurations rendered successfully. The local DB overlay resolved all five detected database destinations to local Postgres. The production Compose schema passed again with the checked-in example and a synthetic placeholder. No shared database was used in these checks.
- The tracked frontend environment was checked for known public settings and credential-free HTTPS URLs. All ten original ignored private files matched their preparation hashes.
- Browser fixture runs used mocked authentication and unavailable API responses. The first usable run found horizontal overflow at phone width in Courier, Dispatcher and Merchant. On the final production bundle, all four portal shells fit at 1440, 768 and 390 px in Chrome. Four representative screenshots were inspected. This fixture did not load real dashboard data, prove dark-mode coverage or exercise authenticated workflows.
- End-to-end Keycloak, private storage, approved completion, merchant delivery, payment and full upgrade verification remain open.


## Continued verification

- The full frontend rerun on the starting checkpoint passed 907 of 912 tests. The palette suite passed. Five keyboard or booking tests failed under concurrent load, then both affected files passed all 24 tests in a focused rerun. This is not a green full-suite result.
- Courier delivery detail passed 43 selected tests. The Courier secondary page and palette suites passed 20 selected tests.
- The selected S3 Maven run passed 51 tests. This included fresh disposable Postgres, a representative V9 to V11 upgrade, rejection and resubmission, eligibility for legacy completion, and ledger tests for missing rates, immutable applied amounts, owner-scoped reads, duplicate payout rejection, and outbox events.
- The disposable gateway harness started PostgreSQL, Kafka, Keycloak and the application services using local destinations. Its first photo scenario stopped at the assignment step (502). Corrected the fixture's local endpoints and assignment policy and reran the selected workflow.
- After correcting the fixture assignment endpoints, the private-photo test reached the deliberate upload failure. It received the gateway's documented HTTP 502 sanitization of an upstream 503. The original test expected the internal S3 response. Updated the gateway assertion and the courier retry message. This reproduces one way to get the generic UI error, without establishing the original production cause.
- Type checking and 54 selected frontend tests passed after the first logout and webhook UI edits. Another full frontend run is required for the latest edits.
- The current S5 targeted run passed all 60 tests across the transport, controller, subscription and URL policy suites. The loopback server test used the production HTTP client and verified UTF-8 payload bytes, the signature header and redirect refusal. It did not verify an external HTTPS receiver or effective production configuration.
- Rechecked the three Compose configurations and all ten ignored private file hashes. A fetch found main still at the original baseline.


## December 1 continuation

- Finance authorization passed with disposable Postgres. A missing confirmation now yields the specific payout validation error. The concurrent payout test also passed: exactly one of two attempts recorded a payment for the same earning.
- Current S5 targeted reactor tests passed 21 cases, including 12 webhook delivery integration cases, eight controller cases and one signed verification service case.
- A further 23 HTTP sender tests passed. The HTTPS fixture verified the actual production transport preserves UTF-8 bytes and the signature header, refuses redirects, and fails when the endpoint name does not match its test certificate.
- The focused frontend run passed 30 tests after fixing the dispatcher reports test provider for the new finance navigation link. A full frontend rerun and the isolated gateway scenario were started.
- The fork-based frontend rerun passed 883 tests in 72 files. Four workers could not start, so the run did not cover the full suite. Another full run uses Vitest VM threads on Windows.
- Chrome Courier delivery comparison against `8b58085`: seven isolated browser contexts per build, one cold and one repeat load each. Both were production bundles using the same synthetic API responses and delays (60 ms for assignment and proof, 100 ms for dashboard). Measured navigation start to the populated delivery summary. Median cold time was 1,385 ms before and 1,194 ms after; warm median was 1,044 ms before and 1,050 ms after. Dashboard requests fell from one to zero on every enriched detail sample. This measures local rendering with fixture traffic, not Azure or backend API latency.
- One gateway run progressed through delivery and the first payout. The duplicate payout produced a sanitized 502 before the finance controller had its exception advice. A later run passed S3 and S5 checks but timed out during S5 process startup; the isolated launcher now limits application CPU count and waits on liveness, while the workflow checks actual downstream behavior.
