# WA Chatbot AI Sales Assistant v0.9.9 — kandidat review (draft)

**Stage 9 — license gap remediation and client readiness (draft):** 12 Stage 8 gap locations and 14 LGPL optional entries mapped to immutable upstream source/licensing evidence. Native supplier/recipe SBOM and actual dry-run component review remain incomplete for embedded/dynamic/all-platform scope. See [license readiness](docs/CLIENT-LICENSE-READINESS.md).

**Stage 8 — Commercial License & Signature (draft):** source ZIP includes deterministic CycloneDX lock SBOM and Third-Party Notices index; actual installed legal texts collect privately, detached Ed25519 review requires independent key fingerprint. See [commercial license guide](docs/CLIENT-COMMERCIAL-LICENSE.md). No license or release approval is inferred.

**v0.9.9 Stage 7 — Commercial Hardening (draft, NO-GO).** Mode Gemini Free dibatasi menjadi pemilihan gaya balasan sintetis dengan persetujuan kontak; katalog, chat, FAQ, instruksi bebas dan memori tidak dikirim ke Gemini. Backup dashboard terenkripsi secara lokal. Lihat [kebijakan dan batasan](docs/CLIENT-COMMERCIAL-HARDENING.md). Catatan versi lama di bawah merupakan riwayat, bukan kontrak AI terkini.

**Status kandidat:** belum rilis; produksi sebelumnya v0.9.8 tidak diubah oleh branch ini. Tidak ada auto-merge, deploy, reset sesi, data deletion atau upgrade berbayar. Lihat [final release gate](docs/RELEASE-GATE.md).

Production Hardening — kandidat rilis, belum dinyatakan siap komersial. Satu akun WhatsApp per instalasi, Baileys 7.3.1, TypeScript, Cloudflare Worker dan SQLite-backed Durable Object. Tidak membutuhkan binding atau layanan berbayar tambahan. Validasi perangkat nyata, penggunaan kuota, dan pengamatan stabilitas 72 jam tetap menjadi syarat rilis.

## v0.9.7 — Production Hardening
- Request body limits, security headers and fixed-size digest bearer authentication.
- Backup v2 SHA-256 integrity, read-only preview and business record/index validation; legacy backups remain unverified.
- Recovery cursor write reduction, expiry candidate filtering and shared health computation.
- Single-object duration estimate, not actual billed usage, and passive system diagnostics.
- No new paid services, bindings or scheduled jobs.

## v0.9.6 — Stability & Reliability
- Semua jenis produk aktif dapat muncul di katalog; jenis produk pada editor tidak membatasi katalog pelanggan.
- Monitoring kesehatan persisten dengan sampel dua menit dan cakupan 1/7/30 hari; bukan uptime kontinu.
- Delivery tracking AI, media dan notifikasi bisnis; submitted bukan bukti delivery. Tidak mengirim ulang hasil yang tidak pasti.
- Recovery notifikasi yang pasti belum dikirim, dengan batas percobaan dan cursor persisten.
- Pencarian katalog lintas halaman (maksimal lima halaman per permintaan) dan fallback lokal saat Gemini tidak tersedia.
- Masa berlaku invoice baru opsional 0–168 jam, default 0; stok dikembalikan secara atomik, laporan pembayaran terlambat tetap dicatat tanpa mengaktifkan kembali invoice.
- CI mencakup unit, typecheck, dry-run build, dan full-worker local runtime.

## Verifikasi sebelum produksi
1. Pastikan CI main hijau dan deployment Cloudflare sesuai commit.
2. Periksa /health dan backendVersion /status sama dengan versi target (0.9.9 untuk kandidat ini; produksi sebelumnya 0.9.8).
3. Periksa WhatsApp online dan watchdog tanpa mereset sesi; uji pesan hanya ke nomor uji berizin.
4. Uji katalog, keranjang, invoice dan handoff dengan data uji terisolasi; jangan gunakan pembayaran nyata untuk smoke test.
5. Amati stabilitas selama 72 jam; cek log dan kuota Free. Jangan klaim uptime kontinu dari sampel.

## Ecommerce Backend Preview
Dokumentasi [API v1 ecommerce](docs/ECOMMERCE-API.md): produk, pelanggan, keranjang, pesanan, chatbot opt-in dan event/webhook. Penyimpanan SQLite Durable Object yang sudah tersedia; belum ada binding D1. Backend-only, UI yang ada tetap dashboard pengujian teknis.

