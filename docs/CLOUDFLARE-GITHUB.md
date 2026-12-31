# Deploy dari GitHub (Workers Free)
Status: konfigurasi disiapkan untuk repository baru citraekamedia/wa-cloudflare-engine; cloud deployment belum dilakukan.

## Safety gate
- Pastikan akun Cloudflare memakai Workers Free, bukan Paid, sebelum membuat Worker. Jangan aktifkan Containers, R2, add-on, kartu pembayaran, atau upgrade. Jika dashboard meminta upgrade, berhenti.
- Gunakan hanya satu nomor uji yang dimiliki; satu Durable Object SQLite dengan binding SESSION dan migration `new_sqlite_classes`. Tidak ada VPS, Cloud API, Vercel, Neon atau GitHub Actions.
- Perhitungan durasi: satu DO selalu aktif ≈ 11.059,2 GB-s/hari, dibanding kuota gratis 13.000 GB-s/hari. Limit lain dan operasi outbound dapat menyebabkan kegagalan; tidak ada jaminan 24 jam.
- Repository sebaiknya private. Jangan menyimpan credential WhatsApp, API token, folder .wrangler, .dev.vars atau node_modules di Git.

## Workers Builds
1. Cloudflare Dashboard → Workers & Pages → Create application → GitHub.
2. Otorisasi GitHub untuk repository ini saja, lalu pilih citraekamedia/wa-cloudflare-engine.
3. Gunakan konfigurasi berikut. Nama Worker harus sama dengan wrangler.jsonc.

| Pengaturan | Nilai |
|---|---|
| Worker name | wa-cloudflare-engine |
| Production branch | main |
| Root directory | / |
| Build command | npm ci --ignore-scripts && npm test && npm run typecheck && npm run build |
| Deploy command | npm run deploy |
| Preview builds | Disabled |
| Build environment variable NODE_VERSION | 24.24.0 |

Wrangler custom build.command otomatis memanggil patch saat dry-run, dev dan deploy. Build cache aman karena patch idempotent dan npm ci memperbarui dependency. Jangan mengganti runtime ke Containers. Konfigurasi GitHub Actions tidak diperlukan.
4. Setelah akun Free dan pengaturan diperiksa, Save and Deploy. Tunggu hasil build. Jika ada error, hentikan dan evaluasi; jangan upgrade.
5. Setelah Worker pertama kali terbentuk, Settings → Variables and Secrets → Add → tipe Secret → API_TOKEN. Buat nilai 64 karakter hex secara lokal: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Masukkan sebagai runtime secret, bukan build variable, jangan tempel di GitHub atau chat. Deploy perubahan secret.
6. Cek /health publik. Sebelum API_TOKEN tersedia, semua endpoint lain fail closed (503); setelah secret diset, tanpa token mendapatkan 401. Gunakan petunjuk smoke/QR di README.

## Gate rilis dan kegagalan deployment
- Workflow GitHub Commerce verification harus lulus: npm test, typecheck, build dry-run, dan runtime lokal terisolasi. CI lulus bukan bukti deployment Cloudflare atau koneksi WhatsApp produksi.
- Bila komentar Cloudflare pada PR melaporkan Failed / Not deployed, jangan menyimpulkan penyebabnya hanya dari CI GitHub. Catat SHA, waktu dan tautan build, periksa log build asli, lalu identifikasi apakah kegagalan terjadi pada checkout, dependency/versi Node, patch, build, konfigurasi, kuota Free, atau deploy.
- Jangan memaksa deploy ulang, mengubah SESSION/migration, mereset WhatsApp, mengganti secret, atau meng-upgrade plan untuk mengatasi kegagalan yang belum terdiagnosis. Preview adalah konfigurasi terpisah; nilai Disabled di atas adalah rekomendasi, bukan bukti pengaturan aktual.
- Siapkan perubahan berikutnya dalam branch terpisah/draft PR tanpa merge ke produksi. Pertahankan gate rilis sampai penyebab deployment diketahui dan pemeriksaan aman dilaksanakan.
- Setelah deployment terkonfirmasi cocok dengan SHA, verifikasi /health, /status (dengan token secara privat), sesi dan kuota; smoke eksternal hanya pada penerima uji berizin. Amati stabilitas 72 jam sebelum menyatakan siap komersial.

## Verifikasi
- Cek deploy log dan bindings SESSION / WhatsAppSession SQLite.
- Pastikan smoke (crypto, storage, status, auth) lolos.
- Start, QR, send/receive satu akun uji dan stop. Jangan gunakan nomor bisnis utama. QR live dan koneksi belum diuji.
- Pantau Usage Free, CPU, storage, request, errors; hentikan jika mendekati batas.
- Jangan membuat Worker dengan nama yang telah dipakai oleh proyek lain; bila terjadi konflik, minta persetujuan sebelum perubahan.

## Dokumentasi resmi
- https://developers.cloudflare.com/workers/ci-cd/builds/
- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
- https://developers.cloudflare.com/workers/configuration/secrets/
- https://developers.cloudflare.com/durable-objects/platform/pricing/

## Audit Professional UX v0.9.8 — stage 5 (2026-12-31)
- PR #24 (`63ba8bd`) and draft PR #25 (`c350608`, stage 4) report Cloudflare Failed / Not deployed; stage 4 GitHub CI #107 passed all 185 tests, typecheck, Wrangler dry-run, and isolated runtime smoke. Dry-run previously reported 1534.68 KiB gzip; this is not an upload or a proof of Free-plan acceptance.
- GitHub Connector exposes the Cloudflare bot status and build link, not the underlying Cloudflare account build log. The actual failure cause (including any quota or environment issue) remains unverified. Do not guess or change build commands, plan, secrets, migration, or deployed Worker to fix it.
- Keep PR #25 draft and stacked on PR #24; do not merge either into the production branch until the original Cloudflare build log has been reviewed and the existing safety gate is met. Stage 5 UX changes do not activate deployments or change storage, scheduled jobs, or WhatsApp credentials.
