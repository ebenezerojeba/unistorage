# STORESPACE AI layer (Phase 9, as built)

Status: **built and tested against a local stand-in for OpenAI. Not yet run against the real OpenAI API.**

The AI layer sits on top of the existing services. It never replaces them.

- **Facts come from our services, never from the model.** Every listing, price, availability figure and account fact comes from the same code the rest of the app uses (`searchListings`, `availabilityByPlan`, `publicQuote`, `providerEarningsSummary`, `platformStats`).
- **What the model does.** It chooses search criteria and writes text.
- **Checks in code, not just in the prompt.** After the model answers, code checks its output against what those services actually returned.

## Features

| Feature | Who | Where | Model sees | Can it change data? |
|---|---|---|---|---|
| Storage assistant | Signed-in users | `/assistant`; linked from `/search` and the customer nav | Listing data our tools return, prices from `publicQuote` | No. It only links to the listing or checkout |
| Describe from photos | Customer with a paid booking | Booking page → "Your belongings" | Up to 3 photos, shrunk in the browser and **not stored** | Only after the customer edits and ticks a confirmation box |
| Provider assistant | Provider | `/provider/assistant` | The provider's own bookings, inventory, collections, listings and earnings. No customer names or contact details | No |
| Listing description draft | Provider | Listing edit form → "Draft with AI" | The listing's saved facts | No. It only fills the form field; the provider saves |
| Admin briefing | Admin | `/admin/ai` | Platform totals and rule-based signal descriptions only | No. It is saved as a report and audited |
| Warning signs | Admin | `/admin/ai` | **No AI.** Fixed rules over live data | Admins can mark a signal reviewed (audited) |

## How the rules are enforced

| Rule | Enforcement (code, not prompt) |
|---|---|
| Never invent listings, prices, providers or availability | Recommendations are listing IDs. The server drops any ID that no tool returned in that request (`collectListingIds`). Cards are built from database data. Any naira amount in the AI's text that no tool returned is removed (`redactUnverifiedAmounts`). Listing drafts have every price removed. |
| Respect actual capacity | `matchStorage` uses marketplace search (approved listings, approved providers, active locations). It then checks free units over the **whole** requested period with `availabilityByPlan`, the function checkout uses. |
| Never confirm payments or bookings | No tool can write anything. The assistant's tools are `find_storage`, `get_listing_units` and `get_quote`, which are read-only and hold nothing. Quotes link to `/checkout`, where Paystack verification is still the only way a booking becomes paid. |
| Customers confirm AI item descriptions | Recognition returns a draft and saves nothing. `declareItemsSchema` rejects `aiAssisted: true` unless `confirmed: true`. Any edit in the dialog clears the tick. Saved records carry `aiAssisted: true` and a history note, and providers see an "AI-assisted description" badge at check-in. Booked capacity is still enforced. |
| Provider data isolation | Provider tools take no provider ID argument. The ID comes from the session and is captured in the tool functions. Tool output has no customer names, emails, phones or addresses (checked in tests). |
| Human approval for admin decisions | Signals come from fixed rules. The AI only summarises them and picks priorities from the existing signal keys; unknown keys are dropped. It has no tools. Marking a signal reviewed records a note and changes nothing else. |
| No private data to unauthorised users | Each endpoint checks the role and ownership first: customers only for their own booking's photos, providers only for their own listings. Briefings send totals only. Photos and conversations are not stored. |

## Cost, limits and logging

- **Per-user limits.** 8 requests a minute, plus `AI_DAILY_REQUESTS_PER_USER` (default 50) a day. The counters are stored in MongoDB, so they apply across serverless instances.
- **Platform budget.** `AI_MONTHLY_TOKEN_BUDGET` (default 5M tokens) is the platform-wide monthly limit. Once it is reached, AI features show a fallback message and the rest of the app works as normal.
- **Kill switch.** An admin can turn all AI features off at `/admin/ai`. The change is audited.
- **Usage log.** Every request writes an `AiUsage` row: feature, model, tokens, number of model calls, time taken, outcome (`ok`, `invalid_output`, `refused` or `error`), and guardrail counts (listings dropped, prices removed, links dropped). Prompts and replies are **not** stored.
- **Cost estimate.** Cost is estimated only if you set `AI_PRICE_INPUT_USD_PER_MTOK` and `AI_PRICE_OUTPUT_USD_PER_MTOK`. No prices are hardcoded.
- **OpenAI calls.**
  - Each call uses the Responses API with `store: false`, strict structured output (validated again with Zod), strict function tools, a 30-second timeout and 1 retry.
  - Each request allows a limited number of model calls (5 for the assistant, 4 for the provider assistant, 1 for the rest).
  - If the output is malformed or refused, the request fails cleanly with a 502 `AI_ERROR` and the regular pages still work.

