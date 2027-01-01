# Release gate — histori v0.9.8 dan kandidat v0.9.9

Kandidat terkini: v0.9.9 Draft PR #31; lihat bagian Final Release Gate di bawah. Bagian historis berikut tidak membuktikan status kandidat yang baru.

## Histori v0.9.8 — tahap 11 (2026-12-31)

Status: NO-GO untuk rilis atau deployment. Draft PR #25 tidak boleh di-merge. Audit GitHub Connector, tanpa Cloudflare login, runtime production request atau perubahan akun.

## Bukti saat audit
- HEAD sebelum tahap 11: a17d849fcf72dfaa8415982213e4e56cf4a1813a. GitHub Actions #168 (run 52988215060): 214/214 tes, typecheck, dry-run dan runtime lokal lulus. Node 24.24.0; patch sukses. Wrangler dry-run melaporkan 9470.89 KiB upload sebelum kompresi / 1543.49 KiB gzip. Ini bukan upload nyata.
- Workers Builds pada SHA yang sama: failure, build ID eaf00324-3c47-40a2-9ea9-e2f556c217f1, GitHub check ID 164064188315. Summary hanya tautan build, text null, annotations_count 0. Penyebab tidak tersedia melalui connector. Main 04d07e647e7597b1fac271ba7448c2d32f743b32: kedua checks sukses, bukan bukti versi live atau traffic.
- Build preview gagal berulang meskipun pipeline lokal sukses. Tidak ada dasar menyimpulkan kuota Free, ukuran bundle, Node atau kode adalah penyebab. Tidak ada perubahan build command/deploy command Cloudflare, migration, binding, secret, branch atau preview settings.

## Recovery triage (operator, tanpa menjalankan deploy)
1. Catat SHA, build ID, tahap awal gagal, potongan log error asli yang sudah disensor (jangan sertakan token, QR, data pelanggan, URL rahasia).
2. Bandingkan root directory, Node 24.24.0, npm ci --ignore-scripts, patch/build dry-run, production branch main dan preview setting aktual dengan dokumentasi CLOUDFLARE-GITHUB.md. Rekomendasi preview disabled belum terverifikasi.
3. Klasifikasi error: checkout/integrasi GitHub; install/pin lock; custom patch; bundling/runtime; validasi konfigurasi; kuota/plan; upload/deployment. Hanya perbaiki kategori yang dibuktikan. Jangan memaksa retry atau deploy untuk menebak penyebab.
4. Jika kuota atau limit tercapai, hentikan pengujian tambahan. Jangan upgrade plan atau membuat resource berbayar. Periksa actual usage HTTP/CPU/DO GB-s/database writes per akun klien.
5. Setelah diagnosis, review patch di Draft PR terpisah, CI dan kesiapan paket. Persetujuan eksplisit diperlukan untuk setiap tindakan produksi/preview berisiko.

## Pemeriksaan kode dan paket distribusi
CI sekarang memakai .node-version (24.24.0), checkout tanpa persist credentials dan release gate lokal setelah runtime smoke. Tidak ada tahap deploy baru. Gate:
- Validasi bentuk master Wrangler yang ditinjau (satu SESSION SQLite migration v1), package private/UNLICENSED, versi root lock, direct dependency exact pins, registry npm HTTPS dan SHA512 integrity pada lock, serta perintah build/test dry-run yang diharapkan. Validasi placeholder secret kosong.
- Git tracked file harus bersih dan sama persis dengan allowlist scripts/client-distribution-files.json. File reguler saja; symlink/submodule/extra tracked file, kredensial bernama umum, path traversal, arsip dan data lokal ditolak. Untracked file tidak ikut inventaris. Hash SHA256 per file dan digest inventaris; bukan tanda tangan, secret scanner menyeluruh, atau bukti lisensi.
- Ukuran gzip lokal index.js + WASM dibanding budget regresi INTERNAL 2.5 MiB. Perhitungan ini bukan limit Free resmi atau ukuran upload Wrangler. Jangan menyimpulkan akun Free terverifikasi dari budget ini.
- Tidak membuat ZIP, fork, rilis, key, lisensi atau deploy. Inventaris source master untuk persiapan paket bersih; klien tetap memiliki repo private, akun Worker/session/database dan secret masing-masing. Workflow CI hanya verifikasi. Review semua isi/riwayat source dan perizinan distribusi sebelum membuat paket. Jangan menyalin direktori lokal mentah.
- Static audit: request bearer digest, fail-closed token, proteksi CSP/no-store, dan route watchdog internal sudah ada; runtime smoke pakai token/sesi sintetis. Tidak ada perubahan auth/SESSION. Audit npm yang tersimpan adalah snapshot lama, bukan vulnerability scan terkini. Risiko upstream Baileys/ketentuan WhatsApp, enkripsi at-rest dan live recovery masih memerlukan review.

