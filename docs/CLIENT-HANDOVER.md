# Checklist serah terima pelanggan — draft kosong

**Stage 9:** include source-mapped license gaps, native and lock SBOM, actual dry-run component report, independent rights approval and current detached signature. Do not distribute unreviewed native artifacts or claim completeness.

**Stage 8:** include reviewed SBOM and Third-Party Notices, actual license/rights review, detached signature and trusted public fingerprint from independent channel. Never hand over private signing key or claim commercial clearance based on CI. See [Commercial License](CLIENT-COMMERCIAL-LICENSE.md).
Isi hanya pada private ticket/dokumen yang disetujui pemilik; jangan commit bukti aktual, token atau data bisnis ke Git. Template ini bukan bukti acceptance dan jangan tandai selesai tanpa verifikasi.
 
## Sebelum penerimaan
- [ ] Pelanggan menyetujui ruang lingkup dedicated, risiko koneksi WhatsApp non-Cloud-API, batas Free dan penggunaan yang diizinkan.
- [ ] Otorisasi platform/privasi dan persetujuan AI synthetic-only telah ditinjau; backup terenkripsi, passphrase terpisah, dan bukti preflight/post-deploy akun terdokumentasi.
- [ ] Hak distribusi dan third-party license/notice ditinjau; artefak source, digest dan otentisitas penerbit dibuktikan.
- [ ] Akun Cloudflare Free klien, repository privat, nama Worker baru, namespace SQLite terpisah dan kuota actual diverifikasi.
- [ ] Source commit, artefak, CI, build dry-run, review akun, persetujuan, backup/rollback serta release gate tercatat.
- [ ] API_TOKEN dan optional Gemini key ditetapkan secara privat oleh pemilik di Worker yang benar; tidak disalin dari master.
 
## Setelah deployment yang disetujui
- [ ] URL Worker, Version ID dan commit cocok; health, auth dan akses dashboard terbukti.
- [ ] Uji koneksi WhatsApp, crypto, penyimpanan dan reconnect menggunakan nomor uji milik klien tanpa mengganggu sesi lain.
- [ ] Uji sambutan, AI/fallback, FAQ, katalog, checkout/invoice, pembayaran manual, status order, handoff dan analytics sesuai scope.
- [ ] Bukti submit/delivery dibedakan; tidak memakai transaksi atau data pelanggan sebagai data uji.
- [ ] Pantau metrik/kuota dan gangguan selama 72 jam; jika observasi gagal atau tidak lengkap, status pending.
- [ ] Pelanggan menerima panduan pengguna dan SOP dukungan, memahami backup bisnis berbeda dari recovery sesi, serta Update Center hanya simulasi.
 
Keputusan: PENDING sampai seluruh bukti ditinjau dan pemilik serta operator menyetujui secara terpisah. Jangan menyertakan token, nomor WA, rekening, QR, backup atau snapshot data dalam paket.
