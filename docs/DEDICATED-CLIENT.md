# Master template dedicated per klien — histori dan kandidat v0.9.9

Status terkini: v0.9.9 kandidat NO-GO; lihat bagian tahap 6 di akhir dokumen. Rancangan awal v0.9.8 di bawah ini bersifat historis.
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


## Tahap 9 — Client Release Manager (review offline)
Manifest tahap 8 tetap dapat dibaca oleh client:update tetapi **tidak terverifikasi**. Gunakan client:release untuk review artefak bertanda tangan. Stable adalah pilihan produksi yang dianjurkan; channel beta harus dipilih eksplisit dan hanya untuk kandidat pengujian. Beta dapat menerima Stable, Stable menolak Beta. Nomor versi tetap major.minor.patch; perubahan artefak/commit dengan nomor versi sama ditolak. Ini bukan mekanisme distribusi atau publikasi rilis.

### Kontrak manifest v1
Publisher harus menyiapkan JSON dengan tepat field berikut; angka dan string ditandatangani bersama, bukan sekadar SHA commit:
- schema: 1; product: "wa-cloudflare-engine"
- version: versi release numerik; commit: SHA Git lengkap 40 hex huruf kecil
- channel: "stable" atau "beta"
- minFrom, maxFrom: rentang versi sumber yang kompatibel, inklusif, maxFrom tidak lebih baru dari version
- storageEpoch: integer positif; maintainer wajib menaikkan ketika kontrak data/session tidak kompatibel. Nilai sama saja tidak membuktikan kode kompatibel; tetap review migrasi, crypto dan penyimpanan.
- artifactBytes: ukuran file tepat, 1 hingga 100 MiB; artifactSha256: SHA-256 hex huruf kecil
- signature: tanda tangan Ed25519 64 byte dalam Base64 standar dengan padding.

Payload untuk signing adalah hasil canonicalManifest(payloadTanpaSignature) di scripts/client-release.mjs: UTF-8 JSON array dengan domain "wa-cloudflare-engine/release/v1" dan urutan field tetap sesuai FIELDS. Tidak ada kunci privat produksi dalam repo, tidak ada pembuatan atau publikasi manifest Stable sungguhan pada tahap ini. Publisher harus menandatangani artefak build yang disetujui di lingkungan terpisah; public key SPKI PEM disalurkan dan fingerprint SHA-256 DER diverifikasi secara independen oleh klien. Jangan mempercayai public key yang didapat dari manifest yang sama atau memasukkan private key ke Git. Rotasi/revokasi kunci belum otomatis; review manual, jangan mengganti key diam-diam.

### Review update dan rollback
Di repo dedicated dengan config dan versi paket yang sesuai manifest saat ini, simpan file release dan public key secara lokal dari sumber terpercaya. Contoh nama file saja:
```sh
npm run client:release -- --check stable trusted-public.pem current.json current.zip target.json target.zip
npm run client:release -- --rollback stable trusted-public.pem current.json current.zip previous.json previous.zip
```
Keduanya memverifikasi signature dari dua manifest dan ukuran/hash kedua artefak, menolak master/config yang menyimpang, memeriksa channel/rentang versi dan epoch storage, serta mencatat SHA/artefak target dan fingerprint config/key. File tidak diekstrak, tidak dieksekusi, tidak diunduh; tidak ada penulisan ke repo atau Cloudflare. Mode check menolak downgrade; rollback memerlukan kandidat lebih lama yang berada di rentang upgrade asal dengan epoch sama. Operator tetap wajib membuktikan kandidat rollback adalah Version ID/commit yang sebelumnya aktif pada Worker klien, bukan sekadar versi lama yang valid. Klaim versi paket lokal bukan bukti artefak yang sedang berjalan. Manifest tidak membuktikan CI/gate deployment/ketepatan isi artefak terhadap source; publisher dan operator harus meninjaunya. SHA-256/ukuran menjamin integritas file yang ditandatangani saat diperiksa, bukan keamanan kode. Tidak ada installer atau eksekusi rollback; canDeploy dan canRollback selalu false. Simpan artefak versi sebelumnya dan backup bisnis yang privat/terverifikasi, jangan menghapus atau reset SESSION. Dilarang merge/deploy sebelum gate Cloudflare dan persetujuan pelanggan terpenuhi.


