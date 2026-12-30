# WA Cloudflare Engine v0.2.0 — experimental
Proof of concept untuk satu akun WhatsApp milik pengguna, berbasis Baileys 7.3.1 (MIT), TypeScript, Cloudflare Worker dan SQLite-backed Durable Object. Tidak memakai Containers, VPS, Cloud API, Vercel, Neon atau D1. Belum production-ready; layanan WhatsApp asli belum diuji. Sesuaikan penggunaan dengan ketentuan WhatsApp dan persetujuan penerima. Tidak ada fitur blast.

## Dashboard pengujian online
Buka URL workers.dev (root /). Masuk memakai API_TOKEN yang sudah dibuat sebagai runtime Secret Cloudflare. Token hanya disimpan di memori tab, tidak di URL atau browser storage. Klik Runtime Test, lalu Connect; QR muncul bila protokol berhasil, scan melalui Perangkat tertaut milik sendiri. Refresh Inbox dan Log Diagnostik. Test kirim hanya ke satu nomor uji berizin. Disconnect setelah selesai. Tidak perlu CMD.
Dashboard hanya menambahkan UI, jalur /qr.svg, /logs dan /reconnect. API lama dan migration Durable Objects dipertahankan; tidak memerlukan layanan berbayar tambahan. Login, probe dan QR live tetap harus diuji pada Cloudflare.
 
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
Smoke tidak mencoba koneksi WhatsApp. Untuk uji online dengan nomor cadangan milik sendiri:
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
Ganti nomor placeholder dengan nomor uji yang berizin dalam format internasional angka saja. Status submitted bukan bukti delivered. Stop mempertahankan sesi; start kembali untuk uji reconnect tanpa scan. Untuk memutus tautan permanen, hapus perangkat tertaut di aplikasi WhatsApp. Jangan hapus kredensial lokal sebelum siap memasangkan ulang.

## Deployment melalui GitHub dan Cloudflare Workers Builds

Lihat [panduan deployment GitHub](docs/CLOUDFLARE-GITHUB.md). Tidak dibutuhkan GitHub Actions. Setup akun dan deploy aktual hanya setelah akun Free diverifikasi.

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
- GET /status — status proses saat ini; setelah eviction mungkin offline meski enabled.
- POST /start — mengaktifkan engine, mengembalikan status saat ini (202 bukan berarti terhubung).
- GET /qr — artefak QR sensitif, nullable.
- GET /inbox — maksimal 100 catatan awal urutan key, bukan feed riwayat lengkap.
- POST /send — satu pesan teks untuk satu nomor berizin.
- POST /stop — memutus koneksi, menonaktifkan alarm, mempertahankan autentikasi.
- GET /qr.svg — QR login SVG, hanya bila QR tersedia.
- GET /logs — maksimal 40 event diagnostik tanpa QR, token, nomor atau isi pesan.
- POST /reconnect — stop dan start memakai sesi tersimpan.
Dashboard statis dan /health publik; semua API sesi memerlukan Bearer token minimal 32 karakter.

## Batas penting
- Belum ada konfirmasi handshake, QR nyata, kirim/terima live, operasi 24 jam atau reconnect live.
- Auth state tersimpan di DO storage; belum ada lapisan enkripsi aplikasi, rotasi kunci, isolasi multi-tenant atau penghapusan/retensi inbox otomatis. Jangan gunakan data pelanggan nyata.
- Watchdog 15 menit dan backoff 6 kali merupakan strategi awal, bukan SLA; runtime bisa mengakhiri koneksi.
- Transport hanya WebSocket upgrade dan frame binary/text, tidak mengimplementasikan proxy agent, ping/pong Node ws, atau semua ekstensi ws. Cloudflare menjalankan ping/pong protokol.
- Tidak ada chatbot AI, media, broadcast, pairing code, atau Cloud API. Tahap berikutnya: live pairing dan soak test dahulu.
- Baileys adalah proyek pihak ketiga tidak resmi; risiko perubahan protokol dan pembatasan akun. File lisensi upstream disertakan. Source prototipe ini tidak diberikan lisensi distribusi baru tanpa keputusan pemilik proyek.
