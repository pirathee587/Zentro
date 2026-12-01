# Task: redesign the SwiftDrop customer portal (frontend only), connected to the existing backend

Repo: `pirathee587/Zentro`. The code name is "Zentro"; the product name shown to users is **SwiftDrop**.

| Item | Location |
|---|---|
| Frontend | `frontend/zentro-web`: React 18 + Vite + TS + Tailwind + `motion` + TanStack Query + React Router; auth is Keycloak OIDC |
| Design (source of truth) | `docs/design/swiftdrop-customer-portal.html`. Open it in a browser: every page and flow is clickable. All data in it is fake; it is a visual spec only. |

---

## 0. Scope: only the customer portal changes

**Allowed to change:**
- Everything inside `frontend/zentro-web/src/portals/customer/**` (pages, components, layout, services, styles, tests).
- New files inside that folder, e.g. `src/portals/customer/ui/*` for the UI primitives and the background.
- Customer-portal e2e tests (`e2e/customer-*.spec.ts`) and `docs/design/*`.

**Do NOT change:**
- Anything in `backend/`, `contracts/`, `infra/`, the gateway, the database or the Kafka topics. **No backend changes at all.**
- The landing page, public pages, and the dispatcher, courier, merchant and admin portals.
- Shared files used by other portals:
  - `src/shared/**`
  - `src/components/ui/**` (including `ZentroChatbot.tsx`)
  - `src/styles/**`
  - `tailwind.config.*`, `index.html`, `package.json` deps
  - `src/app/router.tsx`, except importing new customer routes if needed

  You may **import and use** these files. You may not edit them. If something truly can't be done without editing a shared file, stop and ask first.

**Must stay connected to the backend:**
- Every page uses the existing service functions and endpoints listed in §1.
- No mock or hard-coded data in `src/`. Test fixtures go only in test files.
- If a request fails, show an error state with Retry. Never show fake numbers.