## Dashboard pengujian online
Buka URL workers.dev (root /). Masuk memakai API_TOKEN yang sudah dibuat sebagai runtime Secret Cloudflare. Token hanya disimpan di memori tab, tidak di URL atau browser storage. Klik Runtime Test, lalu Connect; QR muncul bila protokol berhasil, scan melalui Perangkat tertaut milik sendiri. Refresh Inbox dan Log Diagnostik. Test kirim hanya ke satu nomor uji berizin. Disconnect setelah selesai. Tidak perlu CMD.
Dashboard mencakup uptime, delivery, identifikasi LID serta jalur /qr.svg, /logs, /delivery dan /reconnect. API lama dan migration Durable Objects dipertahankan; tidak memerlukan layanan berbayar tambahan. Login, probe dan QR live tetap harus diuji pada Cloudflare.
 
## Persiapan (Windows tanpa admin)
Gunakan Node.js 24 LTS / versi Node 24 yang sudah terpasang. Ekstrak ZIP ke folder kerja baru. Jalankan CMD, bukan PowerShell jika kebijakan skrip memblokir npm.
```cmd
npm ci --ignore-scripts
npm test
npm run typecheck
npm run build
```
Build menjalankan patch versi terkunci pada node_modules lokal: loader WASM dan transport WebSocket. Jangan menjalankan Baileys yang sudah ditambal ini langsung di Node.js sebagai engine; gunakan runtime Cloudflare. npm ci mengembalikan paket asli. Tidak perlu install global.

