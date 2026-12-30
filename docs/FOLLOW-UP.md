# Smart Follow-Up & Automation v0.9.0

Modul pengingat individual berbasis tahap Smart CRM dan invoice. Menggunakan Durable Object SQLite SESSION dan cron watchdog dua menit yang sudah tersedia. Tidak membuat cron, database, dependency atau AI request tambahan. **Otomasi global nonaktif secara default** dan tidak melakukan backfill pelanggan lama.

## Mulai menggunakan
1. Buka dashboard **Follow-Up & Automation**. Atur jam kirim WIB (default 08.00–20.00, akhir eksklusif), batas percobaan harian (default 10, 1–30), serta aturan aktif, jeda 60–10.080 menit, dan template pesan maksimal 600 karakter. Aturan Prospek baru nonaktif secara default; aturan lain tersedia untuk ditinjau. Aktifkan chatbot dan otomasi jika siap.
2. Persetujuan eksplisit wajib. Pelanggan dapat mengetik `FOLLOWUP` untuk membaca penjelasan, `SETUJU FOLLOWUP` untuk mengizinkan pengingat selama 90 hari, atau `STOP FOLLOWUP` untuk berhenti. STOP, STOP PROMO, BERHENTI dan beberapa perintah opt-out eksplisit sejenis juga dikenali. Jika chatbot nonaktif, STOP tetap dicatat tanpa balasan otomatis. Pesan opt-in lama/stale tidak mengaktifkan persetujuan.
3. Persetujuan eksternal yang benar-benar diberikan pelanggan boleh dicatat admin per kontak (catatan bukti maksimal 160 karakter dan konfirmasi eksplisit). Kontak harus pernah mengirim pesan dengan nomor telepon terverifikasi dan alamat chat privat; kontak manual tanpa chat atau LID yang belum dipetakan tidak dapat diikutsertakan. Admin dapat mencabut kapan saja. Admin tidak boleh mengaktifkan kembali kontak yang sudah opt-out; pelanggan sendiri harus mengirim SETUJU FOLLOWUP.
4. Klik Buka profil CRM → Follow-up atau cari pelanggan pada halaman Follow-Up. Lihat persetujuan, status aturan, jadwal, dan percobaan terakhir. Klik Jadwalkan sesuai aturan untuk satu kontak yang memenuhi syarat; tidak ada tombol kirim langsung/daftar massal. Klik Batalkan untuk membatalkan jadwal tanpa mencabut izin.
5. Otomasi menjadwalkan setelah respons chatbot yang memenuhi syarat pada percakapan baru dengan consent aktif; persetujuan melalui chat dapat memicu jadwal pertama. Untuk invoice terbaru yang selesai, perubahan status admin memicu penjadwalan purnajual. Tidak ada pengiriman langsung ketika menyimpan aturan atau consent admin, dan tidak ada pemindaian seluruh CRM.
6. Muat antrean/riwayat secara manual. Jadwal aktual tidak dijamin tepat menit karena cron, kesehatan koneksi, jam kirim, dan kuota. Jadwal kedaluwarsa tujuh hari setelah waktu jatuh tempo, atau saat persetujuan tidak lagi berlaku.

## Aturan
| Rule | Kondisi |
|---|---|
| prospect | Tahap Prospek, tanpa invoice aktif yang menghalangi |
| interested | Tahap Tertarik |
| negotiation | Tahap Negosiasi |
| invoice | Invoice terbaru pending, belum ada klaim pembayaran |
| after_sale | Invoice terbaru berstatus fulfilled |

Invoice yang sudah diklaim, confirmed atau processing tidak memenuhi syarat reminder. Invoice dan purnajual berlaku per ID invoice, bukan berdasarkan tebakan AI. Pengingat tahap non-invoice berlaku satu kali per tahap per kontak; percobaan satu kali untuk invoice/purnajual masing-masing pada invoice yang sama. Tahapan Closing tanpa invoice legacy tidak diberi pengingat pembayaran. Tidak ada verifikasi pembayaran otomatis.

