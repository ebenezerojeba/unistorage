# STORESPACE build progress

Legend: [x] done & verified · [~] in progress · [ ] not started

## Phase 1: Foundation ✅
- [x] Next.js 16 scaffold (cacheComponents disabled deliberately, see next.config.ts)
- [x] Core libs: env, db (+transactions), money (kobo), crypto (AES-GCM, HMAC, OTP), errors, http wrapper, Mongo-backed rate limit
- [x] Mongoose models (all 18 required + WebhookEvent, PlatformSetting, RateLimit, AuditLog)
- [x] Auth: bcrypt, JWT session cookie, DB-checked role/status guards, lockout, `proxy.ts` route guard + same-origin check
- [x] `npm run create-admin` bootstrap script (admins cannot self-register)
- [x] Shared UI: design tokens, Button/Input/Select/Field/Card/Badge+StatusBadge/Table/Dialog/Alert/Skeleton/EmptyState,
      ActionButton (confirm + reason), FileUploadButton, FilterTabs/Pagination, site header/footer, dashboard shells
- [x] Login / register pages (role choice, NDPA consent)

## Phase 2: Provider management ✅
- [x] Provider profile (individual / business with CAC), private verification documents (Cloudinary `private`), encrypted bank details
- [x] Submission checklist + submit for verification; admin approve / reject / suspend / reinstate (reasons required, notified, audited)
- [x] Suspension hides all of a provider's listings in the same transaction
- [x] Admin document viewing via 5-minute signed URLs, every view audit-logged
- [x] Storage locations with opening hours & security features
- [x] Listings (item- or space-based), photos (magic-byte validated, EXIF stripped), pricing units (naira in → kobo stored)
- [x] Listing review workflow; edits to live content send it back to review; only approved listings of approved providers are public
- [x] Pages: provider overview/onboarding/locations/listings; admin overview/providers/listings (+detail & decisions)

### Verification
- 21 automated tests passing (unit + integration on an in-memory replica set); `tsc`, `eslint`, `next build` clean
- HTTP smoke test against `next start` + real MongoDB: auth, redirects, cross-origin block, role isolation,
  no ciphertext/bank/password leakage, kobo conversion, lockout, file-type spoofing rejected, Cloudinary-unconfigured → 503
- **Not verified live:** Cloudinary uploads (no credentials). Email falls back to console logging without `SMTP_HOST`.

## Phase 3: Customer marketplace ✅
- [x] Homepage: all 11 sections; featured listings and the commission figure come from the database (no placeholder content)
- [x] Search with every spec filter: location (area/city/state/university/landmark), state, keyword, category, item vs space,
      shared/private, pricing period, price range, available capacity (units + start date), provider type, pickup; 5 sort orders
- [x] Visibility enforced in the query: approved listing + approved provider + active location + active units; fully booked listings hidden
- [x] Listing page: gallery, units & prices table, live capacity, hours, security, rules, reviews; exact address withheld until booking
- [x] Price calculator backed by `POST /api/quote`: server-side pricing, transport itemised, monthly payments (2+ months), capacity check
- [x] Shared booking logic for Phase 4: `booking/dates.ts` (Lagos calendar days), `pricing.ts` (pure, integer kobo, commission on storage only),
      `availability.ts` (peak-usage sweep over reserved + unexpired holds), `quote.ts` (`buildQuote` includes the commission snapshot)
- [x] `/account`: profile, password change (revokes other sessions), sign out of other devices / everywhere, NDPA data export
      (JSON, secrets excluded), password-confirmed deletion request (admins notified; processed by an admin in Phase 7)
- [x] Notifications pages for customer, provider and admin, with mark all read
- [x] /become-a-provider, /privacy (NDPA-oriented), /terms; optional `NEXT_PUBLIC_SUPPORT_EMAIL`

