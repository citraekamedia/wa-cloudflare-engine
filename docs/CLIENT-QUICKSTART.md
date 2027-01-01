# Dedicated client — quickstart (draft untuk review lokal)

Template dedicated per klien, bukan SaaS. Worker, akun Cloudflare, repository privat, Durable Object SQLite SESSION, data dan kredensial harus terpisah. Jangan gunakan akun atau Worker master dan jangan salin session WhatsApp dari instalasi lain. Paket ini belum disetujui untuk distribusi komersial atau deployment.

## Instalasi dan verifikasi lokal
- Periksa manifest paket di luar folder source, hash file, hak distribusi sumber dan third-party notices. Manifest SHA-256 bukan tanda tangan penerbit. Jangan gunakan folder tanpa manifest lengkap.
- Pastikan Node 24.24.0 tersedia. Dari folder source, jalankan `npm ci --ignore-scripts`, `npm audit --audit-level=high`, `npm test`, `npm run typecheck`, `npm run build`, dan `npm run test:runtime`. Build hanya dry-run. Tes runtime memakai binding sintetis; tidak mengirim pesan WhatsApp eksternal.
- Konfigurasi default wrangler.jsonc sudah memakai nama Worker wa-client-<slug> dan branding publik klien. `npm run client:preflight -- --check` memvalidasi bentuk lokal. Pastikan nama unik, account Free sendiri, tidak ada binding/namespace master, dan tidak ada resource berbayar. Gate tidak melakukan provisioning.
- Buat repository privat baru untuk klien dari folder source (tanpa riwayat master), commit hanya file yang diperiksa. Gate lokal memerlukan Git tracked source bersih dan allowlist yang cocok. Jalankan `npm run release:gate -- --build-check` setelah commit dan dry-run.
- Jangan menghubungkan Cloudflare Git integration atau menjalankan deployment sampai review lisensi, persetujuan pemilik akun, kuota Free, backup/rollback dan gate rilis selesai. Tidak ada credential di paket. API_TOKEN dan GEMINI_API_KEY harus dibuat terpisah secara privat pada akun klien; jangan simpan value di Git atau chat.
- Setelah deployment yang terpisah disetujui, verifikasi Version ID, public health, autentikasi, sesi satu nomor uji milik klien, smoke dan observasi 72 jam. Jangan reset sesi aktif atau restore data secara otomatis. Apabila ada limit atau error, hentikan tindakan mutasi, jangan upgrade otomatis.

Paket sumber hanya rancangan untuk review; tidak membuktikan versi produksi, Free usage, lisensi komersial, koneksi WhatsApp, atau stabilitas. One Click Update masih simulasi, bukan pembaruan produksi.