Placeholder valid: {nama}, {toko}; untuk invoice/purnajual juga {invoice}, {total}. Instruksi STOP FOLLOWUP ditambahkan pada semua template. Template tidak menambahkan rekening atau link pembayaran baru otomatis. Pelanggan tetap bisa menggunakan chatbot setelah stop.

Pesan masuk teks yang diterima dan dideduplikasi membatalkan jadwal sebelum respons diproses dalam transaksi inbox yang sama; balasan sebelum jatuh tempo memblokir pengingat yang sama sampai tahap/invoice baru atau opt-in ulang melalui WhatsApp. Lampiran privat yang dikenali membatalkan jadwal tanpa unduhan/penyimpanan attachment atau analisis bukti bayar. Caption STOP eksplisit diproses sebagai perintah. Aktivitas dari luar engine (misalnya pesan admin manual langsung di aplikasi WhatsApp) tidak otomatis terdeteksi sebagai handoff. Jangan gunakan reminder untuk pelanggan yang tidak setuju.

## Pengaman dan kuota
- Per pelanggan maksimal satu job pending dan minimum 24 jam antarpercobaan. Maksimal 100 job pending global, 10 job jatuh tempo diperiksa dan 2 percobaan per cron tick, dengan cap global 1–30 percobaan per hari WIB. Cap adalah pembatas aplikasi, bukan jaminan batas WhatsApp atau kuota Free.
- Saat offline, antrean menunggu (sampai kedaluwarsa). Saat fitur nonaktif atau di luar jam kirim, tidak melakukan pengiriman. Semua syarat diperiksa ulang tepat sebelum claim: consent, nomor/chat, status chatbot dan handoff, tahap CRM/invoice, aktivitas pelanggan, jendela waktu, cooldown, cap, dan revisi aturan.
- Mengubah aturan/aktivasi membersihkan seluruh pending job, tanpa menghapus consent maupun riwayat. Menyimpan pengaturan identik tidak membersihkan antrean. Penjadwalan baru dipicu dari percakapan yang memenuhi syarat atau admin per kontak.
- Claim dipersistenkan sebelum transport, mengeluarkan job dari antrean dan memperbarui cap/marker percobaan. Jika restart, kegagalan, unknown, atau koneksi hilang setelah claim, tidak ada auto-resend. Catatan sending lebih dari dua menit tampil sebagai unknown. Submitted adalah penyerahan ke transport, bukan bukti delivery/receipt. Pesan yang sudah diserahkan ke jaringan tidak dapat ditarik kembali.
- Riwayat menyimpan metadata percobaan, pembatalan manual, dan penolakan guard saat jatuh tempo; tidak menyimpan isi template hasil personalisasi kecuali opsi riwayat keluar Smart CRM aktif. Pembatalan karena balasan/STOP/ubah pengaturan tidak membuat log per job tambahan; status persetujuan, marker balasan dan antrean diperbarui. Tidak ada polling tambahan; antrean tersimpan sebagai array terbatas satu row. Tidak ada penagihan baru; actual quota dan 24 jam soak harus diukur produksi.

## API
Semua endpoint memerlukan API_TOKEN. Tidak ada endpoint publik untuk menjalankan queue/send langsung.
- GET/PUT /api/v1/followup/settings – enabled, dailyLimit, startHour, endHour, rules (enabled, delayMinutes, template per rule); revisi server, respons PUT {settings,cleared}.
- GET /api/v1/followup/queue – item terjadwal, kapasitas, jumlah percobaan harian WIB, status waktu/aktivasi.
- GET /api/v1/followup/contacts/:id – persetujuan, alasan eligibility, aturan, jadwal.
- PUT /api/v1/followup/contacts/:id – status granted/revoked; granted memerlukan confirm:true dan note bukti nyata. Nomor tujuan tidak dapat diberikan atau diubah melalui endpoint.
- POST /api/v1/followup/schedule/:id – jadwal idempotent sesuai fase aktif/aturan; 409 jika tidak memenuhi syarat.
- POST /api/v1/followup/cancel/:id – batalkan job tanpa mencabut consent.
- GET /api/v1/followup/history?limit=30&cursor=... – riwayat berpaginasi.
