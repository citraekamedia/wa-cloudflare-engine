# Master template dedicated per klien — v0.9.8 RC
Status: rancangan dan preflight lokal, belum release atau provisioning. One-client/one-account; bukan SaaS, multi-tenant, atau sistem lisensi.

## Isolasi wajib
- Setiap klien memiliki akun Cloudflare Workers Free sendiri, repo private sendiri, Worker baru dengan nama unik, namespace Durable Object SQLite sendiri, API_TOKEN dan optional Gemini Free key baru, serta satu nomor WhatsApp yang mereka berhak kelola. Binding lokal tetap SESSION, kelas WhatsAppSession, migration v1. Nama binding/kelas yang sama tidak berarti database bersama: isolasi berasal dari akun dan Worker yang terpisah.
- Gunakan salinan source bersih dari commit/tag yang telah disetujui; jangan menyalin .wrangler, .dev.vars, .env, node_modules, backup pelanggan, QR, token, credential, Git remote master yang dapat ditulis, atau data database. Jangan jadikan repo berisi rahasia/data pelanggan sebagai template. Audit riwayat source dan izin distribusi/perangkat lunak pihak ketiga sebelum distribusi. Package master berlabel private/UNLICENSED; bukan bukti lisensi distribusi publik. Pertahankan pemberitahuan lisensi Baileys dan dependensi.
- Jangan hubungkan fork klien ke pipeline produksi master. Perubahan master tidak otomatis mengubah instalasi klien kecuali ada sinkronisasi/push atau konfigurasi deployment yang mengarah ke sumber berubah. Untuk update kelak gunakan versi/tag yang ditinjau, backup milik klien secara privat, CI, persetujuan klien, dan deploy terpisah. Tahap 8 menyiapkan Update Manager offline; eksekusi One Click Update belum diaktifkan.

## Preflight tanpa login Cloudflare
Jalankan di root source bersih:
```sh
npm run client:preflight -- --check
npm run client:preflight -- --client contoh-aceh
npm run client:preflight -- --client contoh-aceh --write
```
Perintah pertama mencocokkan konfigurasi dengan baseline yang ditinjau; kedua hanya menampilkan JSON; ketiga membuat `wrangler.wa-client-contoh-aceh.jsonc` secara eksklusif (gagal jika file sudah ada). Tidak membuat akun, secret, binding, Worker, atau deployment. Nama Worker menjadi `wa-client-contoh-aceh` dan hanya itu yang berbeda dari baseline. File draft diabaikan Git. Nama lokal bukan bukti nama tersedia di akun Cloudflare. Validator sengaja ketat: perubahan config/compatibility/build harus ditinjau sebelum memperbarui baseline.
 
## Checklist operator — sebelum deployment
1. Pastikan kepemilikan repo dan akun sesuai klien, Workers Free (tidak ada billing/add-on), Worker baru dengan nama unik; jangan gunakan nama master atau Worker yang sudah ada.
2. Di repo klien baru saja, review config hasil generator lalu jadikan `wrangler.jsonc`. Jangan ubah config master. Siapkan repo private dan secret runtime baru per klien; isi secara privat di akun klien, jangan di Git/URL/log/chat. Branding publik dashboard dapat disiapkan dengan wizard offline; nama toko/nomor admin tetap diisi pada pengaturan bisnis setelah penerimaan. Jangan mengimpor backup dari master.
3. Jalankan install dependency terkunci, test, typecheck, build dry-run dan runtime smoke lokal. Validasi ukuran bundle dan Free quota aktual di akun klien. Pastikan build/publish branch hanya repo klien, preview dipisahkan/dinonaktifkan sesuai kebijakan. PR #25 masih draft; jangan provisioning sebelum gate rilis lulus.
4. Setelah disetujui untuk deploy klien, cek Version ID sesuai commit, /health, auth dan status memakai Readiness Smoke. Uji crypto/storage dan QR/kirim/terima hanya di lingkungan uji berizin; jangan jalankan reset/send terhadap produksi. Pantau penggunaan aktual HTTP, CPU, DO GB-s, database row writes, dan error selama 72 jam. Jika mencapai kuota, hentikan pengujian tambahan; jangan upgrade otomatis.
5. Catat keputusan go/no-go per klien. Data, session, kredensial, backup dan rollback tiap klien tidak dibagi. Tidak ada jaminan WA online 24/7 atau bebas biaya tanpa evaluasi penggunaan aktual.
 
