# SOP dukungan dan troubleshooting — draft
## Informasi minimum tiket
Catat waktu (WIB/UTC), halaman/aksi, versi dashboard, Version ID/commit bila diketahui, kode HTTP, jenis error, status koneksi dan apakah masalah terjadi sekali atau berulang. Sertakan metrik account-wide dari periode yang benar, bukan data pelanggan. Potong/redaksi seluruh nomor, QR, token, API key, account ID privat, kredensial, isi chat, rekening, profil dan URL berisi parameter rahasia. Jangan minta isi secret atau backup utuh.
 
| Gejala | Pemeriksaan aman | Jangan lakukan |
|---|---|---|
| Login 401 | Pastikan domain Worker klien dan API_TOKEN milik instalasi itu; tekan ulang hanya jika token diketahui benar. Operator periksa binding nama secret tanpa melihat value. | Minta token di chat, menimpa token produksi atau memakai token master. |
| Login 500 | Periksa Version ID, status deployment, Observability error yang sudah disanitasi, kondisi kuota DO/SQL. Uji runtime lokal dahulu. | Reset SESSION, restore backup, redeploy tanpa izin. |
| Koneksi offline / QR | Periksa status dan log koneksi, kuota, waktu putus dan recovery. Jika sesi aktif jangan ganggu. Uji nomor baru hanya pada instalasi uji yang diizinkan. | Scan ulang/reset paksa, login berulang, bypass pembatasan WhatsApp. |
| Gemini 502/503 | Periksa status konektivitas, model yang dipilih, kuota dan pengaturan fallback. Pastikan secret tersedia secara privat. | Membagikan key atau upgrade layanan otomatis. |
| Katalog/FAQ tidak tersimpan | Periksa respons HTTP, validasi produk/FAQ, ukuran media dan feedback penyimpanan; gunakan data uji terisolasi. | Hapus data asli, simpan berulang tanpa diagnosis. |
| Order/notifikasi belum sampai | Periksa status order, antrean/hasil submit, handoff dan konfirmasi dari penerima uji yang berizin. | Menganggap submitted = delivered, kirim ulang massal atau mengubah status pembayaran tanpa bukti. |
| Error quota / 1027 | Periksa plan Free, hari UTC dan account-wide usage. Hentikan pengujian tambahan dan periksa kembali setelah reset limit terkait. | Upgrade otomatis, menghapus storage/namespace, mengubah cron produksi tanpa review. |
| Worker Builds gagal | Lihat log build yang disanitasi, commit yang tepat dan versi Node; cocokkan CI/dry-run. | Rollback/redeploy production otomatis, menghubungkan repo master ke akun klien. |
 
## Eskalasi dan recovery
1. Klasifikasikan: akses, konfigurasi, resource, koneksi, bisnis/AI atau build. Dahulukan pemeriksaan read-only yang diizinkan pemilik akun dan redaksi bukti.
2. Reproduksi di clean install lokal atau akun uji dedicated berizin. Catat perbedaan expected/actual. Jika indikasi pelanggaran privasi, gangguan produksi, atau biaya tak terduga, berhenti dan eskalasi ke pemilik.
3. Perbaikan source harus dalam branch/PR, CI dan dry-run; jangan merge/deploy tanpa keputusan gate yang terpisah. Audit sumber perubahan, kompatibilitas data, versi rollback dan backup tervalidasi.
4. Setelah tindakan yang disetujui, periksa health, auth, status, uji transaksi sintetis, crypto/storage, komunikasi nomor uji dan 72 jam observasi akun yang tepat. Jangan restore/reset data otomatis. Catat keputusan, bukti dan batasannya.
 
SOP bukan SLA, izin distribusi, garansi WhatsApp atau jaminan biaya nol.

## Privasi Free dan backup
Ikuti [Commercial Hardening](CLIENT-COMMERCIAL-HARDENING.md): gunakan PRIVASI AI, SETUJU AI, STOP AI; jangan eskalasi dengan mengirim raw chat, prompt, katalog atau history ke Gemini Free. Simpan backup terenkripsi dan passphrase terpisah, periksa hanya data uji secara terisolasi. Jangan meminta password/backup pelanggan melalui chat.
