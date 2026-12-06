# Pengadaan & Pembayaran Pemasok

Alur ini digital dari awal sampai akhir, dan setiap langkahnya meninggalkan jejak:

1. Purchase Order
2. Penerimaan barang atas PO
3. Faktur pemasok (dicocokkan 3 arah)
4. Surat Perintah Bayar (SPB)
5. Pembayaran

Semua dokumennya bisa dicetak atau disimpan sebagai PDF. Setiap persetujuan tercatat di jejak dokumen dan Audit Log.

## Peran

| Langkah | Dibuat oleh | Disetujui | Dokumen |
|---|---|---|---|
| Purchase Order | Gudang Pusat / System Admin / Business Manager | Business Manager bila **di atas batas** | PO-… |
| Penerimaan barang | Gudang (lokasi PO) | – (jumlah ≤ sisa PO, harga = harga PO) | Bukti Penerimaan Barang GR-… |
| Faktur pemasok | Bookkeeping (+ scan / PDF faktur) | – (pencocokan 3 arah otomatis) | AP-… |
| Surat Perintah Bayar | Bookkeeping | Business Manager bila **di atas batas** | SPB-… |
| Bayar transfer | Bookkeeping (wajib no. referensi bank) | – | Bukti Bayar SPY-… |
| Bayar tunai | Kasir kantor pembayar, dari kas shift (menu Kas Keluar) | – | Bukti Bayar SPY-… |
| Transfer stok ke cabang | Gudang / Admin Cabang | Manager Cabang | Surat Jalan TRF-… |

**Pemisahan tugas:**
- Pembuat PO atau SPB tidak bisa menyetujui dokumennya sendiri.
- Satu Business Manager hanya bisa memberi satu suara per dokumen.
- Rekening bank pemasok hanya bisa diisi atau diubah oleh Bookkeeping.

## Parameter (Super Admin → Parameter Bisnis → Pengadaan & Hutang Pemasok)

| Parameter | Default (Indonesia) | Arti |
|---|---|---|
| `purchase.approval_threshold` | Rp 5.000.000 | PO / SPB **di atas** nilai ini wajib disetujui Business Manager. Sampai nilai ini, disetujui otomatis oleh sistem (tetap tercatat). |
| `purchase.dual_approval_threshold` | Rp 100.000.000 | Di atas nilai ini perlu **dua** Business Manager berbeda. Isi 0 untuk mematikan. |
| `purchase.require_po` | aktif | Penerimaan barang dari pemasok wajib merujuk PO yang disetujui. |
| `purchase.require_payment_order` | aktif | Faktur hanya bisa dibayar lewat SPB. |
| `purchase.match_tolerance_pct` | 2% | Toleransi selisih faktur terhadap (jumlah diterima × harga PO). |

Batas nilai bisa diatur berbeda untuk setiap negara (Malaysia, Brunei).

## Pencocokan 3 arah

Saat faktur dicatat, nilainya dibandingkan dengan jumlah yang diterima × harga PO. Hasilnya ditandai pada faktur:

- **Cocok PO**: selisihnya masih dalam toleransi.
- **Selisih PO**: selisih melebihi toleransi. Faktur hanya bisa dicatat bila Bookkeeping menulis keterangan penyebabnya. SPB atas faktur ini juga wajib diberi catatan. Business Manager melihat penanda selisih dan scan fakturnya saat memberi persetujuan.
- **Tanpa PO**: penerimaan barang dibuat sebelum aturan PO berlaku, atau saat parameter `purchase.require_po` dimatikan.

## Jurnal

| Kejadian | Jurnal |
|---|---|
| Barang diterima | Dr 1301 Persediaan · Cr 2101 Hutang Dagang |
| Faktur (pajak / selisih harga) | Dr 1401 PPN Masukan / 1301 · Cr 2101 |
| Bayar transfer | Dr 2101 · Cr 1102 Bank |
| Bayar tunai (kasir) | Dr 2101 · Cr 1101 Kas. Pembayaran ini juga tercatat sebagai kas keluar di shift kasir, sehingga hitung fisik kas tetap cocok. |

## Laporan keuangan

Laporan yang tersedia:
- Laba Rugi
- Neraca
- **Arus Kas** (metode langsung)
- **Perubahan Ekuitas**
- Neraca Saldo
- Buku Besar
- Dana Kebajikan

Setiap laporan punya tombol **Cetak** untuk mencetak atau menyimpan PDF.

Laporan Arus Kas menghitung akun kas & setara kas, yaitu 1101 Kas, 1102 Bank, dan 1103 Dana di Payment Gateway:
- Arus kasnya dikelompokkan ke aktivitas operasi, investasi, dan pendanaan, menurut akun lawannya.
- Perpindahan antar akun kas tidak dihitung sebagai arus kas, misalnya setoran kasir ke bank atau pencairan dana dari payment gateway.