## Uji lokal
Buat token acak dengan:
```cmd
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Buat file .dev.vars berisi API_TOKEN=token_acak_anda. Jangan commit file ini.
```cmd
npm run dev -- --ip 127.0.0.1 --port 8787
```
Buka CMD kedua di folder sama:
```cmd
set WA_ENGINE_URL=http://127.0.0.1:8787
set WA_ENGINE_TOKEN=token_acak_anda
npm run smoke
```
Smoke readiness hanya GET status/health dan uji akses internal; tidak menjalankan probe storage atau kirim pesan. Untuk uji online dengan nomor cadangan milik sendiri:
```cmd
curl -X POST "%WA_ENGINE_URL%/start" -H "Authorization: Bearer %WA_ENGINE_TOKEN%"
curl "%WA_ENGINE_URL%/status" -H "Authorization: Bearer %WA_ENGINE_TOKEN%"
npm run qr
```
QR hanya tampil jika server memberikan QR. Scan dari WhatsApp > Perangkat tertaut. Jangan kirim QR ke situs generator pihak ketiga atau membagikannya. Ulangi npm run qr apabila QR baru tersedia.
Setelah status online, kirim pesan dari telepon cadangan yang menyetujui pengujian, lalu:
```cmd
curl "%WA_ENGINE_URL%/inbox" -H "Authorization: Bearer %WA_ENGINE_TOKEN%"
curl -X POST "%WA_ENGINE_URL%/send" -H "Authorization: Bearer %WA_ENGINE_TOKEN%" -H "Content-Type: application/json" -d "{\"phone\":\"628XXXXXXXXXX\",\"text\":\"Uji koneksi\"}"
curl -X POST "%WA_ENGINE_URL%/stop" -H "Authorization: Bearer %WA_ENGINE_TOKEN%"
```
Ganti nomor placeholder dengan nomor uji yang berizin dalam format internasional angka saja. Status submitted bukan bukti delivered; periksa Delivery pesan uji. Server ACK berbeda dari delivery ACK atau read. Stop mempertahankan sesi; start kembali untuk uji reconnect tanpa scan. Untuk memutus tautan permanen, hapus perangkat tertaut di aplikasi WhatsApp. Jangan hapus kredensial lokal sebelum siap memasangkan ulang.

## Deployment melalui GitHub dan Cloudflare Workers Builds

Lihat [panduan deployment GitHub](docs/CLOUDFLARE-GITHUB.md). GitHub Actions memverifikasi kandidat, tidak melakukan deploy. Setup akun dan deploy aktual hanya setelah akun Free dan gate rilis diverifikasi.

Untuk salinan dedicated per klien, gunakan [Master Template & preflight offline](docs/DEDICATED-CLIENT.md). Jangan menyalin data/session master atau menghubungkan pipeline klien ke produksi master. `npm run client:setup` adalah wizard branding offline, dan `npm run client:update -- --check manifest.json` menyiapkan rencana pemeriksaan versi khusus repo klien; belum menjalankan update atau deployment. Tahap 9 menambahkan `npm run client:release` untuk review offline manifest Ed25519, channel Stable/Beta, integritas artefak, kompatibilitas dan kandidat rollback; lihat kontrak manifest pada panduan dedicated. Tidak mengaktifkan deploy. Tahap 10 menambahkan Update Center untuk impor review dan backup lokal serta simulasi/riwayat sementara tanpa API atau deployment baru. Tahap 11: [Release Gate & Deployment Recovery](docs/RELEASE-GATE.md), gunakan `npm run release:gate -- --check` untuk validasi inventaris source, lockfile dan konfigurasi tanpa deployment.

## Deploy manual ke akun Free (opsional setelah smoke berhasil)
Pastikan Anda menggunakan Workers Free dan tidak mengaktifkan add-on berbayar. Proyek memakai satu namespace SQLite. Pastikan nama Worker belum dipakai; jika sudah ubah nama di wrangler.jsonc. Proyek sudah pernah di-deploy; jangan membuat salinan tambahan.
```cmd
npx wrangler login
npm run build
npm run deploy
npx wrangler secret put API_TOKEN
```
Jika diminta upgrade paket/menambah pembayaran, hentikan. Ganti WA_ENGINE_URL dengan URL workers.dev yang dikembalikan. Jalankan smoke, start, QR, uji pesan, stop. Pantau dashboard Usage (Durable Objects duration, requests, storage reads/writes), CPU, errors 1102. Jangan meneruskan eksperimen jika free quota hampir habis. Jangan jalankan beberapa salinan engine bersamaan pada akun yang sama.

## API
- GET /health — versi, publik, tanpa rahasia.
- GET /probe — validasi crypto dan baca ulang credentials di storage; dapat membuat kredensial baru bila belum ada.
- GET /status — status, uptimeSeconds sejak koneksi terakhir, retryAttempt, reconnectCount otomatis sejak instance DO berjalan dan lastCloseCode; setelah eviction mungkin offline meski enabled.
- POST /start — mengaktifkan engine, mengembalikan status saat ini (202 bukan berarti terhubung).
- GET /qr — artefak QR sensitif, nullable.
- GET /inbox — maksimal 100 catatan awal urutan key, bukan feed riwayat lengkap; phone hanya jika PN WhatsApp diketahui, lid bukan nomor telepon.
- GET /delivery — 50 pengiriman uji terbaru, metadata tanpa isi pesan. Status dari ACK/receipt aktual jika diterima.
- POST /send — satu pesan teks untuk satu nomor berizin.
- POST /stop — memutus koneksi, menonaktifkan alarm, mempertahankan autentikasi.
- GET /qr.svg — QR login SVG, hanya bila QR tersedia.
- GET /logs — maksimal 40 event diagnostik tanpa QR, token, nomor atau isi pesan.
- POST /reconnect — stop dan start memakai sesi tersimpan.
Dashboard statis dan /health publik; semua API sesi memerlukan Bearer token minimal 32 karakter.

## Batas penting
- Pengguna melaporkan QR, login, inbox dan pengiriman submitted di v0.2.0, dengan 428 berulang. Perbaikan v0.2.1 belum diuji menggunakan akun WhatsApp nyata; operasi 24 jam belum terverifikasi.
- Auth state tersimpan di DO storage; belum ada lapisan enkripsi aplikasi, rotasi kunci, isolasi multi-tenant atau penghapusan/retensi inbox otomatis. Jangan gunakan data pelanggan nyata.
- Handshake 45 detik, keepalive 25 detik, watchdog 5 menit (cek awal 60 detik), maksimal 6 retry dengan jitter. Counter retry hanya direset setelah koneksi stabil 60 detik atau permintaan manual. Bukan SLA; runtime bisa mengakhiri koneksi.
- Transport hanya WebSocket upgrade dan frame binary/text, tidak mengimplementasikan proxy agent, ping/pong Node ws, atau semua ekstensi ws. Cloudflare menjalankan ping/pong protokol.
- Tidak ada chatbot AI (hanya keyword), media, broadcast, pairing code, atau Cloud API. Tahap berikutnya: soak test 15–30 menit dan 24 jam sambil memantau batas Free.
- Baileys adalah proyek pihak ketiga tidak resmi; risiko perubahan protokol dan pembatasan akun. File lisensi upstream disertakan. Source prototipe ini tidak diberikan lisensi distribusi baru tanpa keputusan pemilik proyek.

## v0.2.1 — Connection Stability
- Adapter lama memasang AbortSignal.timeout(20000) pada fetch Upgrade; pola putus berulang sekitar 20 detik konsisten dengan dugaan abort setelah upgrade, tetapi kode Baileys 428 tidak membuktikan penyebab. Timer sekarang hanya berlaku sampai respons handshake diterima. Intentional stop membatalkan pending handshake.
- Reconnect dibatasi, 515 pertama dipercepat, penutupan transport dicatat terpisah dari disconnect reason Baileys. Tidak ada pengiriman ulang otomatis.
- Delivery ditelusuri menggunakan ID yang dibuat sebelum submit serta events messages.update dan message-receipt.update. ACK yang hilang tidak diasumsikan berhasil. LID dipetakan hanya dari pasangan JID resmi yang diterima Baileys atau Signal repository; jika tidak tersedia, tampilkan LID apa adanya.
- Deploy/restart mungkin memutus socket sementara; auth:*, SESSION, nama DO, migration v1 dan API_TOKEN tetap dipertahankan.

## v0.3.1 — Dashboard compatibility hotfix
If the combined overview endpoint returns HTTP 404 during a version mismatch,
the dashboard uses legacy status/log/delivery endpoints and retries the new
endpoint after 60 seconds. Missing optional panels and polling errors are shown
separately from Runtime Test and action feedback. Actual API failures include
their path/status. Backend /status reports backendVersion. No schema, session,
token or billing changes. This release is not the planned AI chatbot release.

## v0.3.2 — Sales Assistant Backend Preview
See [Sales Assistant](docs/SALES-ASSISTANT.md). The technical dashboard now
has product creation and chatbot enable controls for test accounts. Incoming
chat supports deterministic catalog lookup, product selection/cart, quote and
explicit confirmation. FAQ settings and opt-in Gemini intent classification
are available through the protected backend API. Products/prices/stock come
from storage, never generated by AI. No separate storefront or payment flow yet.

## v0.3.3 — Always-on recovery watchdog
One Cloudflare Cron Trigger (every minute) calls an internal Durable Object
watchdog, alongside the existing alarm. The public Worker rejects the internal
route even with API_TOKEN. When enabled and missing a socket, the watchdog
resumes with stored credentials; existing retry deadlines/cooldown, permanent
stop codes and intentional Disconnect remain respected. Unexpected instance
restarts count toward the bounded retry budget. Existing active, QR or
connecting sockets are not replaced unless the transport is demonstrably closed
or the handshake has stalled. The status now distinguishes enabled-but-missing
socket (Auto Recovery) from deliberately Offline and reports next retry, last
watchdog, and persisted recovery count. It does not falsely label a disconnected
socket Online.

One cron uses one of the account's five Free Cron Trigger slots. It schedules
~1,440 checks/day (plus existing alarms/dashboard; actual billing and quota
must be monitored). No paid plan or extra DB. If all five slots are already
used, deployment can fail; don't upgrade just to add this trigger. Cron
configuration propagation may take up to 15 minutes; actual recovery time is
not guaranteed. A continuously active DO still consumes duration, and runtime
shutdowns or WhatsApp session revocation can occur. Test after deployment, close
dashboard without Disconnect, send from a consenting test account after 30–60
minutes, and monitor quota during a 24-hour soak. No credentials are deleted
by the watchdog; QR is needed if the linked session is no longer valid.

## v0.3.4 — Photo catalog preview
See [Product Media](docs/PRODUCT-MEDIA.md). Upload a product photo in the
technical dashboard, load bot settings, opt in to catalog photos, and send
KATALOG or FOTO 1 from a consenting test number. Private JPEG storage in existing
SQLite DO, bounded image size, local media encryption/protobuf probe, Workers
fetch upload adapter and conservative media rate cap. Real WhatsApp media
upload and recipient display require live testing. No paid resources created.

## v0.3.5 — Photo save verification
Pilih foto untuk produk, klik **Simpan Foto**, lalu tunggu konfirmasi tersimpan dan terverifikasi. Foto dibaca kembali dari Durable Object dan diperiksa sebelum preview ditampilkan. Gunakan **Lihat Foto** untuk memeriksa produk yang sudah tersimpan. Lihat [panduan foto](docs/PRODUCT-MEDIA.md).

## v0.3.6 — Interactive catalog preview
Choose Text Catalog, Photo Catalog, or experimental Carousel Catalog in the chatbot settings. Carousel uses existing saved photos, up to three cards, detail and add-one-to-cart buttons. Old selection buttons expire after 15 minutes or when another selection is created. The text list remains available; type KATALOG FOTO for ordinary photo messages. Run the Carousel Runtime Test before a real device test. No additional bindings or services.

## v0.3.7 — Incoming message isolation
Plain text and ephemeral text are read independently of carousel button parsing. Catalog request diagnostics distinguish stale/offline/no reply/processing failure without content or customer IDs. KATALOG FOTO remains a standalone ordinary-photo request.

## v0.3.8 — Gemini Sales Chat
Default and pinned model: gemini-3.5-flash-lite. Configure GEMINI_API_KEY as a runtime Secret on a Google AI Studio Free project with billing disabled. Opt in in dashboard, test with synthetic input, and check usage. Product facts and checkout remain deterministic; AI receives bounded text and product/FAQ labels, may generate short conversational replies only, and retrieves the existing selection for follow-up questions.

## v0.3.9 — Gemini connectivity diagnostics
The generation timeout is 25 seconds; model metadata connectivity test uses GET with a 12-second timeout, no generation. Both share the existing request cap. Timeout, network and HTTP errors are distinguished without exposing credentials.

## v0.3.10 — Workers fetch redirect compatibility
Gemini metadata and generation requests use redirect: manual and reject all non-2xx responses; webhook follows the same rule. Workers compatibility date 2026-12-01 predates default redirect:error support (2026-12-22). No credential, migration or runtime date changes.

## v0.3.11 — Grounded recommendation fallback
AI handles natural queries first. If it returns unknown, fails or uses an unmatched product search, the engine can show existing active products for recognized shopping/recommendation questions. General unrelated or sensitive messages retain normal fallback. Price and stock remain deterministic, no order mutations from AI.

## v0.4.0 — AI Sales Assistant Pro
- Configure assistant identity, store name and tone; edit official FAQ in the dashboard.
- Optional per-customer short AI memory: INGAT CHAT, SETUJU INGAT CHAT, LUPA CHAT.
- Human handoff: ADMIN pauses chatbot for that customer, BOT or dashboard resumes.
- Existing product/stock/order commands, credential storage, Free-tier watchdog,
  and Gemini model/budget remain unchanged. See docs/SALES-ASSISTANT.md.

## v0.4.1 — Product Manager
- Product dashboard: edit name, category, description, price, stock and photo.
- Hapus archives a product from the customer catalog; Aktifkan kembali restores it.
  Historical order line snapshots remain intact. Use archive + new product for
  a different item rather than repurposing its existing ID.
- Remove photos independently, cancel edits and page through products.
- Existing product APIs and SQLite Durable Object configuration unchanged.

## v0.4.2 — FAQ save reliability
- FAQ editor now runs independently from unrelated dashboard operations,
  disables controls during the request, and shows inline progress/errors.
- Successful save requires matching PUT response and GET readback; failed
  writes/readbacks retain the draft. Reload warns about unsaved changes.
- Existing FAQ storage, session, bindings, and Free configuration unchanged.

## v0.4.3 — Natural catalog no-match replies
- Catalog misses now use a friendly, concise or professional reply. Gemini
  selects a bounded wording style; verified inventory and actions remain local.
- If alternatives exist, offer KATALOG; if no product can be offered within
  the bounded catalog scan, offer ADMIN instead of repeating KATALOG.
- Natural-language intent selects style in the same request. Explicit commands
  only request a style on a miss, within the existing shared AI budget.

## v0.4.4 — Single product card and quantity buttons
- Photo mode becomes Product Card + Buttons, no bot-setting migration.
  Each pictured item has one image card with price, stock, description and
  native quick replies Tambah 1, Tambah 2, Tambah 3. No separate text summary
  when the card is submitted.
- Carousel mode retains 2–3-card layout and falls back to a single native
  card when there is only one product. KATALOG FOTO provides ordinary
  photos with manual commands, and KATALOG TEKS provides the text list.
- Existing selection tokens and stock/cart checks validate button quantities.
  Fallback text is sent only if media fails before any message attempt.
  Native button rendering and real delivery still need client testing.

### v0.4.5
- Dashboard exposes the actual WhatsApp Durable Object backend version separately from the Worker release.
- Set independent exact replies for unmatched product searches and empty catalogs under chatbot settings; blank retains the existing default behavior.
- Durable Object deferred code update maximum delay is 60 seconds to reduce mixed-version behavior after deployments. Updated code can briefly interrupt the socket; existing persisted sessions and recovery remain unchanged.

### v0.5.0 — Digital Product Catalog
- Catalog editing supports Software, Ebook, Template, Kursus, Lisensi, Jasa digital and Lainnya, plus category, platform/format, license/access period, delivery instructions and an optional public HTTPS demo URL.
- New dashboard products default to unlimited stock; existing products retain their finite stock unless the owner explicitly changes it. Limited license quotas still use atomic checkout and cancellation.
- Product photos/descriptions and existing interactive catalog flows are retained. Customers can use DEMO followed by a catalog number; digital checkout no longer mentions shipping charges.
- Demo URLs are customer-visible previews, not private download links. This release does not implement payment validation, automatic license generation or file fulfillment.

### v0.6.0 — AI Sales Assistant
- Configure the assistant's system prompt, sales/recommendation and objection-handling preferences, closing instructions, and admin handoff reply directly in the dashboard. Preferences persist in the existing Durable Object; blank uses built-in defaults.
- Gemini can select a product for a grounded text detail response from the stored catalog, and sees bounded public product profiles when recommending products. Only the engine renders official facts and prepares orders; AI never executes cart/order changes.
- Digital cards offer Beli Sekarang, Lihat Detail and Lihat Demo when a demo URL exists. Older unclassified finite-stock products retain their quantity buttons. The experimental interactive transport still requires real-client validation.
- Explicit natural phrases such as "saya mau beli" prepare a quote only when a single product is selected (or a validated card/number is chosen). A separate KONFIRMASI code remains mandatory. DEMO and Lihat Demo return a public demo URL from storage. No payment or automatic delivery in this release.

### v0.6.1 — Session Reset & QR Re-login
- Code 401 (loggedOut) is now displayed as Login ulang diperlukan, persists across Durable Object restarts, and blocks the reconnect/watchdog path until a confirmed reset.
- Dashboard: Disconnect first if the engine is active, select Reset Session / Ganti Nomor, confirm the prompt, then click Connect and scan a fresh QR from a working WhatsApp account. Reset itself never connects automatically.
- Authenticated POST /session/reset requires JSON `{"confirm":"RESET_SESSION"}` and a stopped session. It deletes local WhatsApp credentials, Signal keys, and derived LID lookup cache only; no global storage deletion, no new providers, and no business records or secrets changed. If a large cleanup is incomplete, repeat the confirmed reset; Connect remains blocked.
- A durable generation fence prevents old Baileys auth handlers from repopulating cleared credentials. Reset does not revoke a linked device remotely and is not a remedy for an account ban; remove a stale linked device in WhatsApp on the phone if necessary.

### v0.6.2 — Fast Reset / Retired-key Cleanup
A confirmed reset now rotates the Signal key and LID cache namespace atomically, deletes the old top-level credentials, and unlocks Connect immediately. This also resolves a partial reset left by v0.6.1. Old Signal keys/cache cannot be read or written by the new auth store; physical deletion runs independently (one immediate batch of up to 128 rows, then up to 128 rows each five minutes via the existing cron). The dashboard displays the cleanup count, not a misleading reset failure. Legacy sessions keep their original key namespace until the owner explicitly resets. No new billing, binding or migration; no automatic connect.

### v0.6.3 — Sidebar Dashboard
- Desktop sidebar and collapsible mobile menu organize Dashboard, WhatsApp, Inbox, Produk digital, AI Sales Assistant, Knowledge Base, Permintaan admin and Diagnostik into individual views. Connection status stays visible in the sidebar; overview remains lightweight.
- Product list is the default catalog view; open the editor for add/edit and close on cancel/save. AI settings are split into Identity, Instructions, Replies, and Gemini & Catalog tabs with one save operation. Views remain mounted so unsaved input survives navigation.
- First visits load data as appropriate; subsequent visits preserve drafts and use explicit refresh controls. Existing authenticated endpoints, Cloudflare Free infrastructure, session handling and business data are unchanged.

### v0.6.4 — Compact Product Cards
- Every new interactive catalog card displays the product photo, name and price, with Beli Sekarang, Lihat Detail and Lihat Demo when a demo exists. Existing quantity-button action IDs remain supported.
- Product descriptions, license, platform, stock/availability and delivery details are omitted from card, carousel, photo-only and text previews. A validated Lihat Detail button or the explicit DETAIL number command sends a single complete text response, without re-uploading the photo. AI product intents now show the preview rather than bypassing the detail action.

### v0.6.5 — Clean cards and category browsing
- Interactive cards and carousels omit the technical footer. Product category is shown when configured.
- KATEGORI lists categories from a bounded initial scan; KATEGORI followed by a category name filters products using exact normalized category labels (uncategorized items use Lainnya).
- LANJUT traverses products by storage cursor, with no fixed total card count. Each page sends at most three carousel cards, two individual photos/cards, or eight text entries. Sparse filter pages may need another LANJUT. A page containing products without photos uses text so every item remains visible.
- New selections expire after 24 hours, and opening another page replaces the prior selection. Older existing selections retain their original expiry. Daily image quota, stock checks and checkout confirmation remain unchanged.

### v0.6.6 — Catalog as product knowledge
- Product information is read automatically from the existing catalog (no duplicated FAQ or database). When Gemini is enabled, relevant public product profiles include the saved description (up to 1000 characters), name, category, price, platform, license, access and availability. Each AI request is bounded to eight selected/ranked profiles from the first 100 available catalog records plus current selections, with obvious secret/contact/link patterns excluded from model context.
- Explicit factual questions such as "apa fiturnya?" use a uniquely identified product from the latest selection or a 30-minute product focus. Multiple possible products require clarification; a new catalog selection replaces focus. This stores only a product reference, not additional chat history.
- The engine reads current data and answers one requested field, without sending another card or performing any transaction. Gemini selects intent and field; an optional exact complete sentence/line excerpt is validated against current description. Generated factual claims are not used. Direct known-field questions do not consume Gemini request quota.

### v0.7.0 — Manual payment invoices
- Dashboard Pembayaran stores up to four bank/e-wallet methods and optional customer-facing instructions. Configure payment destinations, not secrets; only authenticated requests access configuration. No payment gateway or new paid service.
- BELI, a valid buy button or CHECKOUT creates a pending invoice when payment methods have been configured. A unique active item or recent product reference can resolve a bare BELI; ambiguous product choices ask for clarification. Unconfigured stores retain the old quote-confirmation flow.
- An invoice snapshots price, items, merchant payment methods and instructions. Only one pending invoice per customer; repeated commands return it, with finite stock reserved atomically. Pending invoices do not automatically expire; admin verifies or cancels after checking payment. Old invoice payment details remain unchanged if configuration changes.
- SUDAH BAYAR INV-... (or KONFIRMASI PEMBAYARAN) records the customer's report; it does not mark the order as paid. Image proofs are not processed automatically; admin checks the WhatsApp chat and actual bank/wallet transaction. The Invoice & Pesanan page lists new invoices newest first, displays the report, and supports manual verification or cancellation. No automatic payment validation or fulfillment.

### v0.7.1 — Order status and WhatsApp notifications
- New invoices follow pending → confirmed (payment manually verified) → processing → fulfilled (order completed). Admin changes each stage explicitly; there is no automatic delivery or payment verification. Previously confirmed invoices can continue to processing without migration.
- A committed stage creates a per-stage notification record and attempts one direct WhatsApp message to the recorded customer chat. Repeating a status update never sends again. Success means submission, not a delivery receipt; a failed/unknown send does not roll back order status.
- If WhatsApp is offline before sending, the current stage remains not_sent and has a manual Send notification action. Uncertain or interrupted submissions are not automatically retried, and stale earlier-stage notices cannot be sent after a newer stage is active. No new polling, cron, or provider.
- Customers can request STATUS ORDER, STATUS PESANAN, or INVOICE to see current status. Payment validation now accepts common number separators and identifies the invalid method row.

### v0.7.2 — Human handoff
Open **Permintaan admin**, enable notifications, enter a separate consenting administrator WhatsApp number in international digits, choose triggers, and save. Unknown-question fallback pauses that customer; new orders notify without pausing by default; payment reports notify and pause by default. Manual ADMIN always creates a case (even without admin alerts). Payment and invoice-status commands still work during handoff. Admin can take over from Inbox or the case list, send a manual reply to the recorded private chat, and resolve to resume the bot. BOT resumes on the customer side. Alerts contain customer identity, reason and invoice reference/total when relevant, not raw customer messages or bank data. An alert is submitted, not confirmed delivered; retry only queued/not-sent alerts deliberately, not uncertain ones. No additional cron, paid bindings or schema migration. Existing session and commerce keys are preserved.

### v0.7.3 — Payment verification notification gate
Payment verification is saved separately from WA send success. The confirmed-stage message is submitted automatically on verification. Processing is now only allowed after the verification message was submitted or the admin explicitly confirms the customer was notified manually. Invoice cards show separate notification history for all stages, including missing legacy records. Retry a definitely unsent message, or explicitly confirm that a legacy record has never been sent before retrying. For uncertain results, inspect the chat and record manual notification rather than blindly retrying. Submitted is not proof of device delivery. No changes to the Free plan, session or bindings.

### v0.7.4 — Handoff diagnostics and reliability
In Permintaan admin, save the separate consenting admin number and click Tes notifikasi admin (one test per minute; no customer case created). Natural-language human assistance requests and AI-generated admin referrals now open actual handoff cases. Queued alerts are dispatched independently of the customer reply, and get another opportunity on a fresh paused chat. Older cases without alerts can be notified explicitly after settings are enabled. Returning to the handoff page refreshes its queue without overwriting unsaved settings. Notification status distinguishes offline, unavailable destination, submitted and uncertain; no blind retry of uncertain sends. No additional paid services or cron.

### v0.7.5 — Stability & Optimization
- Adaptive dashboard polling: 30s online, 60s offline/blocked, 10s connecting/QR/recovering/retrying, 30/60/120s error backoff. Hidden tabs do not poll; manual Refresh still works immediately. A single continuously visible online tab theoretically uses ~2,880 overview requests/day instead of ~8,640 (66.7% less, excluding user actions/QR).
- The fallback recovery cron runs every two minutes (~720/day instead of ~1,440). Existing session alarms, retry budgets, 401 reset gate, credentials, SESSION binding and SQLite migration are unchanged. An instance lost between alarms can take up to the next cron check (or longer if the platform delays schedules).
- Auth persistence compares the actual encoded value inside a generation-fenced transaction: identical writes/absent deletes are skipped; changed Signal keys and credentials are still committed immediately. This trades a read for avoided writes; no auth data is intentionally dropped.
- Durable incoming dedup recognizes canonical private PN/LID with a known verified mapping and existing raw keys; separate customers are never merged by message ID alone. Unresolved unrelated addresses cannot safely be equated. Per-customer processing is serialized after identity resolution. Exact message and event times are retained; only unchanged customer activity writes are limited to once/minute during a burst.
- Only repetitive successful diagnostics are throttled (one per event type/minute). Failure, connection, order and handoff notice logs remain unthrottled. Dashboard **Efisiensi Cloudflare** shows runtime-only counters (no metering writes); these reset on a new DO instance and are not actual account usage.
- While a human is handling the conversation, recheck before sending an AI reply; payment reports, invoice status, resume and memory opt-out still work. Already submitted messages cannot be undone.
- One bounded scan per reconnect window: first 50 handoff cases (up to 5 eligible cases, max 3 alerts per case) and newest 30 invoices (up to 3 eligible current-stage notices). Only queued handoff alerts or definitely-unsent offline notices are retried with a 60s cooldown and at most two automatic retries per previously failed notice. Current invoice status is checked again inside its serialized send operation; a fresh incoming chat can also retry eligible alerts for that customer. Never automatically retry submitted, uncertain, in-flight or unavailable-recipient notices; remaining cases are visible for manual handling. Earlier status notices cannot be sent after an order advances.
- No new paid service, bindings, migrations, dependencies, bulk send or reset action. Existing records stay in place. Lower write volume, actual message delivery and 24h uptime require a production soak test. Baileys is not an official WhatsApp API; do not promise uninterrupted service.
- Reproduce local tests: `npm test && npm run typecheck && npm run build && npm run test:runtime`. The last command exercises the built Worker with synthetic credentials, local SQLite and outbound requests blocked.

### v0.8.0 — Smart CRM
- Menu **Smart CRM** mengelola profil pelanggan dari WhatsApp dan kontak manual, tag internal, catatan, tahap penjualan, filter dan pencarian berpaginasi.
- Tahap otomatis: Prospek → Tertarik (permintaan katalog/detail) → Negosiasi (keranjang/quote valid) → Closing (order dibuat) → Pelanggan (admin verifikasi pembayaran). Tahap tidak turun otomatis; admin dapat mengedit atau mengunci tahap per profil. Klaim pembayaran bukan verifikasi.
- Aktifkan **Tanya nama** di Smart CRM. Saat pelanggan tanpa nama mengirim sapaan, bot menanyakan nama satu kali. Balas `NAMA Budi`, `Nama saya Budi`, `nama: Budi` atau `LEWATI`. Sapaan dalam AI Sales Assistant mendukung placeholder `{nama}`. Pertanyaan lain tetap dilayani; tidak ditebak sebagai nama. Prompt dinonaktifkan secara default agar perilaku instalasi aktif tidak berubah tanpa persetujuan admin.
- Riwayat masuk dan transaksi membaca pesan/order lama yang sudah ada. Riwayat keluar bot, balasan handoff dan notifikasi order bersifat opt-in sejak diaktifkan; media berupa ringkasan saja. Status submitted bukan bukti terkirim/diterima. Tidak ada rekonstruksi riwayat lama atau penggabungan PN/LID yang tidak dapat dibuktikan.
- Tidak ada migrasi, database baru, perubahan konfigurasi Cloudflare atau dependency, cron/polling CRM tambahan maupun kirim pesan massal. Pencarian membatasi 100 record yang diperiksa per permintaan; gunakan Muat berikutnya sampai hasil lengkap. Pipeline menampilkan jumlah data yang sudah dimuat, bukan hitungan global. Lihat [panduan Smart CRM](docs/CRM.md).

### v0.9.0 — Smart Follow-Up & Automation
- Menu **Follow-Up & Automation**, terhubung ke profil Smart CRM. Lima aturan: Prospek, Tertarik, Negosiasi, pengingat invoice belum diklaim/diverifikasi, dan purnajual setelah invoice terbaru selesai. Aturan/jeda/template dapat diedit, jadwal per pelanggan dapat dibatalkan, riwayat percobaan dapat diperiksa.
- Global nonaktif secara default; persetujuan eksplisit 90 hari diperlukan. Pelanggan ketik FOLLOWUP, SETUJU FOLLOWUP, STOP FOLLOWUP. Kontak dengan nomor belum terverifikasi/chat manual-only dikecualikan. Admin hanya boleh mencatat izin yang benar-benar diberikan dan tidak dapat mengabaikan opt-out.
- Balasan teks/aktivitas lampiran privat yang dikenali membatalkan job yang menunggu pada fase tersebut; fase baru atau persetujuan ulang dapat menjadwalkan pengingat lain. Tidak menjadwalkan ulang setelah percobaan untuk fase/invoice yang sama. Handoff, status pembayaran, consent, jam WIB dan status koneksi diperiksa sebelum claim.
- Cron existing dua menit; default 10 percobaan/hari (maksimal 30), 100 antrean, maksimum 2 percobaan per tick, jeda per pelanggan minimal 24 jam. Atomic claim mencegah resend saat proses terputus; submitted bukan bukti delivery. No bulk send, no new cron/migration/provider/AI calls.
- Perubahan aturan membatalkan antrean lama, tanpa mereset consent/data. Tidak ada backfill otomatis. Panduan lengkap: [Smart Follow-Up](docs/FOLLOW-UP.md).
