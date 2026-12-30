# Actual test results — 2026-12-29
Environment: Node v24.24.0, npm 11.21.3, Wrangler 4.177.0, Workers local workerd 2026-12-17.
- npm test: 9 passed, 0 failed. Includes 7 policy tests and 2 mocked WebSocket transport tests.
- npm run typecheck: exit 0.
- npm run build: dry-run succeeded, total upload 8908.24 KiB / gzip 1400.40 KiB. No actual deployment.
- Local workerd smoke: /health 200, /status unauthenticated 401, /status authenticated 200, /probe 200 (crypto:true and storage:true), /inbox 200, /send offline 409. The local sandbox initially prevented os.networkInterfaces(); a temporary test-only loopback shim allowed Wrangler startup. This does not change application source and is not needed on a normal system.
- npm audit --omit=dev: no known advisories reported on audit date; not a security guarantee.
- Real WhatsApp outbound upgrade / QR / pairing / live messaging / restart reconnect / production Cloudflare deployment / Free CPU and 24h usage: NOT TESTED. No account used or modified; no paid service enabled.

## Retest 2026-12-30 — GitHub deployment configuration
- npm test: 9 passed, 0 failed.
- npm run typecheck: exit 0.
- npm run build: dry-run succeeded; custom build executed pinned patch; 8908.24 KiB upload / gzip 1400.40 KiB.
- No cloud deployment or live WhatsApp test performed.

## v0.2.0 — online test dashboard (2026-12-30)
- Unit tests: 12 passed; TypeScript check passed.
- Wrangler dry-run: 8984.23 KiB upload (1418.30 KiB gzip), existing SESSION binding and SQLite migration unchanged.
- Local workerd HTTP smoke: dashboard HTML/CSS/JS and health 200; all nine protected routes rejected missing token (401); authenticated status, probe (crypto:true, storage:true), diagnostics, inbox and offline disconnect returned 200; QR SVG when offline and send offline returned 409. Local-only sandbox networkInterfaces shim used again.
- Synthetic QR SVG generation passed; browser interaction and actual WhatsApp QR, send/receive, reconnect and 24-hour Free runtime remain unverified. No live messaging performed; no cloud paid service configured.


## v0.2.1 — Connection Stability (2026-12-30)
- User-reported v0.2.0 production evidence: QR and pairing succeeded; inbox received text from a LID; send returned submitted. Repeated 428 around 20 seconds; 515 during pairing. No actual delivery ACK established by that report.
- Investigation: old adapter passed an automatic timeout signal into Upgrade fetch. The observed interval is consistent with post-upgrade cancellation but does not conclusively establish the cause. New adapter clears handshake timeout at response, aborts pending upgrade on manual stop; Baileys connection timeout 45s and keepalive 25s. Backoff reset requires 60s stable connection; 515 first retry accelerated; max six consecutive retry attempts. Raw transport close/error logged separately.
- npm test: 19 passed, 0 failed, including mock transport timeout/cancel, retry, receipt progression and LID tests.
- npm run typecheck: exit 0.
- Wrangler dry-run: 8993.82 KiB upload / 1420.52 KiB gzip. Existing SESSION SQLite migration unchanged.
- Local workerd HTTP smoke: 24 checks passed. HTML/CSS/JS, health version 0.2.1, 11 protected routes rejected missing token, status/uptime, probe, delivery, inbox, logs, offline QR/send rejection, stop and repeated probe. Test-only temporary secret and networkInterfaces loopback shim. No outbound WhatsApp connection.
- Production v0.2.1 pairing/reconnect/ACK and 24-hour Free soak remain unverified. No billing or Cloudflare account changes; no stored session deletion. Delivery retains last 50 submissions, no auto-resend; runtime uptime/reconnect count reset on instance restart.


## v0.3.0 — Ecommerce Backend Preview (2026-12-30)
- Unit tests: 23 passed, including transactional checkout, idempotency, rollback, cancellation, LID capture/dedupe, chatbot opt-in and signed webhook mocks.
- TypeScript check: passed. Wrangler dry-run: 9011.15 KiB upload / 1424.70 KiB gzip, existing SESSION binding and migration unchanged.
- Local workerd: 32 HTTP checks passed (auth rejection for 7 ecommerce paths, health, repeated runtime probe, combined overview, disabled bot, product/customer/cart creation, list pagination, checkout rollback and stock validation, successful order, same idempotency key, cart clearing, cancellation repeated, invalid transition, product soft-disable, empty events, offline send rejection). Local-only secret and networkInterfaces shim, no WhatsApp connection.
- Commerce uses ec: records in existing SQLite-backed DO, not separate D1. No binding or resource created. No paid service enabled, no live webhook sent; no production connection, checkout, bot or 24-hour soak verified.
- Auto recovery and combined overview added; actual reconnect/usage and webhook destination remain production test items.

