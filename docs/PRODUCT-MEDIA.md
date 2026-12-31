# v0.3.5 — Product Photo Catalog Preview
User confirmed text chatbot reply received. This release adds opt-in photo
catalog sending as individual WhatsApp image messages with captions, not the
native WhatsApp Business product/carousel card UI.

## Test on a linked test account
1. Wait for v0.3.5 deployment and use existing API_TOKEN. In Uji katalog
   ecommerce create a test product, select JPG/PNG/WebP file (up to 10 MB)
   or use Muat produk and the file input next to an existing product.
2. For an existing product, click Simpan Foto after selecting a file. Wait for
   the verified save confirmation and preview; Lihat Foto reads saved bytes.
   The browser converts to JPEG up to 1200 px and 512 KiB, with a small
   JPEG thumbnail up to 160 px and 24 KiB. Original file is not uploaded.
3. Under Uji chatbot penjualan click Muat pengaturan, enable chatbot and
   Kirim foto katalog, then save. Both features are opt-in. Use test account.
4. Click Jalankan Media Runtime Test: real Baileys media encryption and
   protobuf encoding using an internal synthetic fixture and mock upload.
   It does not send a message or make a live WhatsApp upload.
5. From a separate consenting test WhatsApp account send KATALOG.
   Text summary is submitted first, followed by up to two images with current
   product name, price, available stock, and selection number in caption.
   FOTO 1 requests the photo for item 1 in the current 15-minute selection.
   CARI works similarly. Products without photos remain in the text catalog.
6. Logs: catalog_photo_submitted (submitted, not proof of delivery);
   catalog_photo_failed (upload/send uncertain, no automatic resend);
   catalog_photo_busy or catalog_photo_daily_limit (text remains available).
   If failed, report diagnostic event/code but do not send secrets or customer data.

## Storage and API
- GET /api/v1/products/:id/image — private JPEG response.
- PUT /api/v1/products/:id/image — JSON {image:base64 JPEG, thumbnail:base64 JPEG}.
  JPEG headers/dimensions and size checked; browser decode/re-encode is preferred.
  Max JSON request 760 KiB, picture 512 KiB/1200 px, thumb 24 KiB/160 px.
- DELETE /api/v1/products/:id/image — remove image, update hasImage.
- Product objects include hasImage after upload. Product edits preserve media.
- PUT /api/v1/chatbot accepts catalogImages boolean in addition to previous fields.
- POST /api/v1/media/probe — synthetic encryption/encoding + mock upload, not delivery.
All use existing API_TOKEN. Separate ec:image: storage records in the existing
SQLite DO; no external image URL fetching, R2, Cloudflare Images or paid service.
Authenticated frontend later can fetch images via server-side BFF; no public
catalog site created. Use only product imagery you own or can use.

Media path uses the pinned Baileys implementation to encrypt media in temporary
Workers VFS files, then Workers fetch to upload ciphertext with size limit
1 MiB and timeout. Browser-supplied JPEG thumbnail avoids optional native image
processing packages. Patched uploader only affects this pinned build. One
media sequence at a time; cap at 10,000 image attempts/day UTC and two per catalog
reply. Bounded experiment limits, not official WhatsApp or Cloudflare capacity
or delivery guarantee. Text, session auth and one-minute cron watchdog unchanged.
Real upload/receiver, Free tier CPU/usage and uptime still require production
tests. Native product cards and commercial storefront are later iterations.

## v0.3.6 — Interactive carousel
In Uji chatbot penjualan select Format katalog: Carousel Catalog, then save.
Send KATALOG or CARI from the consenting test number. Text catalog plus up to
three photo cards; at least two eligible photos for carousel, otherwise regular
photo messages. Each card offers Lihat Detail and + Keranjang (one unit).
The selection expires after 15 minutes or a new search. Checkout still requires
explicit confirmation and stock validation. KATALOG FOTO returns to ordinary
photo messages; FOTO 1 requests an individual image. The shared limit is
10,000 media attempts/day UTC; three cards reserve three slots, with no automatic
resend on an uncertain relay. Carousel Runtime Test uses synthetic images and
mock uploads, not live WhatsApp. Client rendering and delivery remain unverified.

## v0.4.4 — One rich card, not two messages
Existing catalogImages and catalogCarousel settings are retained. Photo mode
now sends a single native-flow image message per pictured product (up to 2),
with 3 bounded quantity quick replies. Carousel mode sends one carousel for
2–3 pictured products, or a native image card when only one exists. Carousel
keeps its original detail/add-one buttons. No preliminary text duplicates the
media. If more products match than can be pictured, cards or captions point
to KATALOG TEKS for the full bounded list. KATALOG FOTO uses regular image
captions with the existing manual TAMBAH commands; FOTO number remains a
manual detail fallback. Buttons expire with the existing selection token and
check current product stock. No automatic retry after an uncertain relay;
fallback text is sent only before attempting any media submission, including
busy/no photo/quota or pre-send preparation failure.

Dashboard Card Runtime Test uses the real Workers encryption and protobuf
encoding with a synthetic mock upload, and verifies the quantity reply parser.
It does not prove WhatsApp server acceptance, device display, or delivery.
Logs: catalog_card_submitted, catalog_media_prepare_failed,
catalog_media_uncertain, catalog_photo_submitted, catalog_carousel_submitted.
