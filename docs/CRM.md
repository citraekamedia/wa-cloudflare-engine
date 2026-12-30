# Smart CRM v0.8.0
Modul CRM lokal ke SQLite Durable Object SESSION yang sama. Tidak ada binding, migrasi, cron, billing atau penyimpanan eksternal baru. Semua endpoint CRM memerlukan API_TOKEN yang sama dengan dashboard, melalui Authorization Bearer. Jangan membagikan token atau menaruh data pelanggan di konteks Gemini tanpa persetujuan.

## Cara menggunakan
1. Masuk dashboard dan buka Smart CRM. Kontak inbound existing otomatis tampil (nama, nomor internasional jika terverifikasi, atau LID). Tambah manual jika diperlukan; tindakan ini tidak mengirim pesan.
2. Buka profil untuk mengedit nama, maks. 12 tag internal (masing-masing 32 karakter, tanpa koma), catatan maks. 600 karakter, tahap pipeline dan kunci tahap. Kunci menghentikan promosi otomatis, tetapi admin tetap dapat mengedit.
3. Cari berdasarkan nama/nomor/ID/tag, pilih tahap/tag, dan klik Cari. Pencarian memeriksa maksimal 100 record tiap permintaan (30 hasil default dashboard), sehingga halaman kosong belum tentu tidak ada hasil. Klik Muat pelanggan berikutnya jika ditampilkan. Angka tahap hanya menghitung pelanggan yang dimuat pada filter saat ini.
4. Untuk membaca pesan dan transaksi, buka profil lalu pilih Muat riwayat/Muat transaksi. Hasil yang telah dimuat diurutkan waktu terbaru; urutan global hanya lengkap setelah seluruh halaman yang relevan dimuat.
5. Dalam Pengaturan CRM, aktifkan Tanya nama bila diinginkan. Edit pertanyaan. Pada AI Sales Assistant, gunakan sambutan misalnya “Halo {nama}, selamat datang! Ada yang bisa kami bantu?”. Nama kosong akan disapa Kak. Saat pelanggan tanpa nama mengirim sapaan (halo/hai/hi, assalamualaikum, selamat pagi/siang/sore/malam), bot bertanya satu kali dan menginstruksikan `NAMA Budi` (gunakan huruf besar pada kata NAMA), `Nama saya Budi`, `nama: Budi`, atau `LEWATI`. Chat belanja lain tidak dihalangi. Nama yang telah disimpan tidak ditanya ulang; pelanggan dapat memperbaruinya dengan perintah yang sama ketika fitur aktif. LEWATI mengingat pilihan pelanggan. Admin tetap dapat mengedit nama.
6. Perekaman keluar bersifat opsional dan tidak retroaktif. Aktifkan bila perlu untuk bot, balasan admin melalui handoff, serta notifikasi status order. Media tercatat sebagai ringkasan teks, bukan file. Percakapan manual langsung dari aplikasi WhatsApp atau pesan uji /send tidak direkam sebagai riwayat CRM keluar. Submitted berarti diserahkan ke transport WhatsApp, bukan konfirmasi delivery. Unknown tidak otomatis dikirim ulang.

## Pipeline
| Tahap | Pemicu otomatis |
|---|---|
| Prospek | Kontak baru atau kontak lama tanpa tahap |
| Tertarik | Permintaan katalog/pencarian, detail, foto, demo atau informasi produk tersimpan |
| Negosiasi | Tambah produk valid ke keranjang atau quote checkout valid |
| Closing | Pesanan/invoice berhasil dibuat secara atomik |
| Pelanggan | Admin menandai pembayaran terverifikasi atau order selesai |

Tahap otomatis aktif default, dapat dimatikan global atau dikunci per kontak. Tidak ada penurunan tahap otomatis (termasuk pembatalan). Tidak ada penilaian AI terhadap niat pelanggan atau verifikasi otomatis pembayaran. Order lama tidak diproses ulang untuk backfill tahap; gunakan riwayat dan edit manual.

## API
- GET/PUT /api/v1/crm/settings: askName (boolean), autoStage (boolean), saveOutgoing (boolean), namePrompt (1–240 karakter).
- GET /api/v1/crm/customers?limit=30&q=...&stage=...&tag=...&cursor=...: items, nextCursor, scanned. Tag case-insensitive. Stage: prospect/interested/negotiation/closing/customer.
- POST /api/v1/crm/customers: phone (8–15 digit internasional, boleh awalan +), name (opsional), stage/tags/notes/stageLocked (opsional); 409 jika nomor sudah tersimpan. Tidak memvalidasi nomor terhadap WhatsApp.
- GET/PUT /api/v1/crm/customers/:id: nama, stage, tags, notes, stageLocked dapat diedit; identitas phone/jid/lid tidak dapat diubah dengan endpoint ini.
- GET /api/v1/crm/history/:id?direction=in|out&limit=30&cursor=...: items, nextCursor, scanned. Arah masuk menggunakan kunci pesan existing (canonical PN atau alias LID yang diketahui). Cakupan historis terbatas pada identitas yang dapat dicocokkan dengan aman, termasuk kontak lama yang belum memiliki firstSeenAt. Identitas LID tanpa PN tidak digabung secara spekulatif.
- GET /api/v1/crm/orders/:id?limit=30&cursor=...: invoice/order milik kontak dari data existing; ringkasan tanpa metode pembayaran.

## Kuota, privasi, reliabilitas
Tidak ada duplikasi penyimpanan untuk inbound/order. Promosi otomatis menulis profil hanya saat tahap maju; sapaan menulis status onboarding satu kali, nama/tag/catatan ditulis bila berubah. Perekaman keluar menambah satu row per percobaan yang tercatat, sehingga nonaktif secara default. Fitur ini tidak melakukan polling sendiri atau pemanggilan AI tambahan. Paginasi membatasi pembacaan; untuk data besar, total pembacaan meningkat bila semua halaman dimuat. Tidak ada angka penghematan akun Cloudflare yang diklaim tanpa pengukuran produksi. Simpan data yang dibutuhkan saja, lindungi API_TOKEN, dan informasikan kebijakan privasi kepada pelanggan. Data lama dan sesi WA dipertahankan; pengujian live pada nomor milik sendiri dan soak kuota 24 jam tetap diperlukan.
