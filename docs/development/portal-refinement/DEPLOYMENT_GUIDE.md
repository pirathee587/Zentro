# SwiftDrop release verification and rollout

Release readiness is pending. The baseline CI runs Node 22 install, tests, lint, TypeScript and build, plus Java 21 Maven verify with Docker. Image security validates production Compose and tests and scans release images. Relevant pushes to main start the production release path, with GHCR publication and a VM pull deployment behind configured environment gates. Azure OIDC authentication is a separate manual smoke test. Frontend deployment through the manual production workflow has its own environment.

Before approving a release, record the actual migrations and activation order, Kafka topic and consumer requirements, private storage requirements and runtime variable names. Validate fresh and representative upgrade schemas in isolation. Review currently inactive production workers before enabling them. Preserve existing image digests and prior frontend release identifiers for rollback. Any additive schema changes should be evaluated for compatibility with those prior images before rollout. Never place runtime credentials in browser builds or compose archives.

No production changes from this work have been executed.