## v0.3.1 — Dashboard compatibility hotfix (2026-12-30)
- User reported generic Not found while WhatsApp remained online. The actual failing endpoint was not captured; mixed Worker/DO versions or missing route are plausible, not confirmed.
- Dashboard fallback on overview 404; optional legacy panel 404 handled separately. Other HTTP failures remain visible with path and code. Polling warnings no longer overwrite action feedback. Four new VM-based dashboard tests (combined, legacy, missing optional panel, 503).
- Unit tests: 27 passed; TypeScript check passed; Wrangler dry-run succeeded, 9012.74 KiB upload / 1425.21 KiB gzip.
- No changes to stored WhatsApp credentials, migration, API_TOKEN, or account plan. Actual Cloudflare deployment and production diagnostic still require user verification.

## v0.3.2 — Sales Assistant Backend Preview (2026-12-30)
- 30 unit tests passed, including catalog search, session-specific cart,
  explicit confirmation, duplicate confirmation idempotency, changed price
  invalidates quote, FAQ matching and mocked Gemini allowlisted intent/PII skip.
- tsc passed; Wrangler dry-run 9027.01 KiB upload / 1429.42 KiB gzip.
- 24 local HTTP checks passed: version, technical product/chatbot screen assets,
  protected FAQ/chatbot endpoints, combined status, runtime probe, disabled bot,
  FAQ save, HTTPS catalog link validation, settings, product category,
  customer/cart, order idempotency and stock, cancellation, offline send reject,
  bot disable and repeated probe.
- Actual WhatsApp conversation, media delivery, Gemini API credentials/model,
  AI quota and production deployment remain unverified. No production order or
  message was created, no external API invoked. Existing SESSION migration and
  API_TOKEN unchanged. No paid services, frontend site or D1 created.

## v0.3.3 — Always-on recovery watchdog (2026-12-30)
- User reported Offline with session enabled and zero reconnect/retry in screenshot v0.3.1; possible restart of in-memory DO state or waiting for existing alarm, not proven.
- One minute Cron Trigger + existing alarm; private internal route rejected at public Worker, durable retryAt and cooldown respected, unexpected restart bounded, manual disable remains authoritative. Status indicates Auto Recovery and last watchdog when available.
- 34 unit tests passed (4 new recovery decision tests), typecheck passed, Wrangler dry-run 9031.40 KiB upload / 1430.38 KiB gzip.
- 10 local workerd HTTP checks passed including actual simulated scheduled event using --test-scheduled, disabled session remains offline/non-recovered, internal route rejected both with/without token, runtime probe storage passes.
- No live WhatsApp pairing or reconnect invoked, production Cron propagation and 24-hour duration/usage remain unverified. Existing SQLite migration and API_TOKEN retained. One Free cron slot requested in config; no paid plan or new paid service configured.

## v0.3.4 — Product Photo Catalog Preview (2026-12-30)
- User confirmed receiving automatic text reply, but no image; v0.3.3 only sent text.
- Unit tests 37 passed, including JPEG validation, metadata preservation,
  photo plan opt-in and bound, daily cap and isolated patched fetch uploader.
- TypeScript passed; Wrangler dry-run 9044.29 KiB upload / 1434.25 KiB gzip.
- Local workerd 18 HTTP checks passed including actual Baileys encrypted media
  preparation and protobuf encoding with mock upload, token protection,
  invalid image rejection, valid image upload/read/delete, product update
  preservation, catalogImages setting, health and existing storage probe.
- No real WhatsApp upload in local tests, no actual recipient photo verified.
  No session/token/migration/cron changes, no paid services/new external storage.

## v0.3.5 — Photo save verification (2026-12-30)
- User reported photo not saved; production root cause not confirmed. Explicit
  save, readback byte comparison, metadata verification, authenticated preview,
  and storage diagnostics added.
- 39 unit tests passed; TypeScript passed; Wrangler dry-run 9048.62 KiB upload /
  1435.48 KiB gzip.
