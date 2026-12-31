# Deploy dari GitHub (Workers Free)
Status: build produksi v0.9.7 pada main e46706f berhasil menurut Cloudflare GitHub check; traffic aktif dan smoke perangkat nyata belum diverifikasi. Preview PR #25 masih gagal.

## Safety gate
- Pastikan akun Cloudflare memakai Workers Free, bukan Paid, sebelum membuat Worker. Jangan aktifkan Containers, R2, add-on, kartu pembayaran, atau upgrade. Jika dashboard meminta upgrade, berhenti.
- Gunakan hanya satu nomor uji yang dimiliki; satu Durable Object SQLite dengan binding SESSION dan migration `new_sqlite_classes`. Tidak ada VPS, Cloud API, Vercel atau Neon; GitHub Actions digunakan untuk verifikasi kode.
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

Wrangler custom build.command otomatis memanggil patch saat dry-run, dev dan deploy. Build cache aman karena patch idempotent dan npm ci memperbarui dependency. Jangan mengganti runtime ke Containers. GitHub Actions menjalankan verifikasi terpisah dari Workers Builds.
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
- PR #24 telah di-merge ke main; PR #25 tetap di branch pengembangan sampai log preview ditinjau dan gate produksi terpenuhi. Stage 5 UX changes do not activate production deployments or change storage, scheduled jobs, or WhatsApp credentials.

## Audit lanjutan — 2026-12-31
- Main `e46706f87ca698ede707743967da62ad83afedf5`: GitHub CI 52915121120 sukses, Workers Builds 4763a4e8-6568-4c01-b123-9192da88fc83 sukses, Version ID f90bef2e-5428-4764-a7a9-0eb5a586f26b. Ini bukan bukti traffic aktif.
- PR #25 disinkronkan dengan main melalui `b94f4674040d53ff686c293d54545152e37c4360`; CI 52916227975 sukses, preview 8b3bd0ec-d77e-4986-ab05-14648a0dcdcb gagal. Tree konfigurasi build tidak berubah; kegagalan preview belum membuktikan bug kode.
- Tindakan operator: buka Workers & Pages > wa-cloudflare-engine > Settings > Builds; periksa apakah preview aktif dan cocok dengan rekomendasi Disabled. Buka log build preview, catat tahap pertama yang gagal dan pesan error tanpa credential. Jangan ubah production branch, binding SESSION, migration, runtime secret, atau plan. Periksa Deployments dan traffic versi produksi secara terpisah.

## v0.9.8 Release Candidate — stage 6 stability audit (2026-12-31)
- Baseline PR #25 `08294bd`: CI #163 passed 191 tests, typecheck, dry-run and full-worker isolated smoke; preview failed. Latest observed main `04d07e6` is the production branch, not changed by this audit. GitHub build evidence alone is not a live traffic/session/Free usage measurement.
- HTTP: coalesce identical in-flight analytics for the same login and period; reject superseded periods, keep 60-second cache and explicit refresh; old login responses cannot log out new login. No new polling frequency, endpoint, external request or scheduled job.
- Database: identical validated AI, payment and handoff settings skip writes in a transaction; identical FAQ rows reuse IDs and skip writes. First saves and changed settings still persist, revision guard remains. Not a measured reduction in billed row writes.
- Session: read-only status cannot present Online when outbound transport is lost. Existing cron/alarm, retry budget, session generation, auth persistence, binding and migration unchanged. Auth remains durable; at-rest encryption beyond platform storage was not introduced or independently verified.
- The old one-time test invoice cleanup is retired from candidate code: no pending maintenance is executed and existing rows and marker are untouched. Ordinary authorized invoice expiry and explicit user actions are unchanged.
- Gate: keep #25 draft; no production merge/deploy/reset, no live credential access, no paid service. Obtain Cloudflare preview failure log, verify production version/usage and separately validate the real connection and 72-hour observation on authorized test account before release. No live 72-hour result is claimed.

## Stage 7 — deployment readiness (2026-12-31)
- Offline preflight validates reviewed master config and generates a dedicated client configuration under a new name only; no account or resource provisioning. See [Dedicated Client](DEDICATED-CLIENT.md).
- Readiness HTTP smoke is now GET-only, rejects redirects and non-loopback HTTP, verifies auth and optional target version, and does not call probe or send. Runtime initialization can still consume quota; no live smoke was run for this audit.
- Latest observed preview on `a6e6f71` failed; main `04d07e6` remains unchanged. Original Cloudflare log, live account/plan/usage and 72-hour verification remain required. No preview configuration changed.

## Stage 11 — release gate dan recovery
Lihat [Release Gate & Deployment Recovery](RELEASE-GATE.md) untuk bukti build, triage aman, inventaris distribusi dan checklist NO-GO. CI hanya verifikasi; tidak ada perubahan pengaturan Cloudflare.
