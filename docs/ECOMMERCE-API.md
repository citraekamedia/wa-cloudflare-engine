# WA Cloudflare Engine v0.3.0 — Ecommerce Backend Preview

## Deploy and storage
The existing Worker, SESSION binding, SQLite Durable Object class, migration v1,
session name and API_TOKEN are unchanged. This release stores commerce records
under the separate ec: namespace of that same SQLite-backed Durable Object.
No D1 resource or database ID is created. This is a deliberate initial deployment
choice to avoid breaking GitHub automatic deployment with a nonexistent D1
binding. Moving ecommerce tables to D1 is a separate future migration after a
real free-tier database is available. No paid services are required.

Frontend clients should call the backend through their own trusted server/BFF;
never ship API_TOKEN to a public website or embed it in frontend JavaScript.
All endpoints below require Authorization: Bearer API_TOKEN. The technical
dashboard remains same-origin, protected, and uses token in memory only.
There is no public storefront, per-customer login, payment gateway, CORS
wildcard, multi-tenant access, Gemini integration, media automation or broadcast.

## Versioned API
All paths below are prefixed by /api/v1; JSON requests and responses.
Errors are JSON with error field. List endpoints support ?limit=50&cursor=...
and returns items plus nextCursor. Lists are ordered by storage key, not by
last-updated time. Frontend should render data safely.

| Method | Route | JSON / behavior |
|---|---|---|
| GET | /overview | Combined status, diagnostics, delivery metadata |
| GET | /products | List products |
| POST | /products | name, description (optional), price (integer IDR), stock (integer), active (optional) |
| GET | /products/:id | Read product |
| PUT | /products/:id | Update product fields |
| DELETE | /products/:id | Soft disable, does not delete historic orders |
| GET | /customers | List customer records |
| POST | /customers | name, phone (international digits) — upsert by phone |
| GET | /customers/:id | Read customer |
| GET | /carts/:customerId | Get cart |
| PUT | /carts/:customerId | items: [{productId, quantity}] — replace entire cart |
| GET | /orders | List orders |
| POST | /orders | customerId; Idempotency-Key header required (one new key for each intentional order) |
| GET | /orders/:id | Read order |
| PUT | /orders/:id/status | status: confirmed, fulfilled, cancelled |
| GET | /chatbot | Read settings |
| PUT | /chatbot | enabled, welcome, fallback (optional empty string) |
| GET | /events | Incoming-message event feed, cursor pagination |

Example checkout (server-side only):
```http
POST /api/v1/orders
Authorization: Bearer YOUR_SECRET
Idempotency-Key: order-attempt-001
Content-Type: application/json

{"customerId":"pn-6281234567890"}
```
Stock and prices are checked from authoritative products within a transaction;
no client-supplied totals. Checkout reserves stock and clears cart. Cancel
restores stock exactly once. Reuse the same idempotency key after network
uncertainty. Orders remain pending until an administrator confirms them;
confirmation is not an electronic payment receipt. No automatic WhatsApp
order notification. Product delete is a soft disable.

## Incoming messages and chatbot
Only personal notify text messages are captured, deduplicated against the
existing inbox. A known phone uses pn- ID; otherwise LID remains opaque.
A later PN/LID mapping may require customer merge (not implemented yet).
The chatbot is OFF unless enabled explicitly via the protected API. Recent
incoming messages (within five minutes) can trigger exact greeting/menu
keywords or catalog (up to ten active, in-stock products from first 50
products). Optional fallback is configurable. No automatic retries of replies
with uncertain outcome. Initial bot only answers text, does not autonomously
take orders or use an AI model. Event feed records inbound text and customer
identifiers; restrict access to authorized operators and use test data.
Retention/deletion workflows are not yet provided.

## Optional signed webhook
Runtime secrets WEBHOOK_URL and WEBHOOK_SECRET (at least 32 characters) are
both required. Leave unset to disable. Only configure HTTPS destination
under your control. Incoming event payload includes inbound text and customer
identifiers, so set the destination only with appropriate authorization.
POST JSON, X-WA-Event-ID, X-WA-Timestamp (Unix seconds), X-WA-Signature
sha256=hex(HMAC-SHA256(secret, timestamp + "." + raw_body)).
Receiver must verify signature constant-time, timestamp freshness and dedupe
by ID. No redirects; timeout 5s; best-effort one attempt. Persisted event feed
can be used to reconcile missed callbacks. No promise of exactly-once delivery.

## Free quota and recovery
Since v0.7.5 the visible dashboard polls one combined endpoint every 30 seconds
when online (~2,880 requests per 24-hour open tab; formerly ~8,640), 60 seconds
when offline/blocked, and 10 seconds while connecting/QR/recovering/retrying.
Errors back off to 30/60/120 seconds; hidden tab polling stops.
The recovery cron runs every two minutes (~720 invocations/day rather than
1,440); existing per-session alarms and retry deadlines are unchanged.
These are theoretical counts, excluding user actions/QR; monitor actual
Workers/DO usage in Cloudflare. Runtime savings counters reset on instance
restart and do not claim to measure account-wide Cloudflare quotas.
Transient disconnects receive existing six bounded backoff retries, then up
to three 30-minute recovery cooldown cycles. Permanent failure codes stop;
manual stop disables automatic recovery. Stable connection resets the counters.
No changes to actual account plan or limits. A continuously active session
still incurs DO duration; 24-hour live soak remains needed.

## Integration next steps
Connect the ecommerce frontend through server-side adapter to these APIs.
D1, Gemini, payment and end-to-end customer checkout remain separate phases.

### Digital catalog fields (v0.5.0)
Product POST/PUT accepts optional `digitalType` (empty, Software, Ebook, Template, Kursus, Lisensi, Jasa digital, Lainnya), `platform` (100 chars), `license` (100 chars), `delivery` (160 chars), `demoUrl` (500 chars, HTTPS without URL userinfo) and `unlimitedStock` (boolean). Keep numeric `stock` (0 for a new unlimited item); old products without the flag remain limited. PUT merges omitted values. Dashboard requires the matching backend version before writing.
For unlimited items, checkout does not decrement stock; order lines record `stockReserved:false` so cancellation cannot inflate stock after changing the stock mode. Old finite order lines retain their original behavior. DEMO n returns the public demo URL for an available item in the current customer's unexpired selection. Never store private paid-download URLs or secrets in demo fields. No automatic fulfillment or payment verification.
