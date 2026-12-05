# Keamanan Akun, Profil & Dompet Masri-M

Ringkasan fitur Akun Saya (nasabah) dan verifikasi 2 langkah staf, beserta tugas operasional tim.

## 1. Staf: Google Authenticator (TOTP)

| | |
|---|---|
| **Wajib** | Super Admin, System Admin, Keuangan (Bookkeeping), Business Manager, Manager Cabang, Kasir |
| **Opsional** | Peran lain (menu **Keamanan Akun** di sidebar) |
| **Aktivasi** | Saat login berikutnya: pindai QR, masukkan kode 6 digit, simpan 10 kode cadangan |
| **HP hilang** | Pakai kode cadangan; bila habis, Super Admin → Manajemen User → ikon HP merah (**Reset Authenticator**). Pastikan identitas staf dulu. |
| **Darurat** | `STAFF_TOTP_REQUIRED=false` di `server/.env.production` mematikan kewajiban (jangan dibiarkan). |

Kode salah dihitung bersama password salah: 5 kali → akun terkunci 15 menit.

## 2. Nasabah: login & MFA

- **Login**: No. HP + password. Di perangkat baru diminta kode MFA; nasabah bisa mencentang *Percayai perangkat ini* (180 hari).
- **Metode MFA** (pilihan nasabah, menu Akun Saya → Keamanan): WhatsApp (default), email terverifikasi, atau Google Authenticator.
- **Nasabah lama** (sebelumnya masuk dengan kode WhatsApp) wajib membuat password saat masuk berikutnya.
- **Lupa password**: kode WhatsApp + faktor pilihan (email/Authenticator bila dipakai) → password baru; semua sesi & perangkat tepercaya lama dicabut.
- **Keluar dari semua perangkat** tersedia di menu Keamanan.

### Aksi yang wajib verifikasi MFA (tanpa PIN)

| Aksi | Catatan |
|---|---|
| Ganti password, PIN, metode MFA, email, Authenticator | Selalu minta kode |
| Pengajuan pembiayaan online | Wajib masuk Akun Saya; nomor HP pengajuan = nomor akun. Bila baru masuk dengan kode (< 10 menit), tidak diminta kode lagi |
| Pelunasan dipercepat | Hanya dari Akun Saya (atau kasir cabang). Halaman lacak publik menolak |
| Pengajuan KYC dompet | |

**PIN transaksi** (6 digit) hanya untuk membayar dari dompet. 5 kali salah → terkunci 30 menit.

## 3. Profil

Foto profil (selfie kamera depan; diperkecil & metadata EXIF/GPS dibuang di browser), data pribadi umum, alamat KTP
dan alamat domisili terpisah, serta lokasi GPS atas izin nasabah (bisa dihapus). Semua foto nasabah disimpan di
**bucket privat** dan hanya disajikan lewat API (nasabah pemilik / Business Manager untuk KYC; setiap pembukaan foto
KYC oleh staf tercatat di Audit Log). Data identitas yang sudah terverifikasi KYC tidak bisa diubah sendiri.

## 4. Dompet Masri-M

**Dompet tertutup**: top-up lewat VA/QRIS, saldo hanya untuk membayar pesanan & angsuran Masri-M — tidak ada tarik
tunai atau transfer antar nasabah.

| Parameter Bisnis (Keuangan) | Default |
|---|---|
| `finance.wallet_enabled` | aktif |
| `finance.wallet_max_balance` | Rp20.000.000 |
| `finance.wallet_monthly_topup_limit` | Rp40.000.000 |
| `finance.wallet_min_topup` | Rp10.000 |

**Alur**: nasabah unggah foto KTP + selfie memegang KTP, isi NIK/nama/tanggal lahir, verifikasi MFA →
**Business Manager** memeriksa di menu **KYC Dompet** (setujui / tolak dengan alasan) → dompet aktif, nasabah dikabari
via WhatsApp. NIK yang terdaftar pada nomor HP lain ditolak (cegah pengambilalihan identitas).

**Akuntansi** (akun baru **2204 Titipan Saldo Dompet Nasabah**, kewajiban):

| Transaksi | Jurnal |
|---|---|
| Top-up lunas | Dr 1103 Dana di Payment Gateway / Cr 2204 |
| Bayar pesanan dari dompet | Dr 2204 / Cr 2202 Uang Muka Penjualan |
| Bayar angsuran dari dompet | Dr 2204 / Cr 1201 Piutang Murabahah (+ pengakuan margin seperti biasa) |

Menu **Dompet Nasabah** (Keuangan & Business Manager) menampilkan total titipan — **harus sama dengan saldo akun 2204**
di Neraca. Business Manager dapat membekukan dompet (wajib alasan; tercatat di Audit Log).

Pengamanan saldo: setiap mutasi mengunci baris dompet, tercatat di buku besar `wallet_transactions` (saldo sesudahnya),
saldo tidak bisa minus (juga dijaga constraint database), top-up yang dibayar dua kali (webhook berulang) hanya dikreditkan sekali.

### Kepatuhan — wajib dicek sebelum go-live

Menyimpan dana nasabah untuk pembayaran dapat tergolong **uang elektronik** yang diatur Bank Indonesia (izin
penyelenggara, batas saldo, KYC, laporan). Dompet tertutup dengan dana mengendap kecil bisa dikecualikan, tetapi
ketentuannya perlu dipastikan dengan konsultan hukum / BI sebelum dibuka ke publik, termasuk apakah dana titipan
harus dipisahkan di rekening tersendiri. Bila diperlukan, dompet dapat dimatikan sementara lewat `finance.wallet_enabled`.
Tidak ada fitur pengembalian saldo ke rekening bank — permintaan pengembalian saat ini lewat Helpdesk & Keuangan (manual).
