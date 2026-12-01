# Customer portal redesign (SwiftDrop)

Rebuilds the customer portal to match `docs/design/swiftdrop-customer-portal.html`, connected to the existing backend. Frontend only. Everything else stays as it was: backend, shared files, the landing page and the other portals.

Agreed differences from the design are listed in [IMPLEMENTATION_NOTES.md](IMPLEMENTATION_NOTES.md).

## What changed, by phase

### Phase 1: tokens, primitives and shell
- **Tokens:** `styles/swiftdrop.css` has every token from the design, scoped under `.customer-portal` with an `--sd-` prefix, plus the AA-passing accent tokens.
- **Primitives:** `ui/` has button, card, badge, input, textarea, select, field, choice, segmented, dropdown-menu, stepper, skeleton, empty-state and background-paths.
- **Header:**
  - five links; History stays active on Track pages
  - "Track a parcel" search with ⌘K
  - theme toggle
  - notifications dropdown on the S5 inbox (All / Unread / Support, Mark all as read)
  - account menu following the WAI-ARIA menu-button pattern
  - hamburger menu below 1100px
- **Background:** Background Paths render once and only the layer drifts. No `backdrop-filter`.

### Phase 2: Dashboard, Track and History
- **Dashboard:**
  - one GraphQL operation (summary, live delivery and recent shipments)
  - stat cards and live tracking
  - debounced quick estimate that carries its values into Send
  - recent activity
  - "Open reports" card
- **Track:** progress bar, facts, courier and timeline. It refreshes from SSE and every 30 s. Straight after a booking it retries S4 at 1, 2 and 4 s.
- **History:** S2 `/parcels/mine` with status tabs, debounced search, real pagination and CSV export.

### Phase 3: Send parcel wizard
- Three steps plus the booked state. Step chips always switch steps; Confirm validates every step.
- Prices come from the S2 estimate. Booking sends an `Idempotency-Key`, and validation errors map back to their field.
- Booking extras that S2 has no fields for are packed into `notes` (see Known limits).
- After booking, Dashboard, History and Receipts update; Track shows the parcel while S4 catches up.