## Tahap 10 — Update Center (simulasi)
Menu Sistem → Update Center menampilkan versi backend dari pembacaan status yang sudah ada (tidak menambah polling/API/DB write). Simpan keluaran JSON tahap 9 (misalnya redirect stdout CLI langsung, tanpa header npm) ke file lokal:
```sh
node scripts/client-release.mjs --check stable trusted-public.pem current.json current.zip target.json target.zip > review.json
```
Untuk rollback, gunakan --rollback dengan manifest/artefak sebelumnya. Review JSON sendiri bukan manifest bertanda tangan; dashboard hanya memeriksa kontrak/format, arah versi, versi backend teramati dan channel. CLI tahap 9 tetap wajib untuk memverifikasi signature dan artefak dengan public key terpercaya. Commit aktif, akun, Worker dan Version ID belum diverifikasi otomatis. Versi status yang tidak diketahui, berubah, gagal sinkronisasi atau berusia lebih dari 120 detik memblokir simulasi sampai status cocok kembali.

Pilih review JSON (maksimal 32 KB) dan backup bisnis JSON v2 milik klien (maksimal 8 MB, 2.000 entri, dibuat dalam 24 jam terakhir; toleransi jam 5 menit). Pemeriksaan file terjadi di browser secara lokal: struktur baris dan kunci, duplikat, checksum SHA-256 sesuai format backend. Ini bukan validasi restore penuh atau bukti asal/kepemilikan backup; tidak memeriksa relasi/semantik semua baris. Tidak mengunggah backup atau mengakses sesi. Aktifkan persetujuan identitas dan ketik SIMULASI UPDATE atau SIMULASI ROLLBACK sesuai mode. Klik simulasi hanya mencatat hasil di memori (maksimal 20, hilang saat logout/reload), mengonsumsi persetujuan, tidak mengubah instalasi. Pergantian file membatalkan validasi/approval; respons lama diabaikan saat logout atau pilihan berubah. Produksi tetap terkunci, termasuk deploy, rollback kode, pemulihan data dan reset sesi. Tidak ada workflow baru, job otomatis, API baru, atau layanan berbayar.

## Tahap 11 — inventaris source dan gate distribusi
Gunakan [Release Gate](RELEASE-GATE.md) pada checkout master kandidat bersih untuk review allowlist, digest file, dependency lock dan budget bundle internal. Paket ZIP dan distribusi aktual belum dilakukan; hak distribusi, akun Free, backup, signature dan izin klien tetap wajib.


## v0.9.9 tahap 1 — draft paket sumber dedicated (belum rilis)
- Dari master yang bersih dan commit yang ditinjau, `npm run client:package -- --client aceh "Asisten Aceh" "Toko Aceh" AA` menampilkan manifest preview tanpa membuat file. `--write <folder-baru-di-luar-master>` membuat draft lokal secara eksklusif; parent folder harus sudah ada. Tidak ada ZIP, upload, remote repository, account provisioning, credential atau deployment. Ini hanya tool persiapan untuk review; versi runtime tetap 0.9.8 sampai tahap rilis 0.9.9.
- Sumber dibaca dari blob HEAD yang cocok dengan SHA-256 inventaris source bersih; jika line endings berbeda atau checkout berubah, gagal tertutup. Tidak mengambil file untracked, .git, node_modules, session/storage, atau secret lokal. Master-specific operational docs dan audit historis dikeluarkan, README diganti quickstart klien, nama default wrangler.jsonc menjadi wa-client-<slug> dan hanya branding publik dimasukkan. License notice Baileys tetap dipertahankan. Review isi lengkap dan perizinan distribusi tetap diperlukan; bukan secret scanner.
- Output `source/` dan `client-package-manifest.json` (di luar source). Manifest memuat hash per file, commit master dan digest sumber; bukan tanda tangan atau bukti trust. Manifest ditulis terakhir; jika tidak ada, paket tidak lengkap. Folder tujuan yang ada tidak pernah ditimpa; jangan pakai folder parsial.
- Gate preflight dan release gate menerima bentuk master yang ditinjau atau bentuk dedicated yang ketat. Draft dedicated dapat di-init sebagai repository privat setelah review, tanpa menyalin riwayat master. CLI export menolak membuat paket dari dedicated client. CI tetap verifikasi; tidak ada deploy step.
- Produksi 0.9.8 tidak berubah; live WhatsApp, stabilitas 72 jam, Free quota per akun, hak distribusi, backup dan rollback masih menjadi syarat rilis.

