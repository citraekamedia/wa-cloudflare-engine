# Dedicated client — quickstart (draft untuk review lokal)

**Stage 9:** run upstream metadata checks and dedicated dry-run component review per [License readiness](CLIENT-LICENSE-READINESS.md); this is preparation only, not permission to deploy.

**Stage 8:** before accepting a release candidate verify detached signature and independent fingerprint plus notice report per [Commercial License](CLIENT-COMMERCIAL-LICENSE.md). A signed review is not a release authorization.

Template dedicated per klien, bukan SaaS. Worker, akun Cloudflare, repository privat, Durable Object SQLite SESSION, data dan kredensial harus terpisah. Jangan gunakan akun atau Worker master dan jangan salin session WhatsApp dari instalasi lain. Paket ini belum disetujui untuk distribusi komersial atau deployment.

## Wizard dan rencana instalasi lokal
Operator master tepercaya dapat menjalankan `npm run client:onboard -- --create` untuk mengisi slug, nama dashboard, usaha, inisial dan path absolut folder baru. Preview menampilkan commit, digest, Worker dan branding. Hanya konfirmasi persis `BUAT PAKET` yang menulis draft; verifikasi dilakukan otomatis setelah penulisan. Gunakan `npm run client:onboard -- --review /path/to/client-draft` dari master tepercaya sebelum menginstal dependency atau membuat Git repo. Dari source dedicated yang telah direview, `npm run client:onboard -- --plan` memeriksa konfigurasi, metadata lock dan placeholder secret serta menampilkan langkah pemasangan. Tidak menjalankan perintah install, login Cloudflare, meminta kredensial, mengubah sesi, atau deploy. Plan bukan bukti integritas paket awal, autentisitas penerbit atau kesiapan akun.

## Instalasi dan verifikasi lokal
- Sebelum membuat Git repo atau menginstal dependency, jalankan verifier dari checkout master terpercaya: `node scripts/client-package-verify.mjs /path/to/client-draft` (folder yang memuat source dan manifest). Verifikasi menolak perubahan, file ekstra, symlink, placeholder secret yang terisi dan config non-dedicated. Periksa juga hak distribusi sumber dan third-party notices. Manifest SHA-256 bukan tanda tangan penerbit; jangan menjalankan kode dari paket yang belum dipercaya. Jangan gunakan folder tanpa manifest lengkap.
- Pastikan Node 24.24.0 tersedia. Dari folder source, jalankan `npm ci --ignore-scripts`, `npm audit --audit-level=high`, `npm test`, `npm run typecheck`, `npm run build`, dan `npm run test:runtime`. Build hanya dry-run. Tes runtime memakai binding sintetis; tidak mengirim pesan WhatsApp eksternal.
- Konfigurasi default wrangler.jsonc sudah memakai nama Worker wa-client-<slug> dan branding publik klien. `npm run client:preflight -- --check` memvalidasi bentuk lokal. Pastikan nama unik, account Free sendiri, tidak ada binding/namespace master, dan tidak ada resource berbayar. Gate tidak melakukan provisioning.
- Buat repository privat baru untuk klien dari folder source (tanpa riwayat master), commit hanya file yang diperiksa. Gate lokal memerlukan Git tracked source bersih dan allowlist yang cocok. Jalankan `npm run release:gate -- --build-check` setelah commit dan dry-run.
- Jangan menghubungkan Cloudflare Git integration atau menjalankan deployment sampai review lisensi, persetujuan pemilik akun, kuota Free, backup/rollback dan gate rilis selesai. Tidak ada credential di paket. API_TOKEN dan GEMINI_API_KEY harus dibuat terpisah secara privat pada akun klien; jangan simpan value di Git atau chat.
- Setelah deployment yang terpisah disetujui, verifikasi Version ID, public health, autentikasi, sesi satu nomor uji milik klien, smoke dan observasi 72 jam. Jangan reset sesi aktif atau restore data secara otomatis. Apabila ada limit atau error, hentikan tindakan mutasi, jangan upgrade otomatis.

Paket sumber hanya rancangan untuk review; tidak membuktikan versi produksi, Free usage, lisensi komersial, koneksi WhatsApp, atau stabilitas. One Click Update masih simulasi, bukan pembaruan produksi.

## Review kesiapan akun Free sebelum deployment
Setelah membuat commit awal source dedicated, jalankan `npm run client:account --silent -- --template` dan simpan JSON privat di luar source/repository (template berisi null/unknown, bukan data akun). Isi berdasarkan Dashboard akun milik klien dan pemeriksaan repository private, bukan tebakan. Ikuti panduan `docs/CLIENT-ACCOUNT-REVIEW.md`, lalu `npm run client:account -- --review /path/to/private-evidence.json`. Review mengikat evidence ke Worker, commit dan digest source/config; tidak membaca token atau menghubungi Cloudflare. Jika hasil blocked, jangan lanjut deployment. Walaupun tanpa blocker, persetujuan, bukti akun aktual, hak distribusi, smoke dan observasi tetap wajib; canDeploy selalu false.

## Paket ZIP dan panduan pelanggan
Untuk ZIP draft, gunakan verifier dari master tepercaya dan [panduan distribusi](CLIENT-DISTRIBUTION.md). Verifikasi SHA-256 sebelum ekstraksi, jangan jalankan source yang belum dipercaya. [Panduan pengguna](CLIENT-USER-GUIDE.md), [SOP dukungan](CLIENT-SUPPORT-SOP.md) dan [checklist serah terima](CLIENT-HANDOVER.md) tersedia. Inventaris metadata lisensi wajib diperiksa tetapi bukan izin komersial. ZIP belum dipublikasikan atau disetujui sebagai rilis.

## Kandidat 0.9.9
Sesudah local build dry-run, `npm run release:final -- --check` memeriksa source committed, keselarasan versi, inventory lisensi dan bundle; hasil lokal bukan persetujuan deploy. Versi kandidat 0.9.9, storage epoch tetap 1. Panduan ini tetap draft sebelum pemeriksaan akun aktual, tanda tangan/izin distribusi, smoke dan observasi 72 jam selesai.

Commercial hardening: [privasi AI Free dan backup terenkripsi](CLIENT-COMMERCIAL-HARDENING.md). Gemini hanya memilih gaya tema sintetis setelah persetujuan per chat; data bisnis tetap lokal. Unduh backup terenkripsi, simpan frasa sandi privat, jangan memasukkan bukti atau data pelanggan ke Git. Final Gate schema 2 tetap NO-GO tanpa otorisasi platform dan review aktual.
