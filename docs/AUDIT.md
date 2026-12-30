# Audit kelayakan — 29 Desember 2026

## Upstream yang diaudit
npm @whiskeysockets/baileys@7.3.1, LICENSE aktual MIT, Node >=20. Versi persis dikunci dengan package-lock.json. File node_modules Baileys dan baileys-core 0.6.1 diperiksa langsung melalui npm, bukan tebakan. Tidak menggunakan master.
Dependencies langsung: ws, long, pino, libsignal, lru-cache, @hapi/boom, async-mutex, baileys-core, protococktail, @cacheable/node-cache. Peer opsional seperti sharp, jimp, audio-decode, link-preview-js, better-sqlite3 tidak diaktifkan dalam fitur teks.

| Komponen | Hasil audit |
|---|---|
| ws | upstream menggunakan new WebSocket(url, Node options); diganti transport fetch Upgrade, accept dan EventTarget ke EventEmitter Baileys |
| baileys-core 0.6.1 | loader upstream membaca file WASM dan kompilasi dinamis; diganti import precompiled nosimd.wasm |
| Signal & crypto | local probe membangkitkan credentials; handshake WhatsApp, enkripsi/dekripsi pesan live belum diuji |
| fs auth | tidak gunakan useMultiFileAuthState; adapter DO storage menyimpan credentials dan Signal keys dengan BufferJSON dan transaksi |
| protococktail | masuk bundel; app-state key dipulihkan melalui fromObject |
| logger | pino silent agar QR/credential tidak muncul di log |
| SQLite | new_sqlite_classes, sesuai paket Free; auth adapter menggunakan interface storage KV pada backend SQLite |
| outbound WebSocket | implementasi + mock test; koneksi sebenarnya ke web.whatsapp.com belum terverifikasi |
| alarm | watchdog dan bounded exponential backoff; kode logout/forbidden/replaced/bad session dihentikan |
| QR login | event connection.update menyimpan QR hanya di memori; CLI merender lokal; actual QR belum terbukti |
| inbox/send | satu pesan pribadi teks, dedup berdasarkan jid+message id; live belum terbukti |

## Free plan, satu akun
DO billed duration = 24 x 3600 x 0.128 = 11,059.2 GB-s/hari menurut konvensi contoh pricing Cloudflare. Limit 13,000 GB-s/hari, sisa teoritis 1,940.8 (14.9%). Dua object aktif 24 jam: 22,118.4, melampaui kuota. Semua penggunaan akun berbagi kuota. Tidak menjamin operasi gratis: limit lain, storage, request, CPU, reconnect dan lifecycle dapat menghentikan fungsi. Jangan upgrade plan. Free limit dapat menyebabkan operasi gagal alih-alih overage.
Workers HTTP CPU Free 10ms; cek limit DO tersendiri dan penggunaan aktual. Ukuran bundle saat dry-run ~8.7 MiB uncompressed di bawah limit dokumentasi 64 MiB saat audit.
Outbound WebSocket dan timer membuat DO tidak eligible hibernation; setiap operasi bisa menahan eviction hingga 15 menit, bukan jaminan koneksi persisten tanpa batas. Pemulihan dengan alarm harus diuji pada cloud aktual. WebSocket Hibernation server tidak otomatis berlaku pada koneksi outbound WhatsApp.

## Acceptance checklist (belum dilaksanakan di Cloudflare)
1. Deploy pada akun Free yang belum menggunakan nama Worker.
2. Health/probe/auth smoke sukses; cek CPU, bundle startup dan usage.
3. Start: pastikan upgrade dan QR aktual muncul dalam 60 detik. Scan nomor tes yang dimiliki.
4. Status online dan kirim/terima pesan teks (dua nomor uji berizin); tidak mengandalkan submitted sebagai delivery.
5. Stop lalu start; autentikasi pulih tanpa QR. Uji restart runtime/redeploy setelah penyimpanan credential terkonfirmasi.
6. Uji reconnect sementara serta logout dari HP; periksa retry tidak terus berjalan saat logout.
7. Soak 24 jam; ukur DO GB-s, alarms, requests, CPU, errors, latency. Jika gagal, stop dan catat; jangan mengaktifkan paid.
8. Sebelum produksi: aplikasikan enkripsi credential, retensi data, kontrol akses, rate limit, dedup delivery, pengujian failover dan review ketentuan WhatsApp.

## Sumber resmi
- https://github.com/WhiskeySockets/Baileys
- https://www.npmjs.com/package/@whiskeysockets/baileys/v/7.3.1
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
- https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/runtime-apis/nodejs/
- https://developers.cloudflare.com/workers/runtime-apis/webassembly/