## Perintah lokal (checkout master kandidat yang bersih)
```sh
npm run release:gate -- --check
npm run release:gate -- --inventory
npm run release:gate -- --build-check
```
Mode build-check memerlukan hasil dry-run lokal. Perintah hanya membaca Git/file; hasil canDeploy, canPublish, canRollback selalu false. Gate status local-review-only tidak berarti persetujuan. CI exit 0 menandakan cek lokal lulus, bukan readiness produksi.

Opsional, ringkas bukti operator untuk SHA yang sama dalam file JSON lokal relatif di root (jangan commit, jangan menyertakan secret). Pakai npm run release:gate -- --evidence release-evidence.json. Format: commit (SHA penuh), ci dan buildCheck (success/failure/pending/unknown), freePlan, licenses, liveSmoke, observation72h, rollback (boolean). Field adalah klaim operator, bukan attestation; bahkan semua true tidak membuka gate. Unknown/no evidence menghasilkan blocker.

## Checklist go/no-go sebelum rilis
- [ ] CI hijau untuk SHA kandidat yang tepat, inventaris dan budget regresi lulus.
- [ ] Root cause log Cloudflare ditinjau, build kandidat disetujui dan berhasil.
- [ ] Plan dan usage Free aktual diverifikasi; target akun, Worker, commit dan Version ID dicocokkan.
- [ ] Lisensi/third-party notice dan ketentuan distribusi diperiksa; tidak menyatakan UNLICENSED sebagai izin redistribusi.
- [ ] Smoke crypto/storage/QR/kirim-terima/reconnect pada akun uji berizin; tanpa reset sesi aktif.
- [ ] Observasi 72 jam, tanpa melewati batas penggunaan dan tanpa mengganggu nomor bisnis.
- [ ] Backup privat terverifikasi, kandidat rollback kode dan Version ID dicatat; restore data terpisah.
- [ ] Persetujuan maintainer dan pemilik klien eksplisit. Tidak ada auto-merge, auto-deploy, restore, reset, data deletion atau paid upgrade dari gate.