- 13 local workerd HTTP checks passed, including 492261-byte JPEG upload and
  exact readback, metadata, logs, unauthorized access, deletion and media probe.
- Live deployment, user image and actual WhatsApp delivery remain unverified.
  Existing session, API_TOKEN, SQLite migration, and Free-only configuration retained.

## v0.3.6 — Interactive catalog preview (2026-12-30)
- User confirmed individual catalog photos received. Added opt-in native
  interactive carousel (2–3 cards), existing text/photo mode, KATALOG FOTO
  fallback, per-selection expiring detail and add-one-to-cart buttons.
- 41 unit tests passed, including old photo path, bounded carousel selection,
  stale action rejection and atomic shared media quota. TypeScript passed.
  Wrangler dry-run: 9057.39 KiB upload / 1437.58 KiB gzip.
- 10 local workerd HTTP checks passed: dashboard/health/status, access control,
  real Baileys encryption of three synthetic cards with mock upload,
  protobuf encoding, interactive reply extraction and biz node, original
  media probe, bot format save/read and invalid configuration rejection.
- Real WhatsApp carousel relay/display/button taps on phone and live CPU
  consumption remain unverified. No actual recipient was contacted by tests.
  Existing session, secrets, storage migration, cron and Free-only config retained.

## v0.3.7 — Isolate incoming catalog messages (2026-12-30)
- User reports carousel and KATALOG FOTO did not reply. Production root cause
  remains unconfirmed. Ordinary and ephemeral text bypass interactive parser;
  malformed and unrelated interactive responses are ignored. App processing
  errors are logged without changing websocket status. Request diagnostics
  distinguish stale/offline/no reply/processing failure, without message text.
- 43 unit tests passed (including ordinary/ephemeral catalog messages and
  malformed native responses), TypeScript passed, Wrangler dry run
  9056.60 KiB upload / 1437.50 KiB gzip.
- Eight local workerd HTTP checks passed: health/dashboard/status, existing
  media and carousel synthetic encryption/protobuf probes, unauthenticated
  access rejected, bot settings save/read. Actual WhatsApp message upsert,
  live delivery, and deployed worker still require user's live test.
- No new storage, cron, secret, or paid service changes.

## v0.3.8 — Gemini 3.5 Flash-Lite sales chat (2026-12-30)
- Pin Gemini Developer API model gemini-3.5-flash-lite; read-only intent and
  conversational replies, real catalog/FAQ facts resolved by engine, existing
  selection context, no AI mutation tools. Optional activation, local daily/
  minute limits and cooldown, synthetic test and non-secret status.
- 46 unit tests passed including mocked pinned-model calls, sensitive message
  skip, invalid generated price rejection, selection-based natural query with
  stored pricing, chat replies and quota checks. TypeScript passed; Wrangler
  dry run 9063.42 KiB upload / 1439.75 KiB gzip.
- 11 local workerd HTTP checks passed: dashboard/health/status, protected AI
  status/test, missing key without external request or spending quota, chatbot
  settings, previous media and carousel probes.
- No live Gemini key, provider response, billing state, deployed worker or
  WhatsApp AI conversation verified. Model Free tier listed by official
  pricing docs; eligibility/rate limits depend on the user's project.
- Existing session, secrets, SQLite migration, cron retained; no paid
  services or cloud credentials created. Free tier data-use notice in UI.

## v0.3.9 — Gemini timeout diagnostics (2026-12-30)
- User reported ai_test_timeout_or_network and ai_timeout_or_network in live
  diagnostics; earlier code did not distinguish timeout from fetch errors.
- Explicit AbortController for fetch and body, 25-second generation timeout,
  12-second authenticated model metadata GET without generation, safe elapsed
  time and HTTP/network diagnostics; no retry or alternate model. Both tests
  use existing daily/minute budget. No settings or credential changes.
- 47 unit tests passed, including simulated DNS failure, abort timeout, HTTP
  failure and metadata GET. TypeScript passed; Wrangler dry run
  9066.80 KiB upload / 1440.61 KiB gzip.
- 10 local workerd HTTP checks passed, including dashboard/status, protected
  connectivity route, missing-key path with no quota use, media and carousel
  probes. No real Google request, no live API response or deployed production
  verification; the original network failure cause remains unconfirmed.

