/**
 * Isi bawaan konten website (bisa diubah Marketing per negara & bahasa di menu Konten Website).
 * Placeholder {…} diisi otomatis dari Parameter Bisnis sehingga angka selalu sesuai sistem:
 *  {cs_whatsapp} {company_name} {min_dp_pct} {max_financing} {ibra_pct} {free_shipping_min}
 *  {payment_expiry_hours} {pickup_hold_days} {return_report_days} {sla_normal_hours}
 */
export type ContentBlock = { title?: string; body?: string; items?: Record<string, string>[] };
export type Lang = 'id' | 'ms' | 'en';

/** Kunci konten yang boleh diedit & jenis isinya (untuk editor Marketing). */
export const SITE_CONTENT_KEYS: Record<string, { label: string; kind: 'steps' | 'faq' | 'promises' | 'compare' | 'text' }> = {
  'order.cash': { label: 'Cara memesan — Beli tunai', kind: 'steps' },
  'order.credit': { label: 'Cara memesan — Cicilan Murabahah', kind: 'steps' },
  compare: { label: 'Perbandingan tunai vs cicilan', kind: 'compare' },
  promises: { label: 'Janji layanan', kind: 'promises' },
  faq: { label: 'Tanya jawab (FAQ)', kind: 'faq' },
  'policy.payment': { label: 'Kebijakan pembayaran', kind: 'text' },
  'policy.shipping': { label: 'Kebijakan pengiriman', kind: 'text' },
  'policy.warranty': { label: 'Kebijakan garansi', kind: 'text' },
  'policy.returns': { label: 'Kebijakan retur & pembatalan', kind: 'text' },
};