## Audit login HTTP 500 (2026-12-31)
Main dan kandidat sebelumnya memvalidasi Bearer sebelum meneruskan /status ke SESSION. DO constructor menjalankan ensureUnifiedCatalog, yang dapat menulis bila marker unified belum ada; kegagalan cold-start/storage dapat memblokir login meskipun token benar. Root cause produksi belum diketahui. Cloudflare mendokumentasikan bahwa kelebihan kuota rows read/write harian dapat mencegah SQLite DO start sampai reset (https://developers.cloudflare.com/durable-objects/platform/pricing/). Tidak ada bukti penggunaan akun aktual dari GitHub.\n\nKandidat: GET /api/v1/auth/check memverifikasi token di Worker tanpa SESSION; dashboard memasuki mode belum terverifikasi bila overview gagal, menahan mutasi sampai sinkronisasi pertama sukses. Fallback hanya untuk HTTP 404 backend lama. GET status/overview mengembalikan 503 terstruktur bila SESSION tidak tersedia; tidak mengungkap exception atau token. Tidak ada perubahan constructor, DB, sesi, secret, interval polling atau konfigurasi Wrangler. Baseline lokal logging diselaraskan ke nilai master 0.1 (sebelumnya 1 sehingga CI gagal). Tidak ada perubahan deployment.\n\nOperator: periksa status build dan invocation log asli, HTTP/DO/storage usage, keberadaan binding SESSION dan API_TOKEN tanpa menampilkan nilainya, serta waktu reset kuota. Jangan reset sesi atau retry mutasi ketika hasil sebelumnya belum jelas. Jangan deploy tanpa persetujuan terpisah.\n

## 2027-01-01 — pemeriksaan audit dan smoke bertahap
- Kandidat a1cf5574f8caed8c63ac844cc42adc4781c190a6: CI [#178](https://github.com/citraekamedia/wa-cloudflare-engine/actions/runs/53067804930) menunjukkan npm ci dan npm audit --audit-level=high menemukan 0 vulnerabilities, 222/222 tests, typecheck, runtime Miniflare terisolasi, Wrangler dry-run 1544.63 KiB gzip dan release gate lokal sukses. Override Miniflare ws 8.23.4 sudah tercantum di lock; ini snapshot audit pada saat CI berjalan, bukan jaminan keamanan menyeluruh.
- Operator melaporkan preview disabled dan error lama wrangler preview karena blok previews tidak ada. PR telah diarahkan ke main untuk review; komentar bot tentang commit 69285b0 adalah preview historis, bukan bukti deploy produksi kandidat. Belum ada bukti Cloudflare produksi, Free usage, live smoke atau observasi 72 jam.
- Smoke bertahap: WA_ENGINE_SMOKE_MODE=public (GET health dan penolakan route internal, tanpa token); WA_ENGINE_SMOKE_MODE=auth (GET health, penolakan route internal, auth/check tanpa token 401 dan dengan token 200). Mode auth hanya untuk backend 0.9.8 yang ditinjau; hentikan setelah health bila versi berbeda agar path auth yang belum tersedia tidak diteruskan ke SESSION. Mode default full tetap memeriksa status DO dan kompatibel dengan v0.9.7. Semua mode GET, redirect:error; hanya cetak versi Worker yang berbentuk semver dan status PASS, tidak mencetak token atau body pribadi. Mode public tidak menggunakan token meskipun environment menyediakannya.
- Contoh di shell yang mendukung assignment environment sebaris: `WA_ENGINE_URL=https://wa-cloudflare-engine.citraekamedia.workers.dev WA_ENGINE_SMOKE_MODE=public npm run smoke`. Untuk backend 0.9.8, mode auth memerlukan WA_ENGINE_TOKEN yang disediakan lokal secara privat (jangan tempel di chat, commit atau log). Berhenti apabila limit akun tercapai; full dapat membangunkan DO. Tidak ada smoke live saat perubahan ini.
- Sebelum menggabungkan PR, verifikasi status plan dan usage aktual dengan operator (HTTP, DO requests/duration, SQLite row reads/writes), production branch main dan rollback code/version; jangan deploy bila quota terlampaui. Tidak ada produksi merge, perubahan credentials, reset, penghapusan data atau paid upgrade. Smoke dan observasi 72 jam aktual tetap syarat rilis stabil.

## 2027-01-01 — kandidat v0.9.9 tahap 6 (Draft PR #31)
Status NO-GO untuk merge, publish dan deploy. Tahap 1–5 pada commit 151a38c5cc901276041f647a27c19fef82d1fcdc lulus dua CI (53097980544, 53097985475): 246/246 master dan dedicated, ZIP 106 file serta unzip/ekstraksi/clean install. Audit npm saat itu 0 vulnerabilities. Metadata lock 201 entri, 14 mencantumkan LGPL (semua optional @img/sharp-libvips / @img/sharp platform; sharp 0.35.5 di lock, Miniflare dev dependency dan optional peer Baileys). Ini bukan kesimpulan izin redistribusi atau isi actual bundle. Root UNLICENSED dan review notice/hak distribusi masih pending. Tidak ada perubahan versi/pin dependency atau isi storage contract selain metadata versi root 0.9.9, shared runtime version dan guard dashboard; migration v1, SESSION, jadwal Cron dan config baseline dipertahankan. Smoke auth-only tetap mendukung backend production 0.9.8 yang ditinjau selain kandidat 0.9.9; versi lain ditolak sebelum token dikirim. Tidak ada smoke live atau akun aktual diperiksa. `release:final -- --check` memeriksa byte committed, docs, version/lock, license inventory dan bundle lokal; `--template` / `--review` cocokkan ZIP kandidat dan evidence operator privat termasuk Version ID, CI, akun Free, signature, lisensi, smoke, 72 jam observasi, recovery dan persetujuan. Seluruh aksi tetap false. Panduan terperinci: [CLIENT-FINAL-REVIEW](CLIENT-FINAL-REVIEW.md). Bukti 0.9.8 atau hasil CI sintetis tidak berlaku sebagai live smoke 0.9.9. Produksi tidak berubah.