## v0.3.10 — Workers fetch redirect compatibility (2026-12-30)
- User reports both Gemini metadata and generation "network other · 0.0
  detik". Runtime compatibility date 2026-12-01 predates the default
  fetch_redirect_error flag (2026-12-22). Cloudflare docs describe immediate
  rejection before network I/O with redirect:error on the earlier date.
- Reproduced in actual local workerd: constructing Request with redirect:error
  throws TypeError, redirect:manual succeeds. Changed Gemini and webhook to
  manual with explicit non-2xx rejection (no credential forwarding).
- 48 unit tests passed; TypeScript passed; Wrangler dry-run
  9066.80 KiB upload / 1440.62 KiB gzip.
- Four extra workerd regression checks passed using the pinned Miniflare and
  local outbound service simulation: reproduce old option, metadata GET,
  generation POST, and reject 302 without following it. Reproduce locally
  with node scripts/test-gemini-runtime.mjs (no real network or key).
- No real provider key/request, deployed worker, or WhatsApp AI reply verified.
  Production may have additional issues after this fix. Existing compatibility
  date, sessions, credentials, migration, watchdog and Free plan unchanged.

## v0.3.10 — Installation lockfile hotfix (2026-12-30)
- Cloudflare build failed at Installing; full remote npm error not supplied.
  GitHub diff and original v0.1.0 lockfile revealed release-number replacement
  mistakenly modified three third-party entries and one dependent pin.
- Restored every non-root package entry exactly from the original lockfile:
  real-require 0.2.0, youch-core 0.3.3 and trace-mapping 0.3.9 plus dependent
  trace-mapping pin. Original and current root dependency sets are identical.
  Kept engine root version 0.3.10. Added lockfile metadata regression test.
- npm ci --dry-run --offline --ignore-scripts succeeded (127 packages).
  Full isolated offline npm ci could not download zod from empty npm cache;
  real clean install on Cloudflare remains to be verified.
- 49 unit tests, TypeScript and Wrangler build on preinstalled packages passed
  (9066.80 KiB / 1440.62 KiB gzip). No runtime code or configuration changes.

## v0.3.11 — Grounded recommendation fallback (2026-12-30)
- User confirmed live connectivity and Gemini synthetic test passed, but
  "Ada rekomendasi makanan lainnya?" returned generic fallback. Actual
  model response/error for that chat not provided; reason unconfirmed.
- Improved prompt for general recommendations. When model is unavailable,
  returns unknown, generic chat, or unmatched search, use local product/
  category lookup for recognized shopping queries, retaining ordinary
  fallback for unrelated or sensitive input. Never creates orders by AI.
- 50 unit tests passed including the exact question with mocked unknown,
  provider error, named product and unrelated query. TypeScript passed;
  Wrangler dry run 9068.44 KiB upload / 1441.07 KiB gzip.
- All 127 non-root npm lock entries verified identical to original metadata.
  Root release versions changed only. Live Gemini/WhatsApp retest pending;
  local fallback is deterministic and not claimed as generated AI prose.

## v0.4.0 — AI Sales Assistant Pro (2026-12-30)
- 54 tests passed: previous regressions plus persona validation/compatibility,
  memory consent/expiry/isolation, handoff/resume, and mock Gemini context.
- TypeScript passed; Wrangler dry run 9076.47 KiB upload / 1443.17 KiB gzip.
- Four local workerd compatibility checks passed with simulated Gemini:
  redirect mode, metadata, generation, reject redirect without following.
- Lockfile root versions only; dependencies and Wrangler config unchanged.
- No real WhatsApp session, Gemini key/request, or production deployment
  checked during development. No new bindings, migrations or paid features.
- Eight local full-worker checks with SQLite Durable Objects passed: health,
  dashboard, unauthenticated handoff rejection, persona write/read,
  FAQ write/read and empty handoff list, using a temporary test token.

## v0.4.1 — Product Manager (2026-12-30)
- Dashboard editing uses existing authenticated PUT/DELETE routes; archive and
  restore retain historical order lines. Product image removal uses existing
  image DELETE. Omit unchanged stock/fields so routine edits preserve current data.
- 56 tests passed including simulated dashboard edit/cancel/archive/restore/
  image removal and API order snapshot/archive/cart regression.
- TypeScript and Wrangler dry run passed (9080.45 KiB / 1444.06 KiB gzip).
  All non-root dependency metadata identical to original lockfile.
