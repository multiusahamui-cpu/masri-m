# Migrasi Kontrak Cicilan Berjalan

Alat ini memindahkan akad Murabahah yang **masih berjalan** dari pencatatan manual (Excel/buku) ke Masri-M. Setelah diimpor, akad diperlakukan sama seperti akad yang dibuat di sistem:
- kasir menerima angsuran;
- nasabah melihat jadwalnya di Akun Saya;
- ta'zir, pelunasan dipercepat (ibra') dan iqalah berjalan;
- margin diakui otomatis setiap kali angsuran dibayar.

Akad yang sudah lunas tidak perlu dimigrasi. Alat ini otomatis melewatinya.

## Siapa dan di mana

- **Bookkeeping** (role `finance`): menu **Migrasi Kontrak**, lalu unggah file CSV.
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
3. **Isi templat** (unduh dari menu Migrasi Kontrak), satu baris per akad. Simpan sebagai CSV; pemisah titik koma atau koma keduanya diterima.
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
