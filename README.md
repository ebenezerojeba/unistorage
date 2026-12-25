# STORESPACE

A storage marketplace for Nigeria. Customers find verified storage near them, book and pay online, and collect their belongings with a one-time code. Providers list space once an administrator has approved them, check items in, and get paid out in settlements. Administrators approve providers and listings, handle refunds, disputes and payouts, and can see every action in an audit log.

Built with Next.js 16 (App Router), TypeScript, Tailwind, MongoDB (Mongoose), Paystack, Cloudinary and Nodemailer (SMTP email).

- [Requirements](#requirements)
- [1. Install dependencies](#1-install-dependencies)
- [2. Configure MongoDB](#2-configure-mongodb)
- [3. Configure Paystack](#3-configure-paystack)
- [4. Configure Cloudinary](#4-configure-cloudinary)
- [5. Configure email and SMS](#5-configure-email-and-sms)
- [5a. Configure AI features (optional)](#5a-configure-ai-features-optional)
- [6. Create the first administrator](#6-create-the-first-administrator)
- [7. Run in development](#7-run-in-development)
- [8. Run the tests](#8-run-the-tests)
- [9. Deploy to Vercel](#9-deploy-to-vercel)
- [How the money works](#how-the-money-works)
- [Security notes](#security-notes)
- [Project layout](#project-layout)
- [Known limits](#known-limits)

## Requirements

- Node.js 22.9 or newer. The scripts use `--env-file-if-exists`.
- A MongoDB **replica set**. Bookings, payments and collections run inside transactions, and transactions need a replica set. Every MongoDB Atlas cluster is one, including the free M0 tier.
- Accounts for Paystack and Cloudinary, plus an SMTP email account. You can run and test the app without them: see [Known limits](#known-limits).

## 1. Install dependencies

```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local` as you go through the steps below. Generate the two secrets now:

```bash
openssl rand -base64 48   # AUTH_SECRET: signs session cookies
openssl rand -base64 32   # ENCRYPTION_KEY: encrypts bank details and Paystack authorisation codes
```

> **Keep `ENCRYPTION_KEY` safe and don't change it.** If it is lost or changed, stored bank details and saved cards can no longer be read. Providers would have to re-enter their bank details and customers would have to pay again by card.

Never commit `.env.local` or any real key. `.gitignore` already excludes `.env*` apart from `.env.example`.

## 2. Configure MongoDB

1. In [MongoDB Atlas](https://cloud.mongodb.com), create a cluster and a database user with read and write access.
2. Under **Network Access**, allow your IP address for development. For Vercel, allow `0.0.0.0/0`, or set up Atlas's Vercel integration.
3. Copy the connection string into `MONGODB_URI` and include a database name, for example `mongodb+srv://user:pass@cluster0.xxxx.mongodb.net/storespace?retryWrites=true&w=majority`.
4. Create the indexes:

   ```bash
   npm run db:indexes
   ```

   Several **unique indexes** are part of the safety design: payment references, webhook event keys, booking references, and one review per booking. Without them, idempotency and double-booking protection are weaker. Development builds indexes automatically. Production does not, so run `npm run db:indexes` against the production database **after every deploy that changes a schema**. It only adds missing indexes and never drops any.

## 3. Configure Paystack

1. In the Paystack dashboard, go to **Settings → API Keys & Webhooks**.
2. Set `PAYSTACK_SECRET_KEY` (`sk_test_…` while testing) and `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` (`pk_test_…`).
3. Set the **Webhook URL** to `https://<your-domain>/api/webhooks/paystack`.
4. You don't configure a callback URL. The app sends `NEXT_PUBLIC_APP_URL/checkout/callback` with every payment.

How payments are confirmed:

- When the customer returns from Paystack, the callback asks Paystack's API whether the payment succeeded. The redirect alone never marks a booking as paid.
- The webhook checks Paystack's `x-paystack-signature` (HMAC-SHA512 with your secret key) and then verifies the transaction again.
- Both paths share one idempotent code path, so replays and simultaneous deliveries are processed once.
- If the amount paid doesn't match the amount the server calculated, the payment is flagged for administrator review and the booking is not confirmed.
- `PAYSTACK_WEBHOOK_SECRET` is optional. Leave it blank to use the secret key.

To test webhooks locally, expose your dev server with a tunnel (for example `ngrok http 3000`) and point the test-mode webhook URL at it.

## 4. Configure Cloudinary

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` from the [Cloudinary console](https://console.cloudinary.com). No upload preset is needed, because every upload goes through the server after the file type and size are checked.

- **Listing photos** are public.
- **Provider verification documents** use Cloudinary's `private` delivery type. Administrators open them through signed links that expire after 5 minutes.

## 4a. Provider payouts through Paystack (optional)

Settlements can be paid straight to providers' banks with Paystack Transfers.

1. **Turn on Transfers** for your Paystack business (Paystack has to enable it, and you need money in your Paystack balance: payouts come from it).
2. Set `PAYSTACK_TRANSFERS_ENABLED=true`.
3. **Webhooks:** the same webhook URL (`/api/webhooks/paystack`) receives transfer events. Each event only makes the app ask Paystack for the transfer's status, so nothing is marked paid on a webhook alone. A daily job (`/api/cron/sync-payouts`) catches anything missed.
4. **OTP:** if Paystack asks for an OTP on transfers, the admin enters it on the settlement page. You can also turn transfer OTP off in the Paystack dashboard.

How it works:

- **Bank accounts:** providers pick their bank from Paystack's list, and Paystack confirms the account and gives the holder's name. Only confirmed accounts can be paid automatically. Accounts saved by hand (before this, or when Paystack isn't set up) are paid with "Paid another way", as before.
- **Sending:** an admin drafts and approves a settlement as before, then presses **Send via Paystack**. Each attempt has its own reference, so a payout can't go out twice. A failed or reversed transfer puts the settlement back to approved, and admins are notified.
- **Safeguards:** a settlement can't be sent if the provider changed their bank details after it was approved, or if a refund was made on one of its payments since. Optionally, in **Admin → Settings**, a two-person rule stops the admin who drafted a settlement from also sending it.
- **Test first:** try a full payout in Paystack **test mode** before going live. This was built and tested against a local stand-in that follows Paystack's API description, not against Paystack itself.

## 5. Configure email and SMS

- **Email:**
  - Email is sent over SMTP with [Nodemailer](https://nodemailer.com), so any SMTP provider works (Gmail or Google Workspace, Zoho, Brevo, Mailgun, Amazon SES and others).
  - Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `SMTP_PASS` from your provider. Port 587 uses STARTTLS; port 465 uses TLS from the start (`SMTP_SECURE` is set automatically for 465, and you can override it with `true` or `false`). In production the app refuses to send over an unencrypted connection.
  - Set `EMAIL_FROM`, for example `"STORESPACE <no-reply@yourdomain.ng>"`. Use an address your provider lets you send from, and set up SPF and DKIM for the domain so mail doesn't land in spam. For Gmail, use an app password, not your normal password.
  - If `SMTP_HOST` is blank, emails are written to the server console instead of being sent. This is useful in development.
- **SMS:** SMS is prepared but not connected to a provider. Keep `SMS_PROVIDER=none`. In-app notifications and email cover every message.

## 5a. Configure AI features (optional)

The AI features use the OpenAI API from the server:
- a storage assistant for customers
- "Describe from photos" for listing belongings
- an assistant for providers, plus AI-drafted listing descriptions
- AI briefings for administrators

To turn them on, set:

```
OPENAI_API_KEY=sk-...
OPENAI_MODEL=<a model that supports tool calling and structured outputs>
OPENAI_VISION_MODEL=<a model that accepts images; see below>
AI_DAILY_REQUESTS_PER_USER=50
AI_MONTHLY_TOKEN_BUDGET=5000000
```

"Describe from photos" needs a model that reads images. On OpenAI itself it uses `OPENAI_MODEL` unless `OPENAI_VISION_MODEL` is set. With another provider (`OPENAI_BASE_URL` set, for example Groq), the photo button stays hidden until you set `OPENAI_VISION_MODEL` to one of that provider's image models.

Photos can also go to a different provider from the assistants, for example Groq for chat and OpenAI for photos:

```
OPENAI_VISION_API_KEY=sk-...        # the vision provider's own key
OPENAI_VISION_BASE_URL=             # blank for OpenAI, or the provider's OpenAI-compatible URL
OPENAI_VISION_MODEL=<an image model at that provider; required with a separate key>
AI_PROVIDER_NAME=Groq               # names shown in the privacy policy
AI_VISION_PROVIDER_NAME=OpenAI
AI_VISION_PRICE_INPUT_USD_PER_MTOK= # optional, for cost estimates of photo requests
AI_VISION_PRICE_OUTPUT_USD_PER_MTOK=
```

Set `AI_PROVIDER_NAME` (and `AI_VISION_PROVIDER_NAME`) whenever you don't use OpenAI, so the privacy policy names where requests really go. `/admin/ai` shows which model handles photos.

Without a key and model, the AI features are hidden and the rest of the app is unaffected. The rule-based warning signs at `/admin/ai` work without AI.

- **Safety.** The AI never books, takes payment or changes records. Listings, prices and availability always come from the database, and anything else the AI writes is removed before anyone sees it.
- **Admin controls.** Administrators can switch AI off at `/admin/ai`, which also shows usage per feature.
- **Cost.** To see estimated cost there, set `AI_PRICE_INPUT_USD_PER_MTOK` and `AI_PRICE_OUTPUT_USD_PER_MTOK` to your model's prices.

Details: [docs/AI_PLAN.md](docs/AI_PLAN.md).

## 6. Create the first administrator

People can't sign up as administrators. Create the first one from the command line:

```bash
ADMIN_EMAIL=you@example.com npm run create-admin -- "Your Name"
```

- The script asks for a password of at least 12 characters, so it never ends up in your shell history.
- It creates the account, or promotes an existing one with that email, and records the action in the audit log.
- In CI or other non-interactive setups, set `ADMIN_PASSWORD` instead.
- On Windows PowerShell, set the variable first: `$env:ADMIN_EMAIL="you@example.com"; npm run create-admin -- "Your Name"`.

Sign in at `/login`. Administrators land on `/admin`.

## 7. Run in development

```bash
npm run dev
```

Open http://localhost:3000. A typical first run:

1. Register a provider account at `/become-a-provider` and submit it for verification.
2. As the administrator, approve the provider at `/admin/providers`.
3. As the provider, create a listing and submit it.
4. As the administrator, approve the listing at `/admin/listings`.
5. As a customer, book it from `/search`. Use Paystack's [test cards](https://paystack.com/docs/payments/test-payments/).

Until an administrator approves them, providers and listings stay hidden from the marketplace.

## 8. Run the tests

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | Unit and integration tests (`tests/unit`, `tests/integration`) against an in-memory MongoDB replica set | Nothing |
| `npm run build && npm run test:e2e` | End-to-end tests (`tests/e2e`) against the real production build, served by `next start` | A build, plus Chrome, Edge or Chromium for the responsive tests |
| `npm run test:all` | Typecheck, lint, the unit and integration tests, build, then the end-to-end tests | All of the above |

The first run downloads a MongoDB 7.0 binary of about 70 MB for `mongodb-memory-server`. Later runs use the cached copy.

The end-to-end suite starts a separate server on port 3210 (override with `E2E_PORT`) with its own throwaway database. It never touches your `.env.local`. It covers:

- **Security:** headers, cookie flags, CSRF and origin checks, logins with forged or expired sessions, NoSQL injection, account lockout and rate limits, role escalation, cross-account access, hidden listings, data exports without secrets, errors that don't leak stack traces, server-side pricing, the webhook signature and the cron secret.
- **Payments:** checkout through a local stand-in for the Paystack API. It checks that a callback alone never confirms a booking, that forged webhooks are rejected, that replayed and simultaneous webhooks are processed once, and that amount mismatches are flagged for review.
- **Booking concurrency:** several customers race for the last unit, and exactly one booking succeeds.
- **AI features:** a local stand-in for OpenAI sends scripted replies, including made-up listings and prices, malformed output and provider errors. The tests check that only verified data reaches users, that roles and ownership are enforced, and that AI-drafted items need the customer's confirmation.
- **Responsive layout:** every main page, for every role, at 360, 768 and 1280 px in a real browser. Each page must load without errors, show its heading and not scroll sideways. Screenshots are saved to `tests/e2e/.artifacts/screens` and the server log to `tests/e2e/.artifacts/server.log`.

Without a browser, the responsive tests are skipped with a warning. Set `E2E_BROWSER_PATH` to use a particular browser, or run `npx playwright-core install chromium`.

`.github/workflows/ci.yml` runs all of these on every push and pull request.

## 9. Deploy to Vercel

1. Push the repository to GitHub and import it in Vercel. The framework preset is detected automatically. Use Node.js 22.
2. Under **Settings → Environment Variables**, add every variable from `.env.example` for Production. Use `sk_live_`/`pk_live_` Paystack keys only when you are ready to take real money. Set:
   - `NEXT_PUBLIC_APP_URL=https://<your-domain>`
   - `CRON_SECRET` to a random value, for example from `openssl rand -base64 32`
3. Deploy.
4. Run `npm run db:indexes` against the production `MONGODB_URI` from your machine or a CI job.
5. Create the administrator against the production database (step 6).
6. In Paystack, set the live webhook URL to `https://<your-domain>/api/webhooks/paystack`.
7. Check `https://<your-domain>/api/health`. It returns `{"status":"ok"}` with HTTP 200 when the app can reach the database, and 503 when it can't. Point your uptime monitor at it.

**Scheduled jobs.** `vercel.json` defines two daily cron jobs. Vercel calls them with `Authorization: Bearer $CRON_SECRET`, and requests without it are rejected.

| Path | Schedule (UTC) | What it does |
|---|---|---|
| `/api/cron/charge-subscriptions` | 07:00 | Charges recurring bookings that are due, using the saved Paystack authorisation. Failed charges are retried a few times, then the subscription is marked past due and the customer is notified. |
| `/api/cron/expire-holds` | 07:30 | Releases unpaid checkout holds so their units become bookable again |
| `/api/cron/sync-payouts` | 08:00 | Checks payouts still in flight, and payouts from the last 3 days, with Paystack, in case a transfer webhook was missed |

**Production behaviour:**

- Session cookies are `Secure`, `HttpOnly` and `SameSite=Lax`.
- Responses send HSTS, `X-Frame-Options: DENY`, a `frame-ancestors 'none'` content security policy, `nosniff`, and strict referrer and permissions policies.
- Requests that change data must come from the same origin.

**Proxy and IP address.** Login rate limits count attempts per client IP, taken from the first `X-Forwarded-For` entry. Vercel sets this header itself. If you host the app anywhere else, put it behind a proxy that overwrites `X-Forwarded-For`. Otherwise clients can spoof their IP and get around the per-IP limit. The per-email limit and the account lockout still apply.

## How the money works

- **Integer kobo.** All amounts are stored as whole kobo (₦1 = 100 kobo). Percentages are basis points, rounded half up. No floating-point arithmetic is used for money.
- **Prices are calculated on the server.** The checkout page shows a quote, but the server recalculates it. The agreed price, plan details and commission rate are saved on the booking as a snapshot, so later changes to listings or settings don't change existing bookings.
- **Commission.** The platform keeps 15% of the storage amount by default; transport fees carry no commission. Administrators change the rate at `/admin/settings`. A new rate applies only to new bookings.
- **Settlements.** Provider earnings become payable a set number of days after payment (7 by default, configurable). An administrator creates the settlement, approves it, then sends it through Paystack or pays it outside the app and marks it paid. Refunds made after a payout are recovered from the provider's next settlement.
- **Payouts.** With `PAYSTACK_TRANSFERS_ENABLED=true`, approved settlements are sent through Paystack Transfers by an admin (see section 4a); otherwise they're paid outside the app and marked paid.

## Security notes

- Roles always come from the database. The server reloads the user on every request, so suspending someone or changing their password signs them out everywhere.
- Collection codes are stored as HMACs, work once and expire. Handing over items needs a valid code, or a delivery code issued to the assigned driver.
- These never appear in API responses or exports:
  - password hashes
  - Paystack authorisation codes
  - full bank account numbers (shown to administrators only for approved settlements, and every view is logged)
  - verification document URLs
- Every administrative action, from approvals and refunds to settings changes and account deletions, is recorded in `/admin/audit-logs`, with what changed.

## Project layout

```
src/app/            Pages and API routes (App Router). src/proxy.ts runs the origin check and login redirects.
src/modules/<area>/ Domain logic: model.ts (Mongoose), schemas.ts (Zod), service.ts (rules and transactions)
src/lib/            Infrastructure: env, db, money, crypto, Paystack, Cloudinary, email, rate limits
src/components/     UI, by area (ui/ holds the shadcn-style primitives)
scripts/            create-admin, db-indexes
tests/unit          Pure logic: money, crypto, booking rules
tests/integration   Services against an in-memory replica set
tests/e2e           The production build over HTTP and in a browser
docs/               PROGRESS.md (build log and decisions), AI_PLAN.md (planned AI features)
```

## Known limits

The following are built, but have only been tested against local stand-ins, not the real services:

- **Paystack:** checkout, verification, webhooks, recurring charges, refunds and payouts (Transfers) were tested against a local fake that follows Paystack's documented API. Before going live, run one full payment, webhook, renewal, refund and payout in Paystack **test mode** with real test keys.
- **Cloudinary:** uploads and signed links for private files need real credentials to try.
- **Email:** sending was tested against a local SMTP server, not a real provider. Send one real message (for example by registering a test account) after setting the `SMTP_*` variables, and check it doesn't land in spam.
- **OpenAI:** the AI features were tested only against a local stand-in. How good and how fast the answers are depends on the model you choose. Try each feature with real keys and watch `/admin/ai` before announcing them.

Not built yet:

- **SMS:** the interface exists, but no provider is connected.
- **Overstay charges:** there is no automatic charge when a customer leaves items past the end date. For now, providers and administrators handle it through the dispute process.