- Production browser, live WhatsApp and Cloudflare deployment not tested.
  No new bindings, migrations, billing or credentials.

## v0.4.2 — FAQ save reliability (2026-12-30)
- User reported unable to save a short FAQ; no production HTTP error supplied.
  Identified silent global busy guard and off-panel save feedback as possible
  UX causes. FAQ now uses its own operation guard and verified readback.
- 58 tests passed including simulated dashboard save while globally busy,
  failed PUT/GET with draft retained, validation, and exact FAQ sales reply
  without a Gemini call.
- TypeScript and Wrangler dry run passed (9083.44 KiB / 1444.88 KiB gzip).
  All non-root npm dependency entries still equal original lockfile.
- Eight actual local workerd SQLite FAQ checks passed using a temporary token:
  health, FAQ panel, auth rejection, valid PUT, response, GET readback,
  invalid PUT rejection and unchanged data after invalid request.
- Production cause and deployed save behavior not verified; no changes
  to credentials, data schema, Durable Object bindings, billing or sessions.

## v0.4.3 — Natural catalog no-match replies (2026-12-30)
- 61 tests passed: previous 58 plus natural-language single-call style selection,
  explicit miss synthetic request only, and invalid-style/free-budget fallback.
- TypeScript and Wrangler dry run passed (9087.17 KiB / 1445.73 KiB gzip).
  All non-root dependency metadata identical to the original lock.
- Four offline workerd Gemini compatibility checks passed. No live Gemini or
  WhatsApp request made; actual production deployment remains unverified.
- No binding, migration, credential, billing or quota-limit changes.

## v0.4.4 — Single product card + quantity buttons (2026-12-30)
- 64 automated tests passed: existing 61 plus one-send/fallback/uncertain
  delivery, quantity button parser, and full stock/cart/expired-token
  regression with one product/photo and KATALOG TEKS.
- TypeScript and Wrangler dry run passed (9092.09 KiB / 1446.62 KiB gzip).
- Actual local workerd full worker probes passed: authenticated card endpoint
  returns 1 card, 1 simulated upload, 3 native quick replies and valid biz node.
  Carousel regression returns 3 cards/3 mock uploads. No real network or
  WhatsApp client delivery/render verification; direct Node import of the
  Workers-patched Baileys WASM is not supported, hence runtime probe in workerd.
- No storage migration, session, secret, billing or quota-limit changes.

## v0.4.5
- 66 automated tests passed; TypeScript typecheck and Wrangler dry run passed (9095.16 KiB / 1447.31 KiB gzip).
- Local workerd authenticated API smoke test passed: health and Durable Object report 0.4.5, custom catalog replies round-trip through storage, single-product card probe returns one card/one mock upload/three buttons and a valid biz node.
- These are local tests, not real WhatsApp rendering or live delivery verification.
- Deferred Durable Object code update maximum delay set to 60 seconds; no change to existing storage migrations, secrets, billing or bindings.

## v0.5.0
- 68 automated tests, TypeScript and Wrangler dry run passed. Digital catalog tests cover field validation, product editing, unlimited checkout and cancellation after mode change, legacy limited inventory, demo selection, photo caption and checkout without shipping text.
- No new dependency, binding, storage migration, paid plan or production data changes. Real WhatsApp rendering/delivery requires live user testing.

## v0.6.0
- 71 automated tests passed; TypeScript and Wrangler dry run passed (9109.80 KiB / 1450.88 KiB gzip). No dependency or binding changes.
- Local full Worker/workerd smoke: health and backend both 0.6.0; authenticated AI settings write/read matched; card runtime probe passed old quantity card and new digital buy/demo/detail native-flow card using mock uploads.
- No live Gemini generation or WhatsApp client rendering/delivery was performed in these local tests. Production deployment and actual client interoperability must be verified separately.

## v0.6.1
- 74 automated tests passed; TypeScript and Wrangler dry run passed (9116.71 KiB / 1452.58 KiB gzip).
- Local workerd authenticated API smoke: both versions 0.6.1, unauthorized or incorrect confirmation rejected, reset accepted with stopped session, product/FAQ/bot storage unchanged, subsequent crypto/storage runtime probe passed. No live WhatsApp connection, QR scan, or production reset was performed.
- Unit tests verify bounded batched removal of auth keys/derived LID cache, old generation invalidation, interruption fence, explicit confirmation and business data preservation. No billing, migrations, binding or dependency changes.