### Phase 4: Receipts, Notifications and Profile
- **Receipts:** list and receipt paper from S2. The breakdown is shown only when it adds up to the stored fee. Download PDF uses the real endpoint (blob with the customer's token). Print, and Report a billing issue.
- **Notifications:** `/customer/notifications` on the S5 inbox.
- **Profile:** `/customer/profile`, name and phone via `PATCH /users/me`; email is read-only.

### Step A: Receipt payment badge
- No payment recorded → no badge, and the amount reads "Total".
- `paymentStatus: "Paid"` → green **Paid** and "Total paid"; `Pending` → "Payment pending".
- On screen and in print. The PDF comes from the backend and is unchanged.
- Design file and notes updated.

### Phase 5: Support and Report an issue
- **Support:**
  - The SwiftDrop Assistant is inline (`components/AssistantInline.tsx`). It calls S5 with `conversationId` and recent history.
  - Tracking numbers in the real format (`ZT-` + 10 characters) are answered from the customer's own parcel with `getParcel()`.
  - If the assistant is unavailable, the bubble offers Try again. Only in-app links from the backend are followed.
  - Also on the page: the "Something went wrong?" card and the FAQ.
  - The old chat and contact form are removed. The floating chatbot stays hidden on Support only.
- **Report an issue** (`/customer/support/report`):
  - Fields: category, tracking number (from `listParcels`), problem type, subject (≤ 200) and message (10–4000, with counter).
  - The problem type goes at the start of the message: `[type] …`.
  - Urgency, contact channel and photos are hidden (no backend fields).
  - The success card shows the real ticket number and status. `?ref=` and `?cat=` prefill the form.
- **My reports:** ticket ids are kept in `localStorage` under `swiftdrop-tickets:<user sub>`. Each one is loaded with `GET /api/v1/support/tickets/{id}`. The list is labelled "Reports sent from this device". The Dashboard "Open reports" card uses the same data.

### Phase 6: Clean-up
- **`customer.css`:** reduced from 3,303 to 1,653 lines. Only rules whose selectors can no longer match anything were removed. Kept:
  - the `:root` and dark token blocks, which the shared contrast test reads
  - classes that other portals use
  - the styles still used by the Toast component and the public `/track` view
- **Removed:** the unused e2e helpers (`TrackingPage.ts`, `HistoryPage.ts`, `ReceiptsPage.ts`) and the empty `CustomerSupportWidget.tsx`.

## Every `src/app` test change
Only two test files changed in `src/app`. No `src/app` source changed.

- **`keyboardAccessibility.test.tsx`**
  - **Account menu:** it is now a menu button. The test checks that opening it focuses the first item, that ArrowUp/ArrowDown move between items, and that Escape closes it and returns focus to the avatar. This replaces "Tab reaches Sign out".
  - **Send wizard:** the keyboard flow now goes Addresses → Parcel details → Review → Confirm with the new labels. Focus moves to each step, `aria-current="step"` is set, and focus lands on the booked heading.
  - **Support:** the chat input is now "Ask SwiftDrop Assistant". Enter calls `askAssistant(question, [], undefined)`. The FAQ check (native `<details>` semantics) is unchanged.
- **`router.test.tsx`:** Sign out is queried as a `menuitem` and still calls `signoutRedirect`. The test clears the sign-out markers it sets, so later tests aren't affected.

## Known limits
- **No backend changes.** Everything uses existing endpoints.
- **Booking extras live in the notes.** Pickup date and slot, payment method, declared value and handling are packed into the first line of the booking `notes` (within S2's 500-character limit), because S2 has no fields for them. Report urgency, contact channel and photos are hidden for the same reason.
- **"My reports" is per device.** S5 has no "list my tickets" endpoint, so reports sent from another browser or device don't appear.
- **Dispatchers can't see tickets yet.** S5 stores them, but no dispatcher UI or endpoint lists them.
- **Pricing ignores parcel size.** The S2 quote doesn't change with size, so the size choice in Send doesn't change the price.
- **Payment is not recorded.** S2 returns `paymentStatus: "Unknown"`, so receipts show no Paid badge.
- **Public `/track` `ZTR-` bug is out of scope.** The public tracking page (not the customer portal) still has a `ZTR-` reference bug.

## Test results
| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run lint` | 0 errors; 17 warnings, all in files this branch does not change |
| `npm test` (Vitest) | 980 / 980 tests, 82 files |
| `npm run test:e2e` (Playwright) | 89 passed, 3 failed: the 3 dispatcher specs below, which also fail on `main` |
| Design parity (`customer-design-parity.spec.ts`) | 54 / 54: every page, light and dark, 1440×900 and 390×844 |
| `npm run build` | Pass |
| `git diff --stat main` | Only `docs/design/*`, `src/portals/customer/**`, customer e2e specs and helpers, and two `src/app` test files. Nothing in `backend/`, `src/shared`, `src/components`, other portals or config |

The 3 dispatcher e2e failures also happen on unmodified `main` (checked in a separate worktree), so this branch didn't cause them:
- `assignment-conflicts.spec.ts`: "anonymous visitor reaches the sign-in boundary"
- `assignment-conflicts.spec.ts`: "assignment API 401 …"
- `assignment-to-courier.spec.ts`: "review availability, assign …"

The notifications-page parity check (light, mobile) failed once during development and then passed on a re-run. Its demo times are relative ("5 min ago"), so the text can wrap differently between runs.

## Screenshots
- **Where:** each run of `npx playwright test tests/e2e/customer-design-parity.spec.ts` writes 132 PNGs to `frontend/zentro-web/test-results/design-parity/`, as design and app pairs, and attaches them to the Playwright HTML report.
- **Naming:** `<page>-<light|dark>-<desktop|mobile>-<design|app>.png`. Pages:
  - `header`, `shell`, `notifications`, `account`, `mobile-menu`
  - `dashboard`, `history`, `track`
  - `send-addresses`, `send-parcel`, `send-review`, `send-booked`
  - `receipts`, `notifications-page`, `profile`
  - `support`, `report`
- **Not committed:** the folder is git-ignored. Attach the files you need to the PR.
