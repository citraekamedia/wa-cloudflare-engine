# v0.3.2 — Sales Assistant Backend Preview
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

## Optional Gemini classification
Gemini is disabled by default, and deterministic commands and FAQ matching
work without an API key. Do not enable billing; choose a model available on
the Free tier of your own Google AI Studio project. Set Cloudflare **runtime**
secrets GEMINI_API_KEY and GEMINI_MODEL (the model ID as listed in your AI
Studio; no model is assumed). Then opt in via chatbot settings. Model IDs and
Free tier limits can change. No new Gemini project or credentials were created.

The classifier receives at most 400 characters of an unmatched customer text,
not the separate customer ID/JID/phone or order records. Text containing obvious
long digit sequences, email marker or certain sensitive words is skipped;
this is imperfect and not a guarantee of PII removal. Do not enable external
classification without appropriate customer notice/consent and reviewing
Google's data-use terms. The dashboard asks for confirmation. Use only test
data until privacy controls are in place. The code caps attempted classifications
at 100/day per single DO (UTC), and calls the API with a 6-second timeout.
No guarantee that this cap fits an external model's Free allowance. Gemini
can return only catalog/search/FAQ/unknown intents; responses are validated.
The engine generates actual product lists, prices, stock and FAQ answers
locally from stored information. Model output cannot add cart items,
confirm orders, mutate any stored state or send arbitrary generated prose.
Gemini authentication, model availability, quota and external request remain
unverified; local tests mock the provider.

Official references:
- https://ai.google.dev/gemini-api/docs
- https://ai.google.dev/gemini-api/terms
- https://ai.google.dev/gemini-api/docs/pricing