## v0.9.9 tahap 2 — clean install dan verifikasi paket
- Verifikasi draft lengkap sebelum Git/dependency install: `npm run client:verify -- /path/to/client-draft` dari checkout master terpercaya. Pemeriksaan read-only: manifest v1, batas ukuran, allowlist, hash setiap file dan digest inventory, file/direktori ekstra, symlink/hardlink, config dedicated, dependency lock, placeholder secret, README dan quickstart. Tidak membuktikan autentisitas atau bebas secret di semua source; tetap review manual/signature.
- Commerce CI pada master sekarang membuat draft nyata dari semua tracked source dalam direktori temp terisolasi, memverifikasi paket sebelum init Git, membuat satu commit sintetis tanpa remote, lalu menjalankan npm ci --ignore-scripts, audit, seluruh unit test, typecheck, dry-run bundle, runtime smoke lokal dan release gate pada source dedicated. Untuk repository dedicated, CI hanya menjalankan rangkaian verifikasi normal tanpa ekspor rekursif. Tidak ada akun/secret/deployment/WhatsApp nyata; dependency install dan audit menggunakan registry. Tambahan langkah menambah penggunaan menit GitHub Actions.
- Versi runtime tetap 0.9.8 hingga gate rilis 0.9.9. Lulus CI bukan bukti deploy nyata atau izin distribusi.

## v0.9.9 tahap 3 — Client Setup Wizard Dedicated
- Dari checkout master tepercaya, bersih dan ditinjau jalankan `npm run client:onboard -- --create` (terminal interaktif). Isikan slug, nama dashboard, nama usaha, inisial logo dan path absolut folder baru yang parent-nya sudah ada di luar master. Preview menampilkan Worker, branding, commit, digest dan jumlah file; ketik persis BUAT PAKET untuk menulis draft. Konfirmasi lain batal tanpa menulis. Master yang berubah saat approval, folder yang sudah ada, symlink parent atau target, path di dalam master, dan source dedicated sebagai master ditolak. Tidak menimpa file. Jika penulisan gagal, jangan menggunakan folder parsial.
- Output adalah paket sumber dan manifest tahap 1, langsung diverifikasi kembali dengan validator tahap 2. Manifest tetap bukan signature. Wizard tidak meminta API_TOKEN, GEMINI_API_KEY, nomor WA atau data pelanggan; tidak membuat secret, account, repo, resource, deployment maupun backup. Wizard lama `client:setup` (hanya draft config) tetap kompatibel.
- `npm run client:onboard -- --review /path/to/client-draft` dari master tepercaya membaca draft utuh yang belum diinstal, menampilkan hasil integritas dan checklist langkah manual. `npm run client:onboard -- --plan` dari source dedicated yang sudah direview memeriksa baseline config, branding publik, dependency lock, contoh secret kosong dan versi Node (jika berbeda, sesuaikan sebelum instalasi); tidak mengeksekusi perintah yang dicantumkan. Tidak memverifikasi signature atau akun; plan dari checkout dedicated tidak membuktikan integritas draft awal. Jangan menjalankan kode dari paket yang belum dipercaya.
- CI master menjalankan wizard dengan jawaban sintetis, melakukan review draft, menjalankan plan dalam salinan dedicated lalu CI clean install tahap 2 hingga release gate. CI dedicated hanya plan dan verifikasi normal. Tahap ini tidak mengalokasikan resource Cloudflare, tidak deploy, dan menambah sedikit menit GitHub Actions. Versi runtime masih 0.9.8; validasi akun dan kesiapan deployment masih tahap selanjutnya.