export const SITE_CONTENT_DEFAULTS: Record<Lang, Record<string, ContentBlock>> = {
  id: {
    'order.cash': { title: 'Beli Tunai', items: [
      { title: 'Pilih produk', desc: 'Jelajahi katalog, lalu klik "Beli Tunai" untuk memasukkan produk ke keranjang.' },
      { title: 'Checkout', desc: 'Isi nama, No. HP & alamat, lalu pilih pengiriman: armada Masri-M, kurir mitra, atau ambil sendiri di cabang.' },
      { title: 'Bayar', desc: 'Lewat Virtual Account / QRIS, atau di kasir cabang, paling lambat {payment_expiry_hours} jam. Selama itu stok disimpan untuk Anda.' },
      { title: 'Terima barang', desc: 'Lacak pesanan dengan nomor pesanan. Kwitansi bisa dicetak kapan saja.' },
    ] },
    'order.credit': { title: 'Cicilan Murabahah', items: [
      { title: 'Pilih produk & simulasi', desc: 'Klik "Ajukan Cicilan" untuk melihat angsuran tetap per tenor. Uang muka minimal {min_dp_pct}%.' },
      { title: 'Masuk & ajukan', desc: 'Masuk ke Akun Saya (verifikasi nomor HP), isi data sesuai KTP & penghasilan, pilih cabang terdekat.' },
      { title: 'Verifikasi & survei', desc: 'Petugas cabang memeriksa dokumen & melakukan survei singkat. Keputusan umumnya 4–6 hari kerja.' },
      { title: 'Akad & uang muka', desc: 'Tanda tangani akad Murabahah; harga jual & angsuran tetap tertulis jelas. Bayar uang muka di cabang atau online.' },
      { title: 'Terima barang & angsur', desc: 'Barang diantar atau diambil. Bayar angsuran dari Akun Saya (VA, QRIS, dompet) atau di kasir.' },
    ] },
    compare: { title: 'Tunai atau cicilan?', items: [
      { aspect: 'Pembayaran', cash: 'Lunas sekali bayar', credit: 'Uang muka + angsuran tetap tiap bulan' },
      { aspect: 'Harga', cash: 'Harga tunai', credit: 'Harga jual Murabahah (harga tunai + margin), tetap sejak akad' },
      { aspect: 'Syarat', cash: 'Nama, No. HP, alamat', credit: 'KTP, KK, bukti penghasilan & domisili, survei' },
      { aspect: 'Waktu', cash: 'Diproses setelah pembayaran diterima', credit: 'Keputusan umumnya 4–6 hari kerja' },
      { aspect: 'Cocok untuk', cash: 'Dana sudah tersedia', credit: 'Ingin memiliki sekarang, membayar bertahap tanpa riba' },
    ] },
    promises: { title: 'Janji layanan kami', items: [
      { title: 'Tanpa riba, tanpa kejutan', desc: 'Harga jual & angsuran disepakati di akad dan tidak berubah sampai lunas. Tidak ada bunga.' },
      { title: 'Keputusan cepat', desc: 'Pengajuan pembiayaan umumnya diputuskan 4–6 hari kerja, dan statusnya bisa dipantau online.' },
      { title: 'Dilayani manusia', desc: 'CS WhatsApp {cs_whatsapp} membalas pada jam layanan. Pesan di luar jam layanan dibalas pada jam buka berikutnya.' },
      { title: 'Keluhan ditindaklanjuti', desc: 'Setiap keluhan dicatat sebagai tiket dan dipantau sampai selesai (target {sla_normal_hours} jam untuk keluhan umum).' },
      { title: 'Barang asli bergaransi', desc: 'Produk baru dengan garansi resmi sesuai keterangan di halaman produk.' },
      { title: 'Data Anda aman', desc: 'Akun dilindungi password & verifikasi 2 langkah; dokumen identitas disimpan privat.' },
    ] },
    faq: { title: 'Tanya jawab', items: [
      { cat: 'Umum', q: 'Apa itu akad Murabahah?', a: 'Jual beli: Masri-M membeli barang dari pemasok, lalu menjualnya kepada Anda dengan margin yang disepakati di awal. Anda membayar harga jual tersebut secara bertahap. Bukan pinjaman uang berbunga.' },
      { cat: 'Umum', q: 'Apakah ada bunga atau denda?', a: 'Tidak ada bunga. Bila terlambat membayar, dikenakan ta\'zir (sanksi keterlambatan) yang seluruhnya disalurkan ke dana sosial — bukan menjadi keuntungan kami. Bila sedang kesulitan, hubungi CS agar bisa dicarikan solusi.' },
      { cat: 'Pengajuan', q: 'Dokumen apa yang diperlukan?', a: 'KTP, Kartu Keluarga, bukti penghasilan (slip gaji / mutasi rekening / keterangan usaha), dan bukti domisili. Petugas juga akan melakukan survei singkat.' },
      { cat: 'Pengajuan', q: 'Berapa uang muka minimal dan plafonnya?', a: 'Uang muka minimal {min_dp_pct}% dari harga barang. Nilai pembiayaan maksimal {max_financing} per nasabah.' },
      { cat: 'Pengajuan', q: 'Mengapa harus masuk Akun Saya untuk mengajukan?', a: 'Agar pengajuan benar-benar berasal dari pemilik nomor HP. Data Anda tersimpan dan terisi otomatis untuk pengajuan berikutnya.' },
      { cat: 'Pengajuan', q: 'Berapa lama prosesnya?', a: 'Umumnya 4–6 hari kerja sejak dokumen lengkap. Status bisa dicek di Akun Saya atau menu Cek Status.' },
      { cat: 'Pembayaran', q: 'Bagaimana cara membayar angsuran?', a: 'Dari Akun Saya lewat Virtual Account, QRIS, atau saldo dompet Masri-M; atau langsung di kasir cabang. Kwitansi tersedia untuk setiap pembayaran.' },
      { cat: 'Pembayaran', q: 'Bisakah melunasi lebih cepat?', a: 'Bisa. Anda mendapat potongan (ibra\') {ibra_pct}% dari margin angsuran yang belum jatuh tempo. Lakukan dari Akun Saya (dengan verifikasi) atau di kasir cabang.' },
      { cat: 'Pengiriman', q: 'Apa saja pilihan pengiriman?', a: 'Armada Masri-M (dalam kota), kurir mitra, atau ambil sendiri di cabang. Gratis ongkir armada Masri-M untuk pesanan mulai {free_shipping_min}.' },
      { cat: 'Pengiriman', q: 'Bagaimana jika saya ambil sendiri?', a: 'Kode pengambilan muncul di halaman lacak / Akun Saya. Bawa kode tersebut dan KTP asli. Barang disimpan {pickup_hold_days} hari.' },
      { cat: 'Garansi & retur', q: 'Bagaimana jika barang rusak atau tidak sesuai?', a: 'Laporkan paling lambat {return_report_days} hari setelah barang diterima melalui CS atau cabang. Setelah diperiksa, barang diganti, diperbaiki, atau dana dikembalikan.' },
      { cat: 'Akun', q: 'Saya lupa password.', a: 'Pilih "Lupa password" di halaman masuk. Kami kirim kode ke WhatsApp Anda (dan ke metode verifikasi pilihan Anda bila diatur).' },
      { cat: 'Akun', q: 'Bagaimana mengganti nomor HP?', a: 'Demi keamanan, penggantian nomor HP dilakukan di cabang dengan membawa KTP asli.' },
    ] },
    'policy.payment': { title: 'Pembayaran', body: 'Kami menerima pembayaran melalui:\n- Virtual Account & QRIS (konfirmasi otomatis)\n- Saldo dompet Masri-M (dengan PIN transaksi)\n- Tunai atau transfer di kasir cabang\nPesanan tunai yang belum dibayar dalam {payment_expiry_hours} jam dibatalkan otomatis dan stoknya dilepas. Petugas Masri-M tidak pernah meminta password, kode verifikasi, atau PIN Anda.' },
    'policy.shipping': { title: 'Pengiriman', body: '- Armada Masri-M: dalam kota lokasi stok, dijadwalkan bersama Anda; bukti terima difoto.\n- Kurir mitra: nomor resi tampil di halaman lacak.\n- Ambil sendiri: tunjukkan kode pengambilan & KTP asli; barang disimpan {pickup_hold_days} hari.\nGratis ongkir armada Masri-M untuk pesanan mulai {free_shipping_min}. Barang besar dapat memerlukan biaya pemasangan.' },
    'policy.warranty': { title: 'Garansi', body: 'Semua produk baru dan bergaransi resmi; masa garansi tertera di halaman produk. Simpan kwitansi sebagai bukti pembelian. Kerusakan karena pemakaian yang tidak sesuai petunjuk tidak termasuk garansi.' },
    'policy.returns': { title: 'Retur & pembatalan', body: '- Barang rusak, tidak sesuai, atau cacat: laporkan paling lambat {return_report_days} hari setelah diterima. Setelah diperiksa, kami ganti, perbaiki, atau kembalikan dana.\n- Pesanan yang sudah dibayar tetapi belum dikirim dapat dibatalkan dengan pengembalian dana.\n- Pembatalan akad setelah barang diterima (iqalah) diproses cabang sesuai ketentuan akad.' },
  },
  ms: {
    'order.cash': { title: 'Beli Tunai', items: [
      { title: 'Pilih produk', desc: 'Layari katalog, kemudian klik "Beli Tunai" untuk memasukkan produk ke troli.' },
      { title: 'Daftar keluar', desc: 'Isi nama, nombor telefon & alamat, kemudian pilih penghantaran: armada Masri-M, kurier rakan, atau ambil sendiri di cawangan.' },
      { title: 'Bayar', desc: 'Melalui pembayaran dalam talian atau di kaunter cawangan, selewat-lewatnya {payment_expiry_hours} jam. Stok disimpan untuk anda dalam tempoh itu.' },
      { title: 'Terima barang', desc: 'Jejak pesanan dengan nombor pesanan. Resit boleh dicetak bila-bila masa.' },
    ] },
    'order.credit': { title: 'Ansuran Murabahah', items: [
      { title: 'Pilih produk & simulasi', desc: 'Klik "Mohon Ansuran" untuk melihat ansuran tetap bagi setiap tempoh. Wang pendahuluan minimum {min_dp_pct}%.' },
      { title: 'Log masuk & mohon', desc: 'Log masuk ke Akaun Saya (pengesahan nombor telefon), isi maklumat mengikut kad pengenalan & pendapatan, pilih cawangan terdekat.' },
      { title: 'Pengesahan & tinjauan', desc: 'Pegawai cawangan menyemak dokumen & membuat tinjauan ringkas. Keputusan biasanya 4–6 hari bekerja.' },
      { title: 'Akad & wang pendahuluan', desc: 'Tandatangani akad Murabahah; harga jual & ansuran tetap tertulis dengan jelas. Bayar wang pendahuluan di cawangan atau dalam talian.' },
      { title: 'Terima barang & bayar ansuran', desc: 'Barang dihantar atau diambil. Bayar ansuran dari Akaun Saya atau di kaunter.' },
    ] },
    compare: { title: 'Tunai atau ansuran?', items: [
      { aspect: 'Pembayaran', cash: 'Bayar penuh sekali', credit: 'Wang pendahuluan + ansuran tetap setiap bulan' },
      { aspect: 'Harga', cash: 'Harga tunai', credit: 'Harga jual Murabahah (harga tunai + margin), tetap sejak akad' },
      { aspect: 'Syarat', cash: 'Nama, nombor telefon, alamat', credit: 'Kad pengenalan, bukti pendapatan & alamat, tinjauan' },
      { aspect: 'Masa', cash: 'Diproses selepas bayaran diterima', credit: 'Keputusan biasanya 4–6 hari bekerja' },
      { aspect: 'Sesuai untuk', cash: 'Dana sudah tersedia', credit: 'Mahu memiliki sekarang, bayar berperingkat tanpa riba' },
    ] },
    promises: { title: 'Janji perkhidmatan kami', items: [
      { title: 'Tanpa riba, tanpa kejutan', desc: 'Harga jual & ansuran dipersetujui dalam akad dan tidak berubah sehingga selesai. Tiada faedah.' },
      { title: 'Keputusan pantas', desc: 'Permohonan pembiayaan biasanya diputuskan dalam 4–6 hari bekerja dan statusnya boleh dipantau dalam talian.' },
      { title: 'Dilayan oleh manusia', desc: 'CS WhatsApp {cs_whatsapp} membalas pada waktu perkhidmatan. Mesej di luar waktu dibalas pada waktu buka seterusnya.' },
      { title: 'Aduan disusuli', desc: 'Setiap aduan direkodkan sebagai tiket dan dipantau sehingga selesai (sasaran {sla_normal_hours} jam bagi aduan biasa).' },
      { title: 'Barang tulen bergaransi', desc: 'Produk baharu dengan jaminan rasmi seperti dinyatakan di halaman produk.' },
      { title: 'Data anda selamat', desc: 'Akaun dilindungi kata laluan & pengesahan 2 langkah; dokumen identiti disimpan secara peribadi.' },
    ] },
    faq: { title: 'Soalan lazim', items: [
      { cat: 'Umum', q: 'Apakah akad Murabahah?', a: 'Jual beli: Masri-M membeli barang daripada pembekal, kemudian menjualnya kepada anda dengan margin yang dipersetujui di awal. Anda membayar harga jual itu secara berperingkat. Bukan pinjaman berfaedah.' },
      { cat: 'Umum', q: 'Adakah faedah atau denda?', a: 'Tiada faedah. Jika lewat membayar, ta\'zir (caj lewat) dikenakan dan disalurkan sepenuhnya kepada dana kebajikan — bukan keuntungan kami. Hubungi CS jika anda menghadapi kesukaran.' },
      { cat: 'Permohonan', q: 'Dokumen apa yang diperlukan?', a: 'Kad pengenalan, bukti pendapatan (slip gaji / penyata bank / maklumat perniagaan) dan bukti alamat. Pegawai juga akan membuat tinjauan ringkas.' },
      { cat: 'Permohonan', q: 'Berapakah wang pendahuluan minimum dan had pembiayaan?', a: 'Wang pendahuluan minimum {min_dp_pct}% daripada harga barang. Nilai pembiayaan maksimum {max_financing} bagi setiap pelanggan.' },
      { cat: 'Permohonan', q: 'Mengapa perlu log masuk ke Akaun Saya untuk memohon?', a: 'Supaya permohonan benar-benar datang daripada pemilik nombor telefon. Maklumat anda disimpan dan diisi secara automatik untuk permohonan seterusnya.' },
      { cat: 'Bayaran', q: 'Bagaimana membayar ansuran?', a: 'Dari Akaun Saya melalui pembayaran dalam talian atau baki dompet Masri-M; atau di kaunter cawangan. Resit tersedia bagi setiap bayaran.' },
      { cat: 'Bayaran', q: 'Bolehkah saya menyelesaikan lebih awal?', a: 'Boleh. Anda menerima rebat (ibra\') {ibra_pct}% daripada margin ansuran yang belum matang. Lakukan dari Akaun Saya (dengan pengesahan) atau di kaunter cawangan.' },
      { cat: 'Penghantaran', q: 'Apakah pilihan penghantaran?', a: 'Armada Masri-M (dalam bandar), kurier rakan, atau ambil sendiri di cawangan. Penghantaran percuma oleh armada Masri-M untuk pesanan bermula {free_shipping_min}.' },
      { cat: 'Jaminan & pemulangan', q: 'Bagaimana jika barang rosak atau tidak sepadan?', a: 'Laporkan selewat-lewatnya {return_report_days} hari selepas barang diterima melalui CS atau cawangan. Selepas disemak, barang diganti, dibaiki atau wang dikembalikan.' },
      { cat: 'Akaun', q: 'Saya terlupa kata laluan.', a: 'Pilih "Lupa kata laluan" di halaman log masuk. Kami hantar kod ke WhatsApp anda (dan kaedah pengesahan pilihan anda jika ditetapkan).' },
    ] },
    'policy.payment': { title: 'Bayaran', body: 'Kami menerima bayaran melalui:\n- Pembayaran dalam talian (pengesahan automatik)\n- Baki dompet Masri-M (dengan PIN transaksi)\n- Tunai atau pindahan bank di kaunter cawangan\nPesanan tunai yang tidak dibayar dalam {payment_expiry_hours} jam dibatalkan secara automatik. Kakitangan Masri-M tidak akan meminta kata laluan, kod pengesahan atau PIN anda.' },
    'policy.shipping': { title: 'Penghantaran', body: '- Armada Masri-M: dalam bandar lokasi stok, dijadualkan bersama anda.\n- Kurier rakan: nombor penjejakan dipaparkan di halaman jejak.\n- Ambil sendiri: tunjukkan kod pengambilan & kad pengenalan asal; barang disimpan {pickup_hold_days} hari.\nPenghantaran percuma oleh armada Masri-M untuk pesanan bermula {free_shipping_min}.' },
    'policy.warranty': { title: 'Jaminan', body: 'Semua produk adalah baharu dan mempunyai jaminan rasmi; tempoh jaminan dinyatakan di halaman produk. Simpan resit sebagai bukti pembelian. Kerosakan akibat penggunaan yang tidak mengikut panduan tidak termasuk jaminan.' },
    'policy.returns': { title: 'Pemulangan & pembatalan', body: '- Barang rosak, tidak sepadan atau cacat: laporkan selewat-lewatnya {return_report_days} hari selepas diterima. Selepas disemak, kami ganti, baiki atau pulangkan wang.\n- Pesanan yang sudah dibayar tetapi belum dihantar boleh dibatalkan dengan bayaran balik.\n- Pembatalan akad selepas barang diterima (iqalah) diproses cawangan mengikut ketentuan akad.' },
  },
  en: {
    'order.cash': { title: 'Buy with cash', items: [
      { title: 'Choose a product', desc: 'Browse the catalogue and click "Buy Cash" to add the product to your cart.' },
      { title: 'Check out', desc: 'Enter your name, mobile number & address, then choose delivery: Masri-M fleet, partner courier, or branch pick-up.' },
      { title: 'Pay', desc: 'By virtual account / QRIS (or online banking) or at a branch cashier within {payment_expiry_hours} hours. Your stock is held during that time.' },
      { title: 'Receive', desc: 'Track your order with the order number. Receipts can be printed anytime.' },
    ] },
    'order.credit': { title: 'Murabahah instalments', items: [
      { title: 'Choose & simulate', desc: 'Click "Apply for Instalments" to see fixed instalments for every tenor. Minimum down payment {min_dp_pct}%.' },
      { title: 'Sign in & apply', desc: 'Sign in to My Account (mobile number verification), enter your ID and income details, and choose the nearest branch.' },
      { title: 'Verification & survey', desc: 'Branch staff check your documents and do a short survey. A decision is usually made within 4–6 working days.' },
      { title: 'Contract & down payment', desc: 'Sign the Murabahah contract; the sale price and fixed instalments are written clearly. Pay the down payment at the branch or online.' },
      { title: 'Receive & pay', desc: 'Goods are delivered or collected. Pay instalments from My Account (VA, QRIS, wallet) or at the cashier.' },
    ] },
    compare: { title: 'Cash or instalments?', items: [
      { aspect: 'Payment', cash: 'Paid in full once', credit: 'Down payment + fixed monthly instalments' },
      { aspect: 'Price', cash: 'Cash price', credit: 'Murabahah sale price (cash price + margin), fixed from the contract' },
      { aspect: 'Requirements', cash: 'Name, mobile number, address', credit: 'ID card, family card, proof of income & address, survey' },
      { aspect: 'Time', cash: 'Processed after payment is received', credit: 'Decision usually within 4–6 working days' },
      { aspect: 'Best for', cash: 'Funds already available', credit: 'Own it now, pay gradually without interest' },
    ] },
    promises: { title: 'Our service promise', items: [
      { title: 'No interest, no surprises', desc: 'The sale price and instalments are agreed in the contract and never change until paid off.' },
      { title: 'Fast decisions', desc: 'Financing applications are usually decided within 4–6 working days, and you can follow the status online.' },
      { title: 'Real people', desc: 'Our WhatsApp CS {cs_whatsapp} replies during service hours. Messages outside those hours are answered when we next open.' },
      { title: 'Complaints followed up', desc: 'Every complaint becomes a ticket monitored until resolved (target {sla_normal_hours} hours for general issues).' },
      { title: 'Genuine, under warranty', desc: 'New products with official warranty as stated on the product page.' },
      { title: 'Your data is safe', desc: 'Accounts are protected by a password and 2-step verification; identity documents are stored privately.' },
    ] },
    faq: { title: 'Frequently asked questions', items: [
      { cat: 'General', q: 'What is a Murabahah contract?', a: 'A sale: Masri-M buys the goods from the supplier and sells them to you with a margin agreed upfront. You pay that sale price in instalments. It is not an interest-bearing loan.' },
      { cat: 'General', q: 'Is there interest or a penalty?', a: 'There is no interest. Late payments incur ta\'zir (a late charge) that goes entirely to a charity fund — never to our profit. Contact CS if you are having difficulties.' },
      { cat: 'Applying', q: 'Which documents do I need?', a: 'ID card, family card, proof of income (payslip / bank statement / business details) and proof of address. Staff will also do a short survey.' },
      { cat: 'Applying', q: 'What is the minimum down payment and the limit?', a: 'Minimum down payment {min_dp_pct}% of the price. Maximum financing {max_financing} per customer.' },
      { cat: 'Applying', q: 'Why do I need to sign in to apply?', a: 'So that the application really comes from the owner of the mobile number. Your details are saved and pre-filled next time.' },
      { cat: 'Applying', q: 'How long does it take?', a: 'Usually 4–6 working days once documents are complete. Check the status in My Account or the Check Status menu.' },
      { cat: 'Payments', q: 'How do I pay instalments?', a: 'From My Account by virtual account, QRIS or your Masri-M wallet; or at a branch cashier. A receipt is available for every payment.' },
      { cat: 'Payments', q: 'Can I pay off early?', a: 'Yes. You receive a rebate (ibra\') of {ibra_pct}% of the margin on instalments not yet due. Do it from My Account (with verification) or at a branch cashier.' },
      { cat: 'Delivery', q: 'What delivery options are there?', a: 'Masri-M fleet (same city), partner couriers, or pick-up at a branch. Free Masri-M fleet delivery for orders from {free_shipping_min}.' },
      { cat: 'Delivery', q: 'How does pick-up work?', a: 'Your pick-up code appears on the tracking page / My Account. Bring the code and your original ID. Goods are held for {pickup_hold_days} days.' },
      { cat: 'Warranty & returns', q: 'What if the item is damaged or not as ordered?', a: 'Report it within {return_report_days} days of receipt via CS or a branch. After inspection we replace, repair, or refund.' },
      { cat: 'Account', q: 'I forgot my password.', a: 'Choose "Forgot password" on the sign-in screen. We send a code to your WhatsApp (and your chosen verification method if set).' },
      { cat: 'Account', q: 'How do I change my mobile number?', a: 'For your security, mobile numbers are changed at a branch with your original ID.' },
    ] },
    'policy.payment': { title: 'Payments', body: 'We accept:\n- Virtual account & QRIS / online banking (confirmed automatically)\n- Masri-M wallet balance (with your transaction PIN)\n- Cash or transfer at a branch cashier\nUnpaid cash orders are cancelled automatically after {payment_expiry_hours} hours. Masri-M staff will never ask for your password, verification code or PIN.' },
    'policy.shipping': { title: 'Delivery', body: '- Masri-M fleet: within the city of the stock location, scheduled with you; proof of delivery is photographed.\n- Partner couriers: the waybill number appears on the tracking page.\n- Pick-up: show your pick-up code & original ID; goods are held for {pickup_hold_days} days.\nFree Masri-M fleet delivery for orders from {free_shipping_min}. Large items may need an installation fee.' },
    'policy.warranty': { title: 'Warranty', body: 'All products are new with an official warranty; the warranty period is shown on the product page. Keep your receipt as proof of purchase. Damage caused by use contrary to the instructions is not covered.' },
    'policy.returns': { title: 'Returns & cancellations', body: '- Damaged, wrong or defective items: report within {return_report_days} days of receipt. After inspection we replace, repair, or refund.\n- Paid orders that have not been shipped can be cancelled with a refund.\n- Cancelling a contract after the goods are received (iqalah) is handled by the branch under the contract terms.' },
  },
};