### Verification
- 50 automated tests passing; `tsc`, `eslint`, `next build` clean
- HTTP smoke test (`next start` + seeded MongoDB): 49/49 checks
- **Not verified:** the calculator in a real browser (its API and build were tested). Legal pages need review by Nigerian counsel.
- Vitest 5 `fsModuleCache` is disabled in `vitest.config.mts` (it broke every second run)

## Phase 4: Bookings & payments ✅
- [x] Book button → `/checkout` (re-quoted on the server; the URL carries choices, never prices) → Paystack hosted checkout
- [x] `createBooking`: capacity re-checked inside a transaction that writes `reservationLock` on every plan involved, so concurrent
      bookings conflict and retry instead of double-booking; time-limited hold (`bookingHoldMinutes`); max 3 open holds per customer
- [x] Price + commission snapshot on the booking and on each payment; commission on storage only; transport itemised;
      pickup creates a logistics request (awaiting payment → requested). Return delivery is paid now, scheduled in Phase 6
- [x] Payment is applied only from Paystack itself: signed webhook (HMAC-SHA512 of the raw body, constant-time compare),
      server-side verify on the callback page, or the charge_authorization response. `processedAt` is set once, in the same
      transaction as the booking change (idempotent); webhook events de-duplicated and stored redacted
- [x] Edge cases: amount/currency mismatch → manual review; paid after the hold lapsed → confirmed if still free, otherwise
      cancelled + flagged for refund; duplicate payment → flagged; payment for a cancelled booking → flagged
- [x] Retry payment reuses the open checkout (a declined or unfinished checkout stays usable); a lapsed hold renews only if the space is free
- [x] Unpaid bookings: customer cancel; cron sweep expires lapsed holds after checking Paystack first
- [x] Monthly recurring (2+ months): first charge = month 1 + transport, card only; authorization stored AES-GCM encrypted;
      cron charges due months with deterministic references (no double charge across crashed/concurrent runs), retries daily,
      past due after 3 declines (customer, provider and admins notified); customer can pay a due month manually, which saves the new card
- [x] Refunds (admin): full or partial, amount reserved before calling Paystack, never more than paid; settled by `refund.*` webhooks; audited
- [x] Pages: checkout, payment callback; customer overview, bookings + detail (address revealed only once confirmed), payments,
      monthly payments; provider bookings + detail (name and phone only, never email or pickup address), earnings;
      admin bookings, payments (needs-review queue, check with Paystack, refund, resolve)
- [x] `vercel.json` crons (daily: charge-subscriptions, expire-holds; Bearer `CRON_SECRET`). Expired holds stop counting
      against capacity immediately, so the sweep only tidies state
- [x] `npm run db:indexes`: production has `autoIndex` off, so the unique indexes that back idempotency (payment and booking
      references, webhook event keys) must be created with this on deploy