## Readiness Smoke
`npm run smoke` hanya membuat GET ke /health, /status tanpa token, /__internal/watchdog (harus 404), dan /status dengan token. Tidak menjalankan /probe, send, connect, disconnect, reset, atau restore. Token dikirim via header, hanya HTTPS kecuali localhost; redirect ditolak. Hasil hanya path/status, tidak mencetak profil/token. Pemeriksaan versi opsional `WA_ENGINE_EXPECT_VERSION=0.9.8`. GET status dapat menginisialisasi DO dingin dan memakai kuota; bukan jaminan zero writes dari lifecycle internal. Jangan jalankan terhadap produksi tanpa izin.

## Release gate
Baseline 2026-12-31: main `04d07e6`, PR #25 `a6e6f71` CI #164 lulus 195 tes, preview Cloudflare Failed/Not deployed. Log asli Cloudflare belum tersedia lewat GitHub Connector. Jangan menganggap validator lokal atau CI sebagai bukti deployment, pemakaian Free, keamanan end-to-end, ataupun kelayakan komersial. Tidak ada provisioning/deploy/reset/merge pada tahap ini.

## Tahap 8 — Client Setup Wizard dan Update Manager (offline)

Wizard interaktif (terminal lokal, bukan browser):
```sh
npm run client:setup
```
Isi slug, nama dashboard, nama usaha, inisial logo 1–3 huruf kapital/angka. Wizard menunjukkan preview JSON. Ketik persis SIMPAN untuk membuat file draft baru; jawaban lain membatalkan. Tidak meminta token, nomor WhatsApp, API key, backup, atau data pelanggan. Mode noninteraktif:
```sh
npm run client:setup -- contoh-aceh "Asisten Aceh" "Toko Aceh" TA
npm run client:setup -- contoh-aceh "Asisten Aceh" "Toko Aceh" TA --write
```
Tanpa --write hanya preview. Draft config berisi nama Worker khusus dan tepat tiga variabel publik: BRAND_NAME, BRAND_OWNER, BRAND_MARK. Jangan masukkan informasi privat ke branding. Nama, judul, inisial dan footer dashboard membaca variabel ini dengan validasi/escaping; jika tidak valid gunakan default. Branding bukan profil chatbot atau data toko, tidak mengubah database, dan tidak mengubah WhatsApp. Untuk logo grafis/domain/warna khusus diperlukan tahap terpisah. Master config tidak berubah dan tidak boleh ditimpa.

### Update Manager (persiapan One Click Update)
Jalankan hanya dari repo klien dedicated yang sudah berisi wrangler.jsonc sendiri. Buat manifest JSON lokal yang memuat tiga field: version (major.minor.patch), commit (40 karakter hex SHA commit yang benar), channel (draft atau release). Data manifest diisi dari rilis yang sudah ditinjau, bukan input otomatis dari pembaruan internet. Contoh struktur (ganti placeholder dengan SHA sebenarnya):
```json
{"version":"0.9.8","commit":"<SHA lengkap 40 karakter>","channel":"draft"}
```
```sh
npm run client:update -- --check manifest.json
```
Membaca versi paket lokal (bukan bukti versi live) dan config klien, memvalidasi baseline/branding, membandingkan versi numerik, dan mengeluarkan review plan dengan fingerprint config serta target SHA. Master, config berubah, credential vars, manifest tidak valid, dan opsi selain --check ditolak. Bahkan channel release tidak merupakan bukti persetujuan; canDeploy selalu false. Tidak mengambil kode, menjalankan command, menyalin data, mengunggah backup, menjadwalkan update, atau melakukan rollback. Untuk mengaktifkan update kelak, verifikasi SHA/rilis terpercaya, CI, Version ID produksi klien, backup checksum privat, kompatibilitas skema, persetujuan klien, dan rencana rollback kode terpisah dari pemulihan data. Verifikasi versi backend dengan readiness smoke ketika secara eksplisit diizinkan.