## v0.9.9 tahap 4 — review kesiapan deployment akun klien
Validator `client:account -- --template` dan `--review` memakai evidence operator dari Dashboard (lihat [panduan](CLIENT-ACCOUNT-REVIEW.md)), hanya pada source dedicated bersih yang telah memiliki commit. Evidence di luar repo; ikat ke Worker, commit, inventory dan config digest. Periksa account ID berbeda, plan Free, pemilik/isolasi, target baru, origin GitHub privat dedicated dan auto-deployment off, kredensial/sesi baru tanpa paid resources. Cek snapshot account-wide UTC aktual, periode build, total SQL storage dan forecast tambahan dengan batas resmi ditinjau 2027-01-01. Null/unknown/masa berlaku lewat, target sudah ada, foreign/mismatched repo, paid atau kuota tanpa headroom memblokir; >=80% warning internal. Tidak memakai API Cloudflare atau token; bukti bukan attestation, canDeploy/canPublish selalu false. CI synthetic menutup akses jika evidence kosong; tidak mengakses akun, tidak mengubah runtime maupun provisioning. Validasi aktual, izin dan gate release belum tersedia untuk distribusi.

## v0.9.9 tahap 5 — paket ZIP dan dokumentasi distribusi
Dari master tepercaya, `client:archive -- --create <absolute-draft> <absolute-new-zip>` membuat ZIP32 STORE deterministik lokal dari draft yang benar-benar cocok dengan HEAD master terbaru. `--verify <absolute-zip> [sha256]` memeriksa struktur canonical dan manifest serta inventory license; `--extract <absolute-zip> <absolute-new-folder> <sha256>` membutuhkan digest terpercaya dan hanya menulis folder baru setelah verifikasi. Tidak menerima format ZIP eksternal, kompresi atau signature claim. Manifests/tanda hash adalah integritas, bukan identitas penerbit. Tidak dipublikasikan atau didistribusikan. Panduan [distribusi](CLIENT-DISTRIBUTION.md), pelanggan, support SOP dan handover ditambahkan. `client:licenses -- --check` membandingkan lockfile dengan inventaris metadata license, termasuk flag LGPL/unknown; review perizinan dan notices manual belum selesai. CI membuat arsip sintetis, verifikasi roundtrip, cek format ZIP dengan unzip, lalu full clean install terisolasi. Runtime 0.9.8 tetap; tidak ada deploy, merge, resource baru atau perubahan produksi.

## v0.9.9 tahap 6 — final gate kandidat
Version root lock/paket, HTTP health/status dan dashboard sekarang 0.9.9 dalam branch kandidat; produksi sebelumnya 0.9.8 tidak berubah. Storage epoch 1, baseline Wrangler/SESSION dan migration tidak berubah. `release:final -- --check` audit teknis lokal + `--template <zip> <sha256>` dan `--review <zip> <sha256> <private-evidence>` untuk bukti tepat commit/digest, akun/test Version ID, CI/Workers Builds, signature, lisensi, smoke, observasi minimal 72 jam, recovery dan persetujuan. Tidak pernah membuka aksi merge/tag/deploy/publish/reset/rollback. Lihat [CLIENT-FINAL-REVIEW](CLIENT-FINAL-REVIEW.md). Status NO-GO selama bukti eksternal belum lengkap. Paket hanya kandidat draft; jangan jual atau deploy hingga review dan izin terpisah.