## v0.6.2
- 74 automated tests passed; TypeScript and Wrangler dry run passed (9119.50 KiB / 1453.23 KiB gzip). Root lock version only; dependency metadata unchanged.
- Local full Worker/workerd: both versions 0.6.2, authenticated reset returns success immediately, fresh auth storage probe passes and test product/AI preferences preserved.
- Separate local SQLite-backed workerd harness seeded 3000 legacy auth keys and a v0.6.1 pending marker. Reset instantly opened new namespace; retired key cleanup deleted exactly 128 keys, next immediate cron attempt was throttled, active auth keys, fresh credentials and business record preserved. Unit test also seeds 6000 keys and protects subsequent active namespaces.
- Old Signal session keys remain isolated in storage until cleanup completes. No live WhatsApp QR scan, production reset, or actual production cleanup was performed.

## v0.6.3
- 75 automated tests passed; TypeScript and Wrangler dry run passed (9129.78 KiB / 1455.85 KiB gzip). Root lock version only, no dependency/binding/migration changes.
- Dashboard navigation tests cover unique HTML IDs, one visible page, active menu state, collapsed mobile menu state, AI tabs, and preservation of unsaved prompt when switching pages. Existing catalog/FAQ/reset/API tests pass.
- Local workerd verified both version identifiers, sidebar HTML, CSS/JS assets and CSP. A real desktop/mobile screenshot could not be captured because the local Chromium wrapper had no installed browser binary; responsive layout needs live visual verification.

## v0.6.4
- 76 automated tests passed; TypeScript and Wrangler dry run passed (9129.29 KiB / 1455.79 KiB gzip).
- Verified text/photo/carousel previews omit long descriptions and metadata; detail action returns full description and exact metadata with no media plan; customer-bound selection and legacy quantity IDs still work.
- Local full workerd card and carousel protocol probes passed with mock uploads. Actual WhatsApp rendering and delivery in production remain unverified for this release. No new dependencies or billing changes.

## v0.6.5
- 78 tests pass, including 110-product storage traversal with category filtering, page-token invalidation, 24-hour selection expiry and mixed-photo text fallback. TypeScript and Wrangler dry run passed (9132.13 KiB / 1456.50 KiB gzip).
- No new dependencies, storage migrations, or paid plans. Real WhatsApp rendering and delivery await production testing.
- Local workerd card and carousel protocol probes passed with mock uploads, including absence of the serialized technical footer.

## v0.6.6
- 81 automated tests pass: selected product follow-up, ambiguous selection clarification, fresh edits, unknown products, archive safety, AI profile context, verified extractive descriptions, no media or order side effects.
- TypeScript and Wrangler dry run passed. Local workerd health/status, AI status and card/carousel mock-upload protocol probes also passed before the final excerpt-validation tightening; real Gemini requests and WhatsApp replies in production remain unverified.
- No new dependencies, storage migrations, paid services, or changes to API_TOKEN or WhatsApp auth.

## v0.7.0
- 84 automated tests pass, including payment method validation/readback, customer-bound invoice codes, duplicate buy/claim handling, immutable account and price snapshots, finite inventory cancellation and dashboard form save.
- TypeScript and Wrangler dry run passed (9155.35 KiB / 1462.58 KiB gzip); local workerd authenticated payment save/readback and empty invoice list passed; unauthenticated access rejected. No real transaction or WhatsApp customer message was sent.
- Existing storage binding, auth credentials, secrets and dependencies unchanged. Production invoice delivery and manual verification UI need live user testing.

## v0.7.1
- 86 automated tests pass, including stage order, customer-bound notification, deduplication, offline manual retry, uncertainty suppression and current status lookup.
- TypeScript and Wrangler dry run passed (9162.02 KiB / 1464.21 KiB gzip). Local workerd version, authentication and missing-invoice notification guards passed. Sender tests used mocks; real WhatsApp notification delivery remains unverified.
- No new dependencies, paid services, storage migrations or session/secret changes.