### Verification
- 69 automated tests passing (19 new for payments, against a stand-in for Paystack's HTTP API behind `fetch`); `tsc`, `eslint`, `next build` clean
- HTTP smoke test (`next start` + MongoDB + a local Paystack stand-in via `PAYSTACK_BASE_URL`): 61/61 checks, no server errors
- **Not verified against real Paystack:** no test keys yet, and Paystack's docs site blocks automated reading, so request and
  webhook shapes follow Paystack's long-standing public API rather than a live check. Before launch: run a test-mode card payment,
  a recurring charge, a refund and the webhook from Paystack's dashboard against a deployed URL.
- **Not verified in a browser:** the checkout form and redirects (server side tested over HTTP)

## Phase 5: Inventory, check-in & collection ✅
- [x] Customer lists items they're bringing (`expected`); can remove them until checked in
- [x] Provider check-in (from an expected record or new): condition (notes required for poor/damaged), size, weight,
      slot; unique `INV-` reference; receivedAt/receivedBy; first check-in makes the booking `active`; customer notified
- [x] Per-item units can't hold more than was booked (sum checked inside a transaction that locks the booking, so racing
      check-ins can't overshoot); whole spaces have no count. Check-in only between the booking's start and end dates
- [x] Provider status changes limited to `PROVIDER_TRANSITIONS`; damage can't be reverted by the provider; damaged/missing
      need a note and notify the customer and admins. Release only happens through a verified collection
- [x] Item photos are private Cloudinary assets, served via an access-checked route that redirects to a 2-minute signed URL
      (customer, the item's provider, admins); lists never carry Cloudinary ids; max 8 per item
- [x] Collection requests: choose items, collector's name, optional time (checked against the location's opening hours,
      Lagos time) → provider approves (optionally scheduling) or rejects with a reason → items restored on reject/cancel
- [x] One-time credential on approval: 6-digit code + QR code (links to `/provider/collections/[id]/scan`). Stored as
      HMACs (+ AES-GCM copy so only the customer can see it again); expires `collectionCodeTtlMinutes` after the
      scheduled time or approval; voided after 5 wrong attempts; consumed in the same transaction that releases the items,
      so it works once. Customer can get a new code (old one stops working). The code never goes in email or notifications
      (SMS hook ready, no provider configured)
- [x] Release records releasedAt/By/To, history and an audit entry; customer told who collected. Overdue monthly payment
      blocks requesting and releasing. Suspended providers can still approve/reject/release (never trap belongings) but not check in
- [x] When everything is collected: booking `completed`, reserved space freed, unbrought expected items cleared,
      remaining monthly charges stopped
- [x] Pages: customer booking (belongings, collection code/QR), /customer/inventory; provider booking (check-in, item
      actions, photos), /provider/inventory (search by reference), /provider/collections (+ detail, QR scan); overview prompt

### Verification
- 87 automated tests passing (18 new); `tsc`, `eslint`, `next build` clean
- HTTP smoke test (`next start` + MongoDB, seeded paid bookings): 74/74 checks, no server errors
- **Not verified:** Cloudinary photo upload/viewing (no credentials; the routes return 503 until configured), and the
  forms/QR scan in a real browser and phone camera
- Provider dashboard pages stream (`loading.tsx`), so a not-found page there returns HTTP 200 with `noindex` rather than 404
  (documented Next.js behaviour; no data is shown)

## Phase 6: Logistics ✅
- [x] Logistics partners (admin): name, contact, phone, coverage areas, vehicles, active flag; partners have no login,
      so admins operate their jobs. Assigning outside a partner's coverage is allowed but warned
- [x] Pickup: customer picks a preferred pickup day at checkout (must fall within the booking) and can change it until a
      partner is assigned → admin assigns partner + date/time (within the booking) → in transit → delivered → provider
      confirms receipt (checking in an item also completes the pickup). Customer sees partner name/phone; the provider
      never sees the customer's address
- [x] Return delivery (only if paid at booking, once per booking): customer requests delivery with an address and a day
      (tomorrow to 60 days) → provider approves → job created for admins → admin assigns a partner, which issues a
      one-time hand-over code shown only to admins (each view audited) for the driver → provider releases to the driver
      with that code (job moves to in transit) → delivered or customer confirms → items `returned`, booking completed
- [x] Cancelling: admin can cancel requested/assigned jobs with a reason (a return delivery's collection is cancelled
      and items restored); customer cancelling or provider rejecting a delivery collection cancels its job
- [x] Every status change is status-conditional (racing updates: one wins, the rest get 409), recorded in history and audited
- [x] Transport fees stay separate from storage; no commission on them
- [x] Pages: /admin/logistics (status tabs, type filter, reference search), job detail, /admin/logistics/partners;
      transport cards on customer and provider booking pages; /admin/bookings reference search

### Verification
- 98 automated tests passing (11 new); `tsc`, `eslint`, `next build` clean
- HTTP smoke test (`next start` + MongoDB, seeded paid pickup and return-delivery bookings): 57/57 checks, no server errors
- **Not verified:** SMS to drivers (no SMS provider configured; the hand-over code is read out by admins for now), and
  the flows in a real browser
- Transport-fee refunds after a cancelled job are done by hand through admin refunds. Failed deliveries and disputes
  come with Phase 7

## Phase 7: Administration ✅
- [x] Dashboard from live data: users, verified providers, live listings, bookings, revenue and commission after refunds
      (storage refunds give back their commission), payouts, a "needs attention" queue, logistics overview, recent payments
- [x] Settings: commission %, pickup/return fees, checkout hold, collection-code lifetime, settlement hold days. Parsed as
      text into bps/kobo (no floats), every change audited with before/after; existing bookings keep their frozen rates
- [x] Users: search and filter, detail page, suspend (signs out everywhere; a provider's profile and listings are suspended
      too) and reactivate; a provider profile can't be reinstated while its account isn't active. NDPA deletion requests:
      blocked while anything is outstanding (open bookings, items in storage, disputes, unpaid settlements or unsettled
      earnings), otherwise the account is anonymised (contact details, addresses, notifications, bank details, verification
      documents removed); booking and payment records kept without personal data. Requests can be declined with a reason
- [x] Refunds now say which part they return: storage (reduces the provider's payout) or transport (doesn't)
- [x] Settlements: eligible payments are past the hold period, not already settled, with no refund in flight, no payment
      review and no open dispute on the booking. Draft → approve → mark paid (bank transfer reference) or reject (payments
      go back to the pool). Payments are claimed in the same transaction, so two drafts can't share one. Refunds are blocked
      while a payment is in an unpaid settlement; a storage refund after payout is recovered from the next settlement.
      The full account number only shows on approved settlements, and each view is audited. Providers see payouts and
      their earnings net of refunds on /provider/earnings
- [x] Disputes ("Report a problem"): customer or provider, on a paid booking, optional items; max 3 open per booking.
      Both parties and admins share one thread (no contact details shown between parties). Admin: investigate, refund
      against the dispute (amount recorded on it), resolve or close without action. Open disputes hold that booking's
      payments out of settlements
- [x] Reviews: one per active or completed booking, shown on the listing; admins hide or republish them; listing and
      provider ratings recomputed each time
- [x] Admin booking detail (price snapshot, payments with refunds, belongings, collections, transport, disputes) and
      cancellation of paid bookings once nothing is with the provider (space released, monthly charges stopped, open
      transport cancelled; refunds done separately)
- [x] Audit log page: filter by action prefix, record type, record id, or who did it; links to the record

### Verification
- 111 automated tests passing (13 new); `tsc`, `eslint`, `next build` clean
- HTTP smoke test (`next start` + MongoDB, seeded bookings and payments): 78/78 checks. The only server log entry is the
  intended Paystack network failure (the smoke run points Paystack at a closed port to check a failed refund is undone)
- **Not verified:** bank transfers (payouts are sent outside the app and recorded by hand; there's no Paystack Transfers
  integration), deleting verification documents from Cloudinary (no credentials), the pages in a real browser
- Not built: an overstay policy (charging or warning when belongings stay past the end date), photo evidence on disputes,
  marking items `disputed`

## Phase 8 ✅ Testing & deployment
- **Unit and integration tests:** 111 tests (`npm test`), unchanged from Phase 7.
- **End-to-end tests:** 29 tests (`npm run build && npm run test:e2e`) against `next start` with a throwaway replica set. A local stand-in for the Paystack API is used, and the server log is kept in `tests/e2e/.artifacts/`.
  - **`security.test.ts`:** headers, cookie flags, CSRF and `sec-fetch-site`, forged sessions, NoSQL injection, lockout, per-IP rate limit, role escalation, cross-account access (customer↔customer, provider↔provider), suspended provider, hidden listings, export without secrets, errors without stack traces, server-side pricing, webhook signature, cron secret.
  - **`payments-concurrency.test.ts`:**
    - A callback before payment does not confirm.
    - A forged webhook gets 401.
    - Replayed webhooks are processed once.
    - An amount mismatch goes to review.
    - Six simultaneous webhooks are processed once.
    - Six customers race for the last unit: exactly one wins.
  - **`responsive.test.ts`:** a real browser (playwright-core with local Chrome or Edge) loads every main page for every role at 360, 768 and 1280 px. Each page must have no sideways scroll, a visible h1 and no page errors. Screenshots are saved.
- **Bugs the e2e suite found and fixed:**
  - Dashboard `main` lacked `min-w-0`, so wide tables widened the page at tablet width.
  - Two-column detail grids used `1fr` and `auto` tracks, so they overflowed at phone width. They now use `grid-cols-1` and `minmax(0,1fr)`.
  - Login and register pages had no h1. `CardTitle` now takes an `as` prop.
- **Production configuration:**
  - `GET /api/health`: database ping, returns 200 or 503.
  - CSP header `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`.
  - The proxy also rejects cross-site `sec-fetch-site` writes.
  - `engines` requires node >=22.9.
  - The scripts use `--env-file-if-exists`.
  - New `test:all` script.
  - `.github/workflows/ci.yml` runs typecheck, lint, tests, build and e2e on push and pull request.
- **README:** rewritten to cover install, MongoDB, Paystack, Cloudinary, email, first admin, development, tests, Vercel deploy, crons and the health check, plus the money rules, security notes and known limits.
- **Not verified against the real services:**
  - Paystack test mode with real keys (only the local stand-in was used).
  - Cloudinary uploads.
  - Email delivery through a real SMTP provider (Nodemailer was tested against a local SMTP server).
  - SMS, which is not connected to a provider.
  - Provider payouts through Paystack Transfers (built after Phase 9, tested against a local stand-in only).
  - The overstay policy, which is not built.

## Phase 9 ✅ AI layer
See [AI_PLAN.md](AI_PLAN.md) for the full description. Decisions: you approved the full plan, the assistant is for signed-in users only, and photos are not stored.
- **Features:**
  - Customer storage assistant at `/assistant`.
  - "Describe from photos" on the booking page; feeds the existing expected-item records.
  - Provider assistant at `/provider/assistant` and "Draft with AI" for listing descriptions.
  - `/admin/ai`: rule-based warning signs (no AI), AI briefing, usage and cost, kill switch.
- **Guardrails (in code):**
  - Listing IDs must come from tool results in the same request.
  - Naira amounts the tools didn't return are removed.
  - Provider links are limited to `/provider` pages.
  - Briefing priorities must be existing signal keys.
  - No write tools anywhere.
  - Provider tools take the provider ID from the session.
  - Briefings get totals only.
- **Limits:** per-minute and per-day per user, a monthly token budget, and an admin kill switch (`PlatformSetting.aiEnabled`). Each request is logged to `AiUsage` without its content.
- **Schema changes:**
  - `InventoryRecord.aiAssisted`.
  - `PlatformSetting.aiEnabled`.
  - New collections: `AiUsage`, `AiInsightReport`, `AiSignalReview`.
  - Run `npm run db:indexes` after deploying.
- **Other changes:**
  - New error codes `AI_UNAVAILABLE` (503) and `AI_ERROR` (502).
  - `Textarea` accepts `ref`.
  - Privacy policy has a section on the optional AI features naming OpenAI.
  - `.env.example` has the AI variables.
- **Tests:**
  - 135 unit and integration tests (10 new unit, 14 new integration).
  - 35 end-to-end tests (6 new AI tests over HTTP, plus the 3 new pages in the responsive test).
  - All pass with `npm run test:all`.
- **Not verified:** the real OpenAI API (no key here). Answer quality and speed depend on the model chosen.
