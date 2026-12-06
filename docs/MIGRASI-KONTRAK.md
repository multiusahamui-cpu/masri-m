# Migrasi Kontrak & Saldo Awal

Semua saldo dari pencatatan manual dimasukkan lewat menu **Bookkeeping → Migrasi & Saldo Awal**, dengan satu **tanggal saldo** untuk semua tab:

| Tab | Isi | Bagian dokumen ini |
|---|---|---|
| Kontrak Murabahah | Akad cicilan yang belum lunas | [Kontrak cicilan berjalan](#kontrak-cicilan-berjalan) |
| Kas & Bank | Kas fisik tiap kantor, saldo tiap rekening | [Saldo awal lainnya](#saldo-awal-lainnya) |
| Stok | Hasil opname per lokasi + harga pokok | [Saldo awal lainnya](#saldo-awal-lainnya) |
| Hutang Pemasok | Sisa per faktur | [Saldo awal lainnya](#saldo-awal-lainnya) |
| Piutang Lain-lain | Klaim pemasok, pinjaman karyawan, uang muka | [Saldo awal lainnya](#saldo-awal-lainnya) |

Lawan semua saldo adalah akun penampung **3901 Saldo Awal Migrasi**. Setelah semua masuk, saldo 3901 sama dengan ekuitas pembuka. Halaman yang sama menampilkan ringkasan neraca pembuka per jenis; lihat [Penutupan akun 3901](#penutupan-akun-3901).

# Kontrak cicilan berjalan

Alat ini memindahkan akad Murabahah yang **masih berjalan** dari pencatatan manual (Excel/buku) ke Masri-M. Setelah diimpor, akad diperlakukan sama seperti akad yang dibuat di sistem:
- kasir menerima angsuran;
- nasabah melihat jadwalnya di Akun Saya;
- ta'zir, pelunasan dipercepat (ibra') dan iqalah berjalan;
- margin diakui otomatis setiap kali angsuran dibayar.

Akad yang sudah lunas tidak perlu dimigrasi. Alat ini otomatis melewatinya.

## Siapa dan di mana

- **Bookkeeping** (role `finance`): menu **Migrasi & Saldo Awal**, tab **Kontrak Murabahah**, lalu unggah file CSV.
- **Tim IT** (bila filenya besar atau diimpor per cabang dari server):
  ```bash
  # templat
  docker compose exec -T api node dist/db/import-contracts.js --templat > templat.csv
  # pratinjau (tidak menyimpan apa pun)
  docker compose exec -T api node dist/db/import-contracts.js --tanggal-saldo=2026-12-31 < kontrak.csv
  # impor
  docker compose exec -T api node dist/db/import-contracts.js --tanggal-saldo=2026-12-31 --commit < kontrak.csv
  ```

## Langkah

1. **Siapkan data master dulu.** Cabang harus sudah ada (kode cabang dipakai di file). Bila kolom `email_ao` diisi, akun AO juga harus sudah ada.
2. **Tentukan tanggal saldo.** Ini tanggal posisi data, umumnya sehari sebelum go-live. Sejak tanggal saldo, pembayaran diterima lewat Kasir Masri-M, bukan buku lama. Jangan ada pembayaran yang tercatat di dua tempat.
3. **Isi templat** (unduh dari tab Kontrak Murabahah), satu baris per akad. Simpan sebagai CSV; pemisah titik koma atau koma keduanya diterima.
4. **Unggah untuk pratinjau.** Sistem memeriksa semua baris tanpa menyimpan. Setiap baris diberi status:
   - **Siap**: valid dan akan diimpor;
   - **Salah**: ada alasannya per baris; perbaiki di Excel lalu unggah ulang;
   - **Sudah ada**: nomor kontrak sudah pernah diimpor, dilewati;
   - **Lunas**: tidak diimpor.
5. **Cocokkan total.** Bandingkan *sisa piutang* dan *nilai bersih (akun 3901)* di layar dengan saldo piutang di buku lama per tanggal saldo.
6. **Impor.** Tombol hanya aktif bila tidak ada baris **Salah**. Penyimpanan berlaku semua-atau-tidak-sama-sekali. Mengimpor file yang sama dua kali aman, karena akad yang sudah ada dilewati.
7. **Periksa** menu **Rekonsiliasi Piutang**. Semua akad migrasi harus berstatus *Cocok*.
8. **Nolkan akun 3901.** Setelah neraca pembuka (kas, bank, stok, hutang, piutang) cocok dengan buku lama, Bookkeeping memindahkan saldo **3901 Saldo Awal Migrasi** ke 3101 Modal / 3201 Laba Ditahan dengan jurnal manual.

## Kolom templat

| Kolom | Wajib | Isi |
|---|---|---|
| no_kontrak | ya | Nomor akad lama, maks. 24 karakter, unik. Tetap dipakai di Masri-M. |
| kode_cabang | ya | Kode cabang Masri-M, mis. `PYK01` |
| nama_nasabah | ya | Nama sesuai KTP |
| no_hp | ya | Nomor HP/WhatsApp aktif. Ini identitas login nasabah. |
| nik | disarankan | NIK 16 digit, dipakai untuk mencocokkan nasabah yang sama |
| alamat, kota, email | tidak | Data kontak |
| sku_produk | tidak | SKU di katalog. Kosongkan bila barangnya tidak ada di katalog. |
| nama_barang | ya | Nama barang sesuai akad. Selalu tercatat di akad. |
| jumlah | tidak | Jumlah unit, default 1 |
| tanggal_akad | ya | `DD/MM/YYYY` atau `YYYY-MM-DD` |
| harga_tunai | ya | Harga tunai barang saat akad |
| uang_muka | ya | Uang muka yang dibayar saat akad (0 bila tanpa uang muka) |
| tenor | ya | Jumlah bulan angsuran |
| angsuran | ya | Angsuran per bulan |
| total_angsuran | tidak | Total yang dicicil. Kosong berarti angsuran × tenor. Isi bila angsuran terakhir berbeda. |
| jatuh_tempo_pertama | ya | Jatuh tempo angsuran ke-1. Angsuran berikutnya jatuh tiap bulan pada tanggal yang sama. |
| total_dibayar | ya | Total angsuran yang sudah dibayar s.d. tanggal saldo, tanpa uang muka dan ta'zir |
| tanggal_bayar_terakhir | tidak | Tanggal pembayaran terakhir |
| email_ao | tidak | Akun AO penagih (harus AO cabang yang sama) |
| catatan | tidak | Disimpan di riwayat akad |

Angka boleh ditulis `1.500.000`, `1500000`, atau `Rp 1.500.000`. Untuk MYR/BND yang memakai sen, tulis `1500.50`.

## Apa yang dibuat sistem per akad

- **Nasabah.** Dicocokkan dengan NIK, lalu dengan No. HP. Data nasabah yang sudah ada tidak diubah, kecuali NIK yang sebelumnya kosong. Nasabah baru berstatus KYC *submitted*, artinya dokumen perlu dilengkapi AO.
- **Akad** berstatus **aktif** dengan nomor sistem `MIG-…`, sedangkan nomor kontrak lama tetap menjadi nomor akad. Tidak ada mutasi stok, karena barang sudah di tangan nasabah. Barang di luar katalog memakai produk penampung `MIGRASI-BARANG`, yang tidak tampil di toko.
- **Jadwal angsuran lengkap.** Angsuran yang sudah dibayar dialokasikan dari yang tertua (bisa ada satu angsuran *sebagian*).
- **Tunggakan sebelum tanggal saldo** diberi catatan ta'zir *dibebaskan* senilai 0, karena ta'zir lama mengikuti catatan sistem lama. Angsuran yang terlambat **setelah** tanggal saldo dikenakan ta'zir otomatis seperti biasa.
- **Jurnal saldo awal** (sumber "Saldo awal migrasi", pada tanggal saldo):

  | Akun | Debit | Kredit |
  |---|---|---|
  | 1201 Piutang Murabahah | sisa angsuran | |
  | 1202 Margin Ditangguhkan | | sisa margin* |
  | 3901 Saldo Awal Migrasi | | selisihnya (piutang bersih) |

  \* Sisa margin = sisa angsuran × (total margin ÷ total angsuran), metode proporsional yang sama dengan pengakuan margin di sistem. Total margin = total angsuran − (harga tunai − uang muka). Margin yang sudah diakui sebelum tanggal saldo tetap ada di buku lama (laba ditahan).

## Batasan

- **Iqalah atas akad migrasi.** Nilai barang kembali dihitung dari nilai bersih piutang saat migrasi, karena harga perolehan barang di sistem lama tidak dibawa. Bookkeeping perlu memeriksa jurnalnya.
- **Pembayaran.** Uang muka dan pembayaran sebelum tanggal saldo tidak dibuatkan bukti pembayaran per transaksi; yang dicatat hanya totalnya. Riwayat rinciannya tetap di arsip lama.
- **Dokumen nasabah.** Dokumen KYC (KTP, KK) nasabah lama diunggah AO lewat menu nasabah seperti biasa.

# Saldo awal lainnya

Cara kerjanya sama dengan kontrak:
- unduh templat di tab masing-masing;
- unggah untuk pratinjau, lalu perbaiki baris yang **Salah**;
- impor, yang berlaku semua-atau-tidak-sama-sekali dan aman diulang.

Saldo yang sudah pernah diimpor ditandai **Sudah ada**. Saldo 0 dilewati.

## Kas & Bank

Kolom: `kode_cabang`, `jenis` (`kas` / `bank`), `nama_bank`, `no_rekening` (wajib untuk bank), `saldo`, `keterangan`.

- Isi satu baris per kantor untuk kas (hitung fisik brankas/laci) dan satu baris per rekening bank (saldo rekening koran per tanggal saldo).
- Jurnal: Dr 1101 Kas / 1102 Bank · Cr 3901.
- Daftarkan dulu rekening di menu **Rekonsiliasi Bank**. Rekening yang belum terdaftar tetap bisa diimpor, tetapi diberi peringatan.
- Kas cabang ini adalah saldo buku. Shift kasir pertama tetap dibuka dengan hitungan fisik seperti biasa.

## Stok

Kolom: `kode_cabang` (`HO` = Gudang Pusat), `sku`, `jumlah`, `harga_pokok` (per unit), `keterangan`.

- **Produk harus sudah ada di katalog.** Produk draft boleh. SKU yang tidak dikenal ditolak; tambahkan dulu lewat System Admin → Produk.
- **Dokumen penerimaan.** Sistem membuat satu dokumen **SA-…** per lokasi, dengan pemasok "Saldo awal migrasi". Jurnalnya Dr 1301 Persediaan · Cr 3901. Ini bukan pembelian: tidak menimbulkan hutang, tidak muncul di daftar "penerimaan belum difakturkan", dan tidak bisa difakturkan.
- **Harga pokok** menjadi dasar HPP rata-rata. Stok langsung bisa dijual, ditransfer, dan diopname.
- **Stok yang sudah ada.** Bila lokasi itu sudah punya stok di sistem, saldo awal **menambah** stok tersebut dan diberi peringatan.

## Hutang Pemasok

Kolom: `kode_pemasok`, `nama_pemasok`, `kode_cabang`, `no_faktur`, `tanggal_faktur`, `jatuh_tempo`, `sisa_hutang`, `nilai_faktur`, `keterangan`.

- **Satu baris per faktur yang belum lunas**, sebesar **sisanya**.
- **Pemasok baru.** Bila kode pemasok belum terdaftar dan `nama_pemasok` diisi, pemasok dibuat otomatis. Lengkapi rekening dan terminnya kemudian di menu Pemasok.
- **Jatuh tempo** yang kosong dihitung dari tanggal faktur ditambah termin pemasok.
- **Faktur AP-… terbuka.** Jurnalnya Dr 3901 · Cr 2101 Hutang Dagang. Faktur muncul di umur hutang dan dibayar lewat menu **Hutang Pemasok** seperti biasa.

## Piutang Lain-lain

Kolom: `kode_cabang`, `jenis` (`klaim_pemasok` / `lain`), `kode_pemasok` (untuk klaim), `pihak`, `no_dokumen`, `tanggal`, `saldo`, `keterangan`.

- **`klaim_pemasok`**: klaim barang rusak atau retur yang belum diganti pemasok. Jurnalnya Dr 1203 (buku pembantu per pemasok) · Cr 3901. Klaim bisa dipotongkan saat membayar faktur pemasok, dengan metode *potong klaim*.
- **`lain`**: pinjaman karyawan, uang muka, titipan. Jurnalnya Dr 1209 Piutang Lain-lain · Cr 3901. Pelunasannya dicatat dengan jurnal manual: Dr Kas/Bank · Cr 1209.
- **Piutang cicilan nasabah** tidak diimpor di sini, melainkan lewat tab Kontrak Murabahah.

## Lewat server (tim IT)

```bash
docker compose exec -T api node dist/db/import-opening.js --jenis=stock --templat > stok.csv
docker compose exec -T api node dist/db/import-opening.js --jenis=stock --tanggal-saldo=2026-12-31 --oleh=<email Bookkeeping> < stok.csv
docker compose exec -T api node dist/db/import-opening.js --jenis=stock --tanggal-saldo=2026-12-31 --oleh=<email Bookkeeping> --commit < stok.csv
```

`--jenis` diisi salah satu: `cash`, `stock`, `payable`, atau `receivable`.

# Penutupan akun 3901

Urutan yang disarankan, semuanya pada tanggal saldo yang sama:

1. Kas & Bank.
2. Stok.
3. Hutang Pemasok.
4. Piutang Lain-lain.
5. Kontrak Murabahah.

Setelah itu:

1. **Cocokkan ringkasan neraca pembuka** di halaman Migrasi & Saldo Awal dengan neraca buku lama per tanggal saldo, per jenis saldo.
2. **Selidiki selisih** dengan memperbaiki file lalu mengimpor baris yang kurang. Saldo yang salah dikoreksi dengan jurnal manual, karena jurnal saldo awal tidak bisa dibalik otomatis.
3. **Nolkan 3901** dengan satu jurnal manual di menu Jurnal:
   - Dr 3901 Saldo Awal Migrasi;
   - Cr 3101 Modal Disetor, sebesar modal yang tercatat di akta atau buku lama;
   - Cr 3201 Laba Ditahan, untuk sisanya (bila rugi, sisanya didebit).
4. **Tutup periode** bulan tanggal saldo (menu Tutup Periode) agar saldo pembuka terkunci.