## v0.7.5 — Stability & Optimization (2026-12-30)
- Baseline v0.7.4: 94 tests passed. v0.7.5: 103 tests passed, including private PN/LID dedup, legacy raw keys, contact write throttling, auth generation fencing and no-op suppression, per-customer serialization, takeover guard, safe bounded notice retry, polling backoff and runtime counters.
- TypeScript and Wrangler dry-run passed (9193.14 KiB upload / 1471.79 KiB gzip); 202 non-root lockfile entries remain unchanged.
- Full bundled Worker/Miniflare local SQLite smoke passed 14 endpoint checks using a synthetic token and blocked outbound service: public/backend version, protected routes, runtime counters, crypto/storage, invoice list, handoff save/read and definitely-offline notification, rate limit and send rejection. Wrangler dev's local HTTP listener was blocked by the execution environment's network-interface enumeration; the direct Miniflare full-bundle test passed instead.
- No live WhatsApp login/message, Cloudflare deployment status, actual account quota, Gemini key, production data, or 24-hour uptime verified. Savings are runtime counts/estimates and not measured account billing. No changes to installed production data/secrets, SQLite binding/migration, or dependency pins.

## v0.8.0 — Smart CRM (2026-12-30)
- Baseline 103 tests; 117 tests passed, 0 failed, including contact creation/edit/duplicate/identity preservation, tag validation, opt-in onboarding and skip, human takeover guard, monotonic automatic pipeline with lock and disable, payment claim vs verification, history isolation and bounded pagination, optional outgoing recording and real route mocks, dashboard VM profile/settings save/readback and on-demand history.
- TypeScript check passed; Wrangler dry run passed (9227.01 KiB upload / 1481.38 KiB gzip). Dependency pins and non-root lock entries unchanged; existing SESSION binding and SQLite migration unchanged.
- Full bundled Worker local SQLite smoke passed with synthetic credentials and blocked outbound network, including existing invoice/handoff routes, offline send guard, CRM authentication, settings save/readback, contact creation, duplicate rejection, profile save/readback, stage/tag filter, incoming/outgoing/order history, invalid stage rejection.
- No live WhatsApp messages, production data access, credentials/secret resets, Cloudflare paid settings, actual quota consumption or 24-hour soak test performed. Existing customers without a stored stage start at Prospek; legacy order history is read, not backfilled. Name prompts and outbound recording are optional, disabled by default.

## v0.9.0 — Smart Follow-Up & Automation (2026-12-30)
- Baseline v0.8.0: 117 tests. v0.9.0: 135 passed, 0 failed, including explicit opt-in/opt-out/revocation, stale events, verified identity, idempotent settings and scheduling, atomic inbound cancellation and dedup, media cancellation, WIB window, send-time guard, invoice transition/claim, post-sale, per-contact cooldown, daily and per-tick caps, bounded queue, restart/concurrent claim/uncertain and offline no-resend, optional CRM history and dashboard VM settings/consent/queue/history.
- TypeScript passed. Wrangler dry-run passed (9273.13 KiB upload / gzip 1492.12 KiB); root version changed, 202 non-root lock entries unchanged. SESSION SQLite and cron configuration unchanged.
- Full bundled Worker local Miniflare SQLite smoke passed: existing runtime/CRM routes, authenticated follow-up settings read/write/no-op validation, queue and history, manual-only contact consent/schedule reject, no public run endpoint, offline send guard. Synthetic token and blocked outbound service; no actual WA/Gemini requests.
- No production consent records, WhatsApp messages, production data/credentials, account plan, or quota changed intentionally by local testing. Module disabled by default. Live delivery/receipts, actual Cloudflare quota and 24-hour soak not verified.

## v0.9.5 — Multi-Purpose Business Catalog (2026-12-30)
- npm test: 144 passed, 0 failed (135 regression + 9 additional business-module/dashboard tests). Digital legacy records, module-scoped products/cursors, field validation, separate retail cart and stock, old invoice status/payment, revision guards, isolated FAQ, cancellation of queued follow-ups, consultation modes, CRM/handoff, inquiry state transition, and Finance without Gemini verified with synthetic data.
- npm run typecheck: exit 0.
- Wrangler build dry-run: 9301.71 KiB upload, 1498.83 KiB gzip; SESSION Durable Object binding/migration unchanged. No dependency package changes.
- Bundled Worker smoke (Miniflare + SQLite): passed authenticated/unauthenticated module API, legacy default/new product isolation, FAQ isolation and stale revision, no consultation cart, switch disables follow-up, restore digital; all previous auth, CRM, handoff, offline, follow-up checks passed.
- Actual browser, real WhatsApp/QR/pairing, live customer delivery, ongoing production usage and quota soak were not tested. No production sample data, session reset, paid service or live messages created.
