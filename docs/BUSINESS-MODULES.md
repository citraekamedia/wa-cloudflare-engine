# v0.9.5 — Multi-Purpose Business Catalog
Untuk satu instalasi dedicated per bisnis. Default: Produk Digital (kompatibel data lama), tidak ada konversi/overwrite katalog lama.

## Pengaturan dashboard
1. Masuk ke dashboard dan buka **Katalog & Modul**.
2. Pilih **Modul aktif untuk chatbot WhatsApp**, lalu klik **Aktifkan modul** dan konfirmasi. Hanya satu aktif. Penggantian modul membatalkan seleksi/kode quote lama, menonaktifkan Follow-Up & Automation dan membuang antrean pengiriman terjadwal yang belum terkirim. Riwayat, consent, produk, stok, foto, cart, invoice, CRM dan session tidak dihapus.
3. Pilih **Kelola katalog modul** untuk membuat atau mengedit produk (bisa mengelola modul tidak aktif tanpa mengubah katalog pelanggan). Produk tidak bisa dipindah langsung antar modul, buat produk baru pada tujuan.
4. Tambahkan nama, kategori, deskripsi, foto dan field khusus. FAQ (Knowledge Base) ditampilkan dan disimpan terpisah per modul aktif.
5. Review Identitas, System Prompt, instruksi sales, closing, pesan sambutan, fallback, URL katalog dan payment (pengaturan ini masih global), sesuaikan bisnis. Atur nomor admin di Permintaan admin bila perlu notifikasi WA.
6. Jika diinginkan, review aturan follow-up, consent dan template, lalu aktifkan kembali secara manual.

| Modul | Kolom khusus | Alur |
|---|---|---|
| Produk Digital | Jenis, platform, lisensi, akses, demo, stok terbatas/tanpa batas | BELI / keranjang → invoice / quote → admin |
| Retail / Fisik | SKU, merek, varian, satuan, kondisi, info pengiriman, stok finite | BELI / keranjang → invoice / quote → admin |
| Properti | Tipe, jual/sewa, lokasi, luas tanah/bangunan, kamar, legalitas, kondisi | MINAT / SURVEI → CRM → handoff |
| Dealer / Otomotif | Merek, model, tahun, kondisi, transmisi, kilometer, lokasi unit | MINAT / TEST DRIVE → CRM → handoff |
| Finance / Pembiayaan | Penyedia, tipe, tenor, syarat umum, info biaya/ketentuan | MINAT / KONSULTASI → CRM → handoff |
| Jasa | Paket, area, durasi, informasi booking | MINAT / BOOKING → CRM → handoff |
| Umum | Spesifikasi, lokasi/jangkauan, ketentuan | MINAT → CRM → handoff |

Harga Digital/Retail tetap numerik (IDR, maksimum Rp1 miliar per unit). Jenis harga konsultasi: Hubungi admin, tetap, mulai dari (maks Rp1 triliun). Retail belum menghitung ongkir, pajak, varian inventory per SKU atau integrasi kurir secara otomatis; informasi pengiriman hanya dicatat sebagai field. Invoice menggunakan mekanisme harga dan pembayaran existing. Jika metode pembayaran belum disetel, alur quote existing tetap berlaku.

## WhatsApp
KATALOG, KATEGORI, LANJUT, CARI, DETAIL, FOTO, DEMO menggunakan katalog aktif. Mode transaksi memiliki Beli Sekarang dan checkout existing. Mode konsultasi memiliki tombol Tanya Admin / MINAT nomor; tidak membuat cart, reservasi stok, order, invoice, transaksi, jadwal survei/test drive/booking atau persetujuan otomatis. Inquiry baru tersimpan, pipeline CRM dipromosikan menjadi negotiation (kecuali stage manual lock/otomasi CRM mati), handoff membuat chat dijeda; alert ke admin hanya bila konfigurasi handoff aktif dan nomor valid. Admin dapat menandai inquiry Baru/Dihubungi/Ditutup, serta mengambil alih/selesaikan handoff secara terpisah melalui Permintaan admin. BOT melanjutkan chatbot. Duplikasi inquiry aktif ke produk/pelanggan yang sama digunakan kembali. Order/invoice historis tetap bisa diakses dan dilaporkan pembayarannya lintas pergantian modul.

Finance adalah katalog informasi umum dari operator, bukan kalkulator cicilan, financial advice, pengajuan kredit, kelayakan, keputusan persetujuan atau pengumpulan KTP/rekening/dokumen. Gemini dan memori AI untuk chat pelanggan dinonaktifkan pada modul Finance; perintah, FAQ dan field katalog lokal masih berfungsi. Admin harus menggunakan kanal resmi untuk data sensitif. Jangan masukkan data pribadi dalam deskripsi atau FAQ. Mode lain menggunakan Gemini hanya untuk klasifikasi/rekomendasi berdasarkan katalog yang aktif; AI tidak membuat transaksi.

## API berautentikasi (API_TOKEN)
- GET /api/v1/business-module → `{activeModule,revision}`
- PUT /api/v1/business-module `{"activeModule":"property"}` → settings, clearedFollowups, followupDisabled. Idempotent apabila modul tidak berubah.
- GET /api/v1/products?module=property&limit=50 — tanpa module menggunakan modul aktif. Cursor harus berasal dari modul yang sama.
- POST /api/v1/products: module opsional (default aktif); priceMode, details khusus sesuai tabel. Detail max 160 karakter tiap kolom. ID baru non-digital berprefix zmod-*.
- PUT /api/v1/products/:id: module immutable; foto dan pesanan existing tetap.
- GET /api/v1/knowledge → items, module, revision; kirim revision saat PUT agar perubahan modul di tengah pengeditan ditolak.
- GET /api/v1/inquiries?module=property&limit=30; PUT /api/v1/inquiries/:id dengan status new/contacted/closed.
- Carts/checkout hanya Digital/Retail, cart terpisah; order memiliki module yang bersangkutan untuk order baru. Order lama tanpa module tetap Digital.
- API lama yang tidak mengirimkan revision pada PUT knowledge tetap didukung dan menulis FAQ modul aktif.

## Batasan & verifikasi
Tidak ada migrasi database baru, tidak ada perubahan dependen package selain versi aplikasi, tidak ada pembayaran layanan baru. Desain satu modul aktif bukan implementasi multi-tenant atau multi-module bersamaan. CRM, Inbox, payment, bot identity dan konfigurasi handoff bersifat global per instalasi. Pengaktifan ulang tidak menghidupkan follow-up secara otomatis. Data existing tidak ditulis ulang masal. Pengujian lokal menggunakan data sintetis; perilaku QR, media, pengiriman WA kepada pelanggan, stabilitas dan kuota Free produksi harus diuji terpisah. Jangan reset session untuk mengaktifkan modul.
