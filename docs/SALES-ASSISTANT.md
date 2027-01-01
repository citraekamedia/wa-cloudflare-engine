# v0.3.2 — Sales Assistant Backend Preview

**Kontrak terkini v0.9.9 Stage 7 (draft):** lihat [Commercial Hardening](CLIENT-COMMERCIAL-HARDENING.md). Gemini Free hanya memilih gaya untuk topik sintetis dari allowlist; pelanggan harus memberikan persetujuan dengan `PRIVASI AI` lalu `SETUJU AI`, dapat mencabut via `STOP AI`. Isi chat, katalog, FAQ, instruksi bebas dan memori tidak dikirim. Jawaban fakta dan semua transaksi lokal. Bagian versi historis di bawah tidak berlaku untuk perilaku Gemini terkini.
The same Worker, SESSION binding, migration and API_TOKEN are retained. No new
resource, billing, deployment secret, AI account or external frontend is created.
This is a backend with technical test controls on the existing dashboard.

## First live test
1. Open the deployed dashboard, log in with existing API_TOKEN.
2. In Uji katalog ecommerce, add a test product (e.g. Kopi, Minuman, Rp20000,
   stock 10). Click Muat produk to inspect.
3. In Uji chatbot penjualan click Muat pengaturan, enable chatbot, save.
   Only enable during testing on a number belonging to you.
4. From a separate consenting test WhatsApp account send:
   - KATALOG (numbered active, in-stock products)
   - CARI kopi (optional keyword search)
   - TAMBAH 1 2 (two units of selection 1)
   - KERANJANG (preview cart)
   - CHECKOUT (quote with exact item total, excludes shipping)
   - KONFIRMASI followed by the displayed 8-character confirmation token
   - BATAL cancels current quote, not an already created order.
5. GET /api/v1/orders from a trusted server to verify the new pending order;
   manage status via API as documented in ECOMMERCE-API.md.
6. Turn off the chatbot after testing if this is a live business number.

Selections are per customer and expire after 15 minutes. Quotes expire after
10 minutes. Changing cart, product pricing or inventory invalidates the quote
if fulfillment or the quoted details no longer match. The order and reserved
stock are committed atomically; duplicate confirmation returns the same
order. An oversized summary requires admin help instead of hiding items.
No payment or shipping is automatically charged. Admin confirmation/fulfillment
still required. No automatic proactive messages, broadcast, media upload,
or native WhatsApp product cards. Optional HTTPS catalog URL in bot settings is
a link to a future storefront, not a storefront created by this release.

## API additions
- POST/PUT /api/v1/products now accept optional category (maximum 80 chars).
- PUT /api/v1/chatbot accepts existing enabled/welcome/fallback plus
  catalogUrl (HTTPS or empty) and aiEnabled (boolean).
- GET /api/v1/knowledge returns {items:[{id,question,answer}]}.
- PUT /api/v1/knowledge replaces the FAQ list: {items:[{question,answer}]}.
  At most 30 entries, question max 160 chars, answer max 800. Bearer required.
- Existing products/customers/carts/orders/events/overview endpoints preserved.
- Catalog searches are bounded to the first 100 product records by storage key
  and the first 8 available matches; pagination/search index comes later.
- Number/JID/LID customer identity rules remain the same. A later phone-to-LID
  mapping may require manual customer merge, not implemented yet.

## Optional Gemini 3.5 Flash-Lite sales chat (v0.3.8)
Disabled by default. Set only GEMINI_API_KEY as Cloudflare runtime Secret using
an eligible Google AI Studio Free project with billing disabled. The engine
pins gemini-3.5-flash-lite; old GEMINI_MODEL overrides are ignored. No project,
credential or billing change is made by GitHub deployment. In the dashboard,
enable Gemini, save and run Tes Gemini AI. The test uses one synthetic request
and never sends WhatsApp messages or reads customer data. Cek konfigurasi Gemini
shows model, key presence, local usage and cooldown without returning the key.

Gemini sees text (max 400 chars) plus up to 16 product/category labels, 12 FAQ
question labels and eight current selection names; no separate customer IDs,
JIDs, keys, prices, payment details or orders. Sensitive text heuristics are
imperfect: Google Free usage may be used to improve Google's products; obtain
customer consent and do not use personal data in this test deployment. Model
selects catalog/search/FAQ or generates a short non-factual conversational reply.
Engine reads real prices, stock and FAQ answers from storage. Only explicit
local commands can change a cart or confirm an order. Model has no tools.

