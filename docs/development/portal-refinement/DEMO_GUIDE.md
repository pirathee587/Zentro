# Isolated SwiftDrop workflow demo

This sequence is pending end-to-end verification. Use an isolated stack and synthetic accounts for customer, dispatcher, courier and merchant. Check every database, storage, callback and broker destination before startup.

1. Book a synthetic customer parcel and assign it to the test courier from Dispatcher.
2. Accept it in Courier, advance through pickup, transit and out for delivery, then submit proof with a synthetic photo.
3. Approve proof in Dispatcher and verify authoritative delivery in tracking. Exercise rejection and resubmission on a separate parcel.
4. Verify role notifications and test a separate merchant-originated parcel through a controlled webhook receiver.
5. With a test earning rate configured, verify exactly one earning and record a synthetic confirmed manual payout. Verify the courier's history.
6. Sign out and verify protected routes and browser navigation keep the session closed.

Capture timestamps, sanitized IDs and observed outcomes. Use a new parcel for retry or failure demonstrations where history would otherwise overlap.