## Code

```
src/modules/ai/
  constants.ts           feature names and limits (client-safe)
  model.ts               AiUsage, AiInsightReport, AiSignalReview
  usage.ts               config from env, aiStatus, guardAiRequest (limits + budget), usage summary
  client.ts              OpenAI client and the bounded tool-calling loop (runModel)
  guards.ts              amount redaction, listing-ID/link checks, strict JSON schema (pure, unit-tested)
  ranking.ts             deterministic match ranking with reasons (pure, unit-tested)
  matching.ts            matchStorage: search + full-period capacity + ranking
  assistant.ts           customer storage assistant
  recognition.ts         photo → draft item list
  provider-assistant.ts  provider assistant + listing description draft
  insights.ts            rule-based signals, reviews, AI briefing
  briefing-metrics.ts    totals sent to the briefing (no personal data)
```

**Routes:**
- `POST /api/ai/assistant`
- `POST /api/bookings/[id]/inventory/recognize` (multipart)
- `POST /api/bookings/[id]/inventory/bulk`
- `POST /api/provider/ai/assistant`
- `POST /api/provider/listings/[id]/ai-description`
- `POST /api/admin/ai/briefing`
- `POST /api/admin/ai/signals`
- `PATCH /api/admin/ai/settings`

## Changes from the original plan

- **Photo recognition uses the existing "items I'm bringing" records.** The plan proposed a new `declaredItems` field on bookings. The app already had "expected" inventory records that providers check in, so recognition feeds those instead of duplicating them. Customers list items after payment, not on the checkout form, so confirmation happens before the AI's descriptions are recorded on the booking.
- **Photos aren't uploaded to Cloudinary.** You chose not to store them.
- **The photo button needs a model that reads images.** On OpenAI it falls back to `OPENAI_MODEL`. With another OpenAI-compatible provider (`OPENAI_BASE_URL` set, such as Groq) it stays hidden, and the endpoint refuses, until `OPENAI_VISION_MODEL` is set, because those providers often serve text-only models.
- **Photos can use a separate provider.** `OPENAI_VISION_API_KEY` and `OPENAI_VISION_BASE_URL` send photo descriptions to a different provider and key from the assistants (for example Groq for chat, OpenAI for photos). The privacy policy names both, from `AI_PROVIDER_NAME` and `AI_VISION_PROVIDER_NAME`, and photo costs use `AI_VISION_PRICE_*`.
- **Cost is tracked in tokens, not dollars.** The budget is in tokens because model prices change and aren't known here. Dollar estimates are optional configuration.

## Tests

- **`tests/unit/ai-guards.test.ts`:** amount detection and redaction, ID and link checks, the strict JSON schema, and ranking order and reasons.
- **`tests/integration/ai.test.ts`:** 14 tests against a local OpenAI stand-in (`tests/helpers/openai-stub.ts`).
  - Availability: off without a key, the admin kill switch, the daily limit, the monthly budget.
  - Matching: capacity over the whole booking period.
  - Assistant: made-up listings dropped (including real listings no tool returned), made-up prices removed, quotes identical to checkout with nothing reserved, bad tool arguments rejected, malformed or refused output.
  - Provider assistant: isolation and no customer personal data in tool output.
  - Listing drafts: only the provider's own listing, prices removed, nothing saved.
  - Recognition: no saving, the confirmation requirement, ownership and file checks before any AI call.
  - Insights: rule signals, reviews, and briefings without personal data.
- **`tests/e2e/ai.test.ts`:** 6 tests over HTTP against the production build.
  - Role and ownership checks on every endpoint, plus the cross-site request block.
  - The guardrails end to end.
  - Photo flow: confirmation required, booked capacity still enforced, non-images rejected before AI.
  - Kill switch, and clean errors when the AI provider fails.
- **`tests/e2e/responsive.test.ts`** also covers `/assistant`, `/provider/assistant` and `/admin/ai`.

**Not yet verified:** real OpenAI output quality and latency with your chosen model, including whether it follows the tool and output formats reliably. To check, set `OPENAI_API_KEY` and `OPENAI_MODEL` in `.env.local`, try each feature, and watch the outcome counts on `/admin/ai`.