Shared local cap 100 requests/day UTC and 5/min, including test and model connectivity check; 25-second
timeout and 5-minute cooldown after HTTP 401/403/429, no automatic retries.
These are conservative application limits, not guaranteed Google quotas.
If external AI is unavailable, the bot replies with configured fallback or
a brief instruction to use KATALOG. A model metadata GET with a 12-second timeout helps distinguish routing and generation delays, without generating tokens. No additional database or paid features.

Official references:
- https://ai.google.dev/gemini-api/docs
- https://ai.google.dev/gemini-api/terms
- https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite

## v0.4.0 — AI Sales Assistant Pro
The dashboard adds store/assistant names, friendly/professional/casual tone,
FAQ editing, and a human handoff list. Existing bot settings remain compatible.
The persona is bounded data, not an arbitrary system prompt. FAQ answers are
stored and served locally; only question labels go to Gemini. Plain greetings
use the configured welcome when AI is enabled; MENU/BANTUAN show commands.

Memory is off by default. Admin enables the option, and each customer opts in
with INGAT CHAT then SETUJU INGAT CHAT. Up to three previous AI-processed
question snippets (120 chars each) are retained for a fixed 30-minute window
per existing customer identity. Expired records are not used and are removed
on next memory access, not by a background cleanup job. LUPA CHAT deletes
memory and disables that customer's opt-in; it does not erase inbox/order
records. Ordinary AI still requires informed consent for Google processing.
Filtering is best effort, not reliable PII redaction. Avoid sensitive data.

ADMIN (also HUBUNGI ADMIN / BICARA DENGAN ADMIN / MINTA ADMIN) records a
handoff and pauses automatic replies for that customer; messages still enter
the inbox. The human replies from linked WhatsApp. BOT or the dashboard
resumes automatic replies. No new outbound admin notification or full agent
inbox is introduced. GET /api/v1/handoffs and DELETE /api/v1/handoffs/:customerId
are authenticated management endpoints; list pagination uses the existing
limit/cursor convention. Dashboard presents up to 50 requests per load.
No new paid services, storage bindings, migrations, or AI quota increase.

## v0.4.3 — Natural catalog misses
Gemini selects one of three approved phrasing styles (warm, concise,
professional); the engine supplies the grounded message and decides whether
to offer other catalog products or human help. It does not generate arbitrary
product or availability claims. Natural-language requests reuse the same
intent call, while direct KATALOG/CARI commands may use one synthetic style
request only when inventory lookup has no match (6-second timeout, shared AI
quota, no customer text, product labels or IDs in that synthetic request).
If disabled, missing key, quota reached, timeout or invalid response, the
engine replies in the configured tone locally. Successful catalog replies,
FAQ answers, prices, stock and transaction flows are unchanged.
Diagnostic ai_catalog_polished means Gemini selected a style;
catalog_polish_local means local wording was used with AI enabled.

### Configurable catalog replies (v0.4.5)
Under chatbot settings, configure the unmatched-product and empty-catalog replies separately. Nonempty custom replies are returned verbatim, without an AI rewrite; empty fields retain the existing fallback behavior. Older clients that omit these fields preserve previously stored values. Saving reloads the stored values for confirmation.

## v0.6.0 configurable sales assistant
Dashboard > AI Sales Assistant > Muat pengaturan. The optional `aiSystemPrompt` (2000 chars), `aiSalesInstructions` (1000), `aiClosingInstructions` (1000), and `handoffReply` (500) fields round-trip through the existing chatbot API; omitted values preserve stored settings. The first three are provider-visible preferences, not authorization for actions, and are bounded with the fixed engine rules. Never enter secrets, personal data or private download URLs. The synthetic Gemini test uses the saved preferences but not real customer messages.
Gemini sees bounded public product profiles for recommendation and may return a product-detail intent: the engine retrieves actual catalog facts and initializes a fresh, short-lived selection. Explicit selection and user-triggered buying are local. "Beli sekarang" or the digital card's buy action prepares a quote (one unit when the cart is empty); repeated clicks reuse the current valid quote rather than adding units. Other cart contents require review. A valid confirmation code and unchanged server-side price/stock are needed to create a pending order. Token-bound demo and buy actions cannot be used by another customer's selection. No auto payment, auto delivery or unsolicited follow-up.