Before finishing, these must pass, and existing tests for other portals must stay green:
- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run test:e2e` (the customer specs)

---

## 1. How the customer portal talks to the backend today (verified; reuse all of it)

**Plumbing:**
- **REST** goes through `src/shared/api/apiClient.ts`: Axios, `baseURL = VITE_API_BASE_URL` (the API gateway), a Keycloak bearer token with refresh on 401, and errors as `ApiClientError` with `fieldErrors`.
- **GraphQL** goes through `src/shared/api/graphqlClient.ts` → `graphqlQuery()` → `POST /graphql` (same Axios instance and token).
- **Customer services** live in `src/portals/customer/services/`:
  - `customerApi.ts`
  - `dashboardGraphql.ts`
  - `types.ts`
  - `formatters.ts`
  - `config.ts` (`parcelsPath = /api/v1/parcels`)
- **Theme**: `src/shared/ui/useTheme.ts` (`data-theme` on `<html>`, stored in localStorage, falls back to the system setting).
- **Layout**: `layout/CustomerLayout.tsx` already mounts `<ZentroChatbot/>` (shared with the landing page).

**Backend services behind the gateway:**

| Service | Paths |
|---|---|
| S1 identity | `/api/v1/users/**` |
| S2 parcel-pricing | `/api/v1/parcels/**` (source of truth, immediately consistent) |
| S4 tracking-reporting | `/graphql`, `/api/v1/tracking/**` (read model filled from Kafka, can lag a few seconds) |
| S5 notification-integration | `/api/v1/notifications/**`, `/api/v1/support/**`, `/api/v1/assistant/**` |

| Design element | Use this (already exists) |
|---|---|
| Stat cards | GraphQL `customerDashboardSummary` (active, delivered, awaitingPickup, inTransit, failed, `monthlyFees` multi-currency) |
| Live tracking card | GraphQL `customerLiveDelivery` (show courier only when `assignmentStatus === 'ACCEPTED'`, the current rule) |
| Recent shipments | GraphQL `myDeliveries(page:1,size:4,customerOnly:true)` |
| Dashboard: one request | Merge the 3 GraphQL queries above into **one** operation in `dashboardGraphql.ts` (today they are 3 separate POSTs) |
| Quick fee estimate | GraphQL `dashboardFeeEstimate` via `estimateDashboardFee()` |
| Send parcel: fee | REST `estimateFee()` → `POST /api/v1/parcels/estimate` |
| Send parcel: book | REST `createDelivery()` → `POST /api/v1/parcels` with `Idempotency-Key` (one key per attempt, reused on retry); errors via `toBookingError()` |
| Track page | `getParcel()` (GraphQL `customerDelivery`, falling back to `publicTracking`) + `subscribeToParcel()` (30 s polling) |
| History | REST `listParcels()` → `GET /api/v1/parcels/mine?page&size&status&q` (keep this; S2 is immediately consistent) |
| Receipts list | REST `listReceipts()` → `GET /api/v1/parcels/mine/receipts` |
| Receipt PDF | `GET /api/v1/parcels/{id}/receipt/pdf`. It exists but the current UI doesn't use it. Fetch it as a blob with `apiClient` (auth header), then download. |
| Bell + Notifications page | `notificationApi.list/read/readAll` (`src/shared/domain/notifications/api.ts`), portal `CUSTOMER` |
| Support chat | `askAssistant()` → `POST /api/v1/assistant/chat` (with `conversationId` + history) |
| Report an issue | `sendSupportMessage()` → `POST /api/v1/support/tickets`; `GET /api/v1/support/tickets/{id}` (add a `getSupportTicket(id)` wrapper in `customerApi.ts`) |
| Profile | `GET/PATCH /api/v1/users/me` (fields: `name`, `phone`; email read-only); add wrappers in `customerApi.ts` |

---

## 2. Design features the backend doesn't support yet (frontend-only handling, no backend changes)

| Design feature | What to do |
|---|---|
| Booking extras: contents type, declared value, handling, pickup date + slot, payment method | Contents type → `parcel.category`. Courier note → `notes`. Add the rest at the start of `notes` as one line, e.g. `Pickup: Tue 1 Dec, Morning (9–12) · Pay: Cash on pickup · Value: LKR 25,000 · Handling: Fragile`. Stay within the 500-character limit (it is validated server-side; show the counter). |
| Report: problem type | Put it at the start of the message: `[Parcel is late] …`. |
| Report: urgency, contact channel, photo upload | No backend fields. **Hide them.** |
| Report: "My reports" list | There's no list endpoint. Keep the ticket ids this user created in localStorage (key `swiftdrop-tickets:<user sub>`), then load each one with `GET /api/v1/support/tickets/{id}` to show its real subject and status (`Open` / `In progress` / `Resolved`). Say "Reports sent from this device". |
| Dashboard "Open reports" card | Count the stored tickets whose real status isn't `Resolved`. If there are none stored, show the **Awaiting pickup** count from the summary instead. |
| Profile: saved addresses, notification settings | No endpoints. **Hide these cards and menu items.** |
| Chatbot brand text "SwiftDrop Assistant" on the floating bubble | `ZentroChatbot.tsx` is shared with the landing page, so **don't edit it**. Keep using it as it is. |

---

## 3. What to build (only inside `src/portals/customer`)

### 3.1 Design system, scoped to the customer portal
- `src/portals/customer/ui/`:
  - `button`, `card`, `badge`, `input`, `textarea`, `select`
  - `segmented`, `dropdown-menu`, `stepper`, `skeleton`, `empty-state`
  - `background-paths` (21st.dev "Background Paths")

  Use the existing `class-variance-authority`, `clsx`, `tailwind-merge`, `motion` and `lucide-react`.
- `src/portals/customer/styles/swiftdrop.css`: copy **every** CSS variable from the HTML's `:root` and `html[data-theme="dark"]` blocks exactly. **Scope everything under `.customer-portal`** so other portals aren't affected (e.g. `.customer-portal{--page:…}` and `html[data-theme="dark"] .customer-portal{…}`). Use Tailwind arbitrary values / CSS variables. Don't edit `tailwind.config`.
- Remove the old `customer.css` rules once nothing uses them. Only classes used solely by the customer portal; check with grep first.

### 3.2 Layout and Header (`layout/`)
- **Logo**: existing `zentro-logo.png` + text "SwiftDrop".
- **Nav links**: Dashboard, Send parcel, History, Receipts, Support. **No Track link.** History stays highlighted on `/customer/track*`.
- **Active link**: black pill with white text (light pill in dark mode).
- **Navbar search** "Track a parcel… ⌘K" → `/customer/track/:ref`.
- **Theme toggle**: existing `useTheme()`.
- **Bell dropdown**:
  - All / Unread / Support tabs
  - unread dot
  - Mark all as read
  - clicking an item marks it read and goes to its `target`
  - View all → `/customer/notifications`
- **Avatar dropdown**: name/email, My profile, Receipts & payments, Report an issue, Ask SwiftDrop AI (dispatch the existing `zentro:open-chatbot` window event), Help centre, Sign out (existing logout).
- **Chatbot**: keep `<ZentroChatbot/>` mounted on every customer page **except Support** (render it conditionally in `CustomerLayout`).
- **Mobile**: hamburger menu below 1100px.

### 3.3 Pages
Every page needs:
- **States**: loading skeleton, empty state, and error + Retry.
- **Data fetching**: TanStack Query with an `AbortSignal`.

New routes (in `customer/routes.tsx`): `/customer/support/report` and `/customer/profile`. Keep all existing routes and redirects.

1. **Dashboard**: stat cards, Live tracking (5-step bar, Refresh, Receipt, Report problem → `?ref=`, Call courier `tel:`), quick fee estimate (debounced, "Continue to send" carries its values), recent shipments, recent activity (latest 4 notifications).
2. **Send parcel**:
   - **Step 1, Addresses**: sender = pickup contact, recipient = drop-off.
   - **Step 2, Parcel details**.
   - **Step 3, Review & confirm**: route, parcel and schedule cards with Edit, payment, backend price, prohibited-items checkbox.
   - **Success**: real tracking ref, copy, Track / View receipt / Send another.
   - **Step chips always switch steps.** Review shows red *Not filled* for empty fields. Steps show ✓ when complete and a red ! when something is missing. **Confirm & book pickup** validates all steps and jumps to the first incomplete one. Continue validates only its own step.
   - Keep `sendParcelForm.ts` validation rules.
   - **After booking**: S4 (GraphQL) can lag behind S2. Show the new parcel from the booking response straight away, invalidate the dashboard/history queries, and retry S4 reads with backoff (1 s, 2 s, 4 s) instead of showing "not found".
3. **Track**: progress bar, facts, courier, vertical timeline (newest first), Report problem, Receipt.
4. **History**:
   - Filter tabs (All / In progress / Created / Delivered / Failed) mapped to the `status` param.
   - Debounced search (`q`), real pagination.
   - Row → Track.
   - Export CSV of the loaded rows.
5. **Receipts**: list + receipt preview, Download PDF (blob endpoint), Print, Report a billing issue (`?cat=billing&ref=`).
6. **Support**: the assistant **inline** (a new `portals/customer/components/AssistantInline.tsx` with the same look as the design, calling `askAssistant`; tracking numbers are looked up with `getParcel()`), the "Something went wrong?" card → Report, and the FAQ. Remove the old chat UI from `SupportPage.tsx`. Tracking-number detection must accept the real backend format `ZT-` + 10 characters (e.g. `ZT-7K3QX9M2PA`).
7. **Report an issue**:
   - **Fields**: category (delivery / billing / account / general), tracking ref (the user's parcels from `listParcels`), problem type, subject (≤200), message (10–4000, with counter).
   - **Submit** with `sendSupportMessage`.
   - **Success card**: ticket number + status from the response.
   - **"My reports"**: see §2.
   - `?ref=` / `?cat=` prefill the form.
8. **Notifications** (`/customer/notifications`): a customer-styled page using `notificationApi`. Don't edit the shared `NotificationHistory`; build the customer version or wrap it.
9. **Profile**: name + phone (PATCH), email read-only.

### 3.4 Accessibility
- No `<button>` inside `<a>`. Dropdowns use `aria-expanded`/`aria-haspopup` and close on Esc. The stepper uses `aria-current="step"`. AA contrast in both themes.

---

## 4. Design fidelity: it must look exactly like the HTML
1. **Copy the CSS values** exactly: tokens, radius (cards 20px, inputs 12px, buttons/pills 999px), shadows, font sizes and weights, spacing, the 12-column grid with 18px gaps. Fonts: the project's Plus Jakarta Sans/Outfit, with Georgia italic for the highlighted word in titles.
2. **Icons**: the same Lucide icons as the HTML sprite.
3. **Text**: copy all labels, placeholders, empty-state text and toasts.
4. **Performance rules** (these caused flicker in the design and were fixed there):
   - Render the Background Paths once. Animate only the whole SVG layer with a transform (slow drift). **Never** animate each path's dash.
   - **No `backdrop-filter`** on the navbar or cards. Use the solid `--nav-bg` token.
   - **Never use `scrollIntoView`**. Use `window.scrollTo` with an offset.
5. **Visual check (required)**: add `e2e/customer-design-parity.spec.ts`.
   - Screenshot every page of the design HTML (hash routes `#dashboard`, `#send`, `#history`, `#receipts`, `#support`, `#report`, `#notifications`, `#profile`, `#track?ref=…`) and the matching app page, with API responses mocked via `page.route` (test-only fixtures).
   - Do this in light and dark, at 1440×900 and 390×844.
   - Fix layout differences. Attach the screenshots to the PR.

---

## 5. Order of work (stop after each phase and show screenshots)
1. Scoped tokens + `ui/` primitives + Background Paths + Header/Layout (theme, dropdowns, search).
2. Dashboard (merged GraphQL query) + Track + History.
3. Send parcel wizard (notes packing from §2, lag handling).
4. Receipts (PDF) + Notifications + Profile.
5. Support (inline assistant) + Report an issue (+ "My reports" from §2).
6. Clean-up of old customer CSS, all checks green, PR with light/dark and desktop/mobile screenshots.

## 6. Done means
- Only files inside the allowed scope (§0) changed: `git diff --stat main` shows nothing in `backend/`, `src/shared/`, `src/components/`, other portals or config.
- Every page in the design exists and looks the same in light and dark, on desktop and mobile.
- Everything shows real backend data. With the backend off, pages show error states.
- A booking appears on Dashboard, History, Track and Receipts without a manual reload.
- All existing and new tests, lint and typecheck pass.
