/**
 * Data awal strategi pengadaan Masri-M (5 Des 2026): produk fokus elektronik rumah tangga + mitra B2B.
 * Diimpor oleh db/import-catalog.ts (aman diulang: baris yang sudah ada TIDAK ditimpa).
 *
 * Produk: hanya model dengan nomor tipe yang jelas; spesifikasi hanya yang disebut sumber riset pasar.
 * Masuk sebagai DRAFT tanpa harga jual — System Admin melengkapi berat/dimensi/garansi, foto,
 * dan harga jual (setelah harga beli dari distributor diketahui), lalu mengaktifkan.
 * Mitra: verified=true hanya bila diambil dari halaman resmi; sisanya wajib dicek saat dihubungi.
 */
export const IMPORT_CATEGORIES: [code: string, name: string, group: 'electronics' | 'furniture'][] = [
  ['TV', 'Televisi', 'electronics'], ['KULKAS', 'Kulkas', 'electronics'], ['MESINCUCI', 'Mesin Cuci', 'electronics'],
  ['AC', 'AC', 'electronics'], ['DAPUR', 'Peralatan Dapur', 'electronics'],
  ['KIPAS', 'Kipas Angin', 'electronics'], ['RUMAH', 'Peralatan Rumah Tangga', 'electronics'],
  // Furnitur: 7 tipe yang lazim di toko furnitur Indonesia
  ['SOFA', 'Sofa & Kursi Tamu', 'furniture'], ['KASUR', 'Kasur & Spring Bed', 'furniture'], ['RANJANG', 'Tempat Tidur / Dipan', 'furniture'],
  ['LEMARI', 'Lemari Pakaian', 'furniture'], ['MEJAMAKAN', 'Meja & Kursi Makan', 'furniture'], ['RAKTV', 'Rak & Meja TV', 'furniture'],
  ['MEJABELAJAR', 'Meja Belajar & Kerja', 'furniture'],
];

export interface ImportProduct {
  sku: string; name: string; brand: string; category: string; description: string; specs: string[];
  isBulky?: boolean; requiresInstallation?: boolean;
  /** Harga acuan pasar (marketplace) saat riset — BUKAN harga jual; hanya untuk catatan internal. */
  marketRefIdr?: number;
}

export const IMPORT_PRODUCTS: ImportProduct[] = [
  // ----- Samsung -----
  { sku: 'SAM-WW70T504DTT', name: 'Samsung Mesin Cuci Front Loading 7 kg EcoBubble Inverter WW70T504DTT/SE', brand: 'Samsung', category: 'MESINCUCI', isBulky: true,
    description: 'Mesin cuci front loading 7 kg dengan teknologi busa EcoBubble yang membersihkan noda pada suhu rendah dan hemat energi.',
    specs: ['Kapasitas 7 kg', 'Teknologi EcoBubble', 'Motor inverter', 'Front loading'] },
  { sku: 'SAM-AR13TYEAEW', name: 'Samsung AC Split 1,5 PK Wind-Free Inverter AR13TYEAEW', brand: 'Samsung', category: 'AC', requiresInstallation: true,
    description: 'AC split 1,5 PK inverter dengan mode Wind-Free: ruangan sejuk tanpa hembusan angin langsung, dapat dikendalikan lewat aplikasi SmartThings.',
    specs: ['1,5 PK', 'Inverter', 'Wind-Free (tanpa hembusan langsung)', 'Kontrol aplikasi SmartThings'] },
  // ----- LG -----
  { sku: 'LG-FB1209S5M', name: 'LG Mesin Cuci Front Loading 9 kg FB1209S5M', brand: 'LG', category: 'MESINCUCI', isBulky: true,
    description: 'Mesin cuci front loading kapasitas 9 kg untuk cucian harian keluarga.', specs: ['Kapasitas 9 kg', 'Front loading'] },
  { sku: 'LG-FB1208S6W', name: 'LG Mesin Cuci Front Loading 8 kg FB1208S6W', brand: 'LG', category: 'MESINCUCI', isBulky: true,
    description: 'Mesin cuci front loading kapasitas 8 kg, salah satu lini terlaris LG.', specs: ['Kapasitas 8 kg', 'Front loading'] },
  { sku: 'LG-FB1207S6W', name: 'LG Mesin Cuci Front Loading 7 kg FB1207S6W', brand: 'LG', category: 'MESINCUCI', isBulky: true,
    description: 'Mesin cuci front loading kapasitas 7 kg, salah satu lini terlaris LG.', specs: ['Kapasitas 7 kg', 'Front loading'] },
  { sku: 'LG-32LR600BPSB', name: 'LG Smart TV HD 32 inci 32LR600BPSB', brand: 'LG', category: 'TV',
    description: 'Smart TV 32 inci resolusi HD untuk hiburan keluarga.', specs: ['32 inci', 'Resolusi HD', 'Smart TV'] },
  { sku: 'LG-MS2336GIB', name: 'LG Microwave NeoChef MS2336GIB', brand: 'LG', category: 'DAPUR',
    description: 'Microwave LG NeoChef untuk melengkapi kebutuhan dapur.', specs: ['Seri NeoChef', 'Microwave'] },
  // ----- Merek merakyat -----
  { sku: 'PLT-PWM9076G', name: 'Polytron Mesin Cuci 2 Tabung Giant Series Hijab PWM 9076G 9 kg', brand: 'Polytron', category: 'MESINCUCI', isBulky: true, marketRefIdr: 1_500_000,
    description: 'Mesin cuci 2 tabung 9 kg merek lokal dengan mode khusus hijab; jaringan servis luas dan harga ekonomis.',
    specs: ['Kapasitas 9 kg', '2 tabung (semi-otomatis: bilas & peras manual)', 'Mode khusus hijab', 'Daya cuci 250 W'] },
  { sku: 'AQU-AQRDTM268CB', name: 'AQUA Kulkas 2 Pintu Turbo Cooling AQR-DTM268CB 205 L', brand: 'AQUA', category: 'KULKAS', isBulky: true, marketRefIdr: 3_149_000,
    description: 'Kulkas 2 pintu 205 liter dengan Turbo Cooling dan konsumsi daya rendah.',
    specs: ['Kapasitas 205 liter', '2 pintu', 'Turbo Cooling', 'Daya sekitar 48 W', 'Non-inverter'] },
  { sku: 'AQU-AQW800F', name: 'AQUA Mesin Cuci 1 Tabung Otomatis AQW-800F', brand: 'AQUA', category: 'MESINCUCI', isBulky: true,
    description: 'Mesin cuci 1 tabung otomatis: cuci, bilas, dan peras dalam satu proses.', specs: ['1 tabung', 'Otomatis'] },
  { sku: 'SHP-LC40SA5100I', name: 'Sharp LED TV 40 inci AQUOS LC-40SA5100I', brand: 'Sharp', category: 'TV', isBulky: true, marketRefIdr: 4_226_334,
    description: 'TV LED 40 inci Full HD dengan penguat sinyal antena; merek Jepang yang dikenal awet.',
    specs: ['40 inci Full HD', 'TV digital (bukan Smart TV)', 'Penguat sinyal antena', 'Perlindungan 7 Shields'] },
  { sku: 'MDA-MT100W80', name: 'Midea Mesin Cuci 2 Tabung MT100W80', brand: 'Midea', category: 'MESINCUCI', isBulky: true,
    description: 'Mesin cuci 2 tabung semi-otomatis dengan harga hemat.', specs: ['2 tabung (semi-otomatis)'] },
  { sku: 'CSM-CRJ3306', name: 'Cosmos Rice Cooker Magic Com CRJ-3306 1,8 L', brand: 'Cosmos', category: 'DAPUR', marketRefIdr: 255_439,
    description: 'Rice cooker 1,8 liter 2-in-1: memasak dan menghangatkan nasi otomatis.', specs: ['Kapasitas 1,8 liter', 'Masak & menghangatkan otomatis'] },
  // ----- Fast-moving harga terjangkau (DATA UJI staging 5 Des 2026; data & foto dari toko online, toko dicatat sbg mitra) -----
  { sku: 'MYK-MCM508', name: 'Miyako Rice Cooker Magic Warmer Plus MCM-508 1,8 L', brand: 'Miyako', category: 'DAPUR',
    description: 'Rice cooker 1,8 liter 3-in-1 (memasak, menghangatkan, mengukus) — andalan dapur keluarga dengan harga terjangkau.',
    specs: ['Kapasitas 1,8 liter', 'Masak, hangatkan 24 jam & kukus', 'Daya 395 W', 'Buatan Indonesia'] },
  { sku: 'CSM-16XDC', name: 'Cosmos Kipas Angin Berdiri 16 inci 16-XDC', brand: 'Cosmos', category: 'KIPAS',
    description: 'Kipas berdiri 16 inci kaki silang, 3 kecepatan, pelindung besi yang kokoh; hemat listrik 46 W.',
    specs: ['Baling-baling 16 inci, 3 bilah', '3 kecepatan', 'Daya 46 W', 'Motor tembaga', 'Pelindung (guard) besi'] },
  { sku: 'MYK-KAW1689RC', name: 'Miyako Kipas Angin Dinding 16 inci KAW-1689 RC (Remote)', brand: 'Miyako', category: 'KIPAS',
    description: 'Kipas dinding 16 inci dengan remote control dan timer — hemat tempat untuk kamar, toko, dan musala.',
    specs: ['Baling-baling 16 inci, 3 bilah', 'Remote control & timer', 'Daya 55 W', 'Thermofuse (pengaman panas)', 'Motor tembaga'] },
  { sku: 'MYK-WD290PHC', name: 'Miyako Dispenser Hot & Cool WD-290 PHC', brand: 'Miyako', category: 'DAPUR',
    description: 'Dispenser meja 2 keran air panas & dingin, tangki anti karat — praktis untuk rumah dan kantor kecil.',
    specs: ['2 keran: panas & dingin', 'Pemanas 350 W, pendingin 85 W', 'Air panas 3,5 L/jam', 'Tangki anti karat', 'Galon di atas'] },
  { sku: 'PHL-HD1172', name: 'Philips Setrika Kering HD1172', brand: 'Philips', category: 'RUMAH',
    description: 'Setrika kering Philips 350 W yang ringan dan awet, alas anti lengket — setrika terlaris untuk rumah tangga.',
    specs: ['Daya 350 W', 'Setrika kering (tanpa uap)', 'Alas anti lengket', 'Tegangan 220–240 V'] },
  { sku: 'PHL-HR2115', name: 'Philips Blender Plastik 2 Liter HR2115/00', brand: 'Philips', category: 'DAPUR',
    description: 'Blender 2 liter 350 W dengan 5 kecepatan + pulse, kuat menghaluskan es batu dan bumbu.',
    specs: ['Gelas plastik 2 liter', 'Daya 350 W', '5 kecepatan + pulse', 'Bisa menghancurkan es batu'] },
  // ----- Furnitur terjangkau & bermutu (DATA UJI staging 5 Des 2026; dari ruparupa — Informa/Selma/Rolka, Kawan Lama Group) -----
  { sku: 'INF-NEOARYANA2S', name: 'Informa Neo Aryana Sofa Fabric 2 Dudukan - Abu-Abu', brand: 'Informa', category: 'SOFA', isBulky: true,
    description: 'Sofa 2 dudukan berlapis kain lembut yang mudah dirawat, desain modern minimalis untuk ruang tamu mungil.',
    specs: ['2 dudukan (130 × 72,5 × 81 cm)', 'Pelapis kain (fabric) abu-abu', 'Tinggi dudukan 40 cm', 'Beban maks. 100 kg'] },
  { sku: 'RLK-ESS160', name: 'Rolka Essential Kasur Bonnel Springbed In Box 160 × 200 × 20 cm', brand: 'Rolka', category: 'KASUR', isBulky: true,
    description: 'Kasur bonnel spring ukuran queen dalam kemasan vakum (mudah dibawa masuk rumah), bonus 2 bantal.',
    specs: ['Ukuran 160 × 200 × 20 cm', 'Per bonnel spring', 'Permukaan kain rajut (knitted)', 'Kemasan vakum (in box)', 'Bonus 2 bantal', 'Buatan Indonesia'] },
  { sku: 'SLM-WHITNEY160', name: 'Selma Whitney Dipan Tempat Tidur Metal 160 × 200 cm - Putih', brand: 'Selma', category: 'RANJANG', isBulky: true, requiresInstallation: true,
    description: 'Dipan rangka metal untuk kasur 160 × 200 cm — kokoh, ringkas, dan hemat tempat untuk kamar tidur.',
    specs: ['Untuk kasur 160 × 200 cm', 'Rangka & kaki metal', 'Ukuran 207 × 162 × 89 cm', 'Perlu dirakit'] },
  { sku: 'INF-WILMER2P', name: 'Informa Wilmer Lemari Pakaian 2 Pintu Metal - Putih', brand: 'Informa', category: 'LEMARI', isBulky: true, requiresInstallation: true,
    description: 'Lemari pakaian 2 pintu berbahan metal: anti rayap, tahan lembap, dilengkapi cermin.',
    specs: ['2 pintu dengan cermin', 'Material metal (anti rayap)', 'Ukuran 90 × 50 × 185 cm', 'Perlu dirakit'] },
  { sku: 'SLM-LAMIRA4', name: 'Selma Lamira Set Meja Makan 4 Kursi - Putih/Cokelat', brand: 'Selma', category: 'MEJAMAKAN', isBulky: true, requiresInstallation: true,
    description: 'Set meja makan 1 meja + 4 kursi bernuansa kayu terang, cocok untuk keluarga kecil.',
    specs: ['1 meja + 4 kursi', 'Meja 110 × 70 × 75 cm', 'Kursi 42 × 45,5 × 77 cm', 'Perlu dirakit'] },
  { sku: 'INF-SPENCER-TV', name: 'Informa Spencer Rak TV Metal - Putih', brand: 'Informa', category: 'RAKTV', isBulky: true, requiresInstallation: true,
    description: 'Rak TV metal untuk televisi hingga 65 inci, dengan kompartemen terbuka dan pintu geser untuk menyimpan perangkat.',
    specs: ['Untuk TV hingga 65 inci', 'Material metal', 'Ukuran 122 × 39 × 55 cm', 'Perlu dirakit'] },
  { sku: 'INF-TARO-BIRU', name: 'Informa Taro Meja Belajar Anak - Biru', brand: 'Informa', category: 'MEJABELAJAR', requiresInstallation: true,
    description: 'Meja belajar anak dengan kaki metal silang yang stabil dan permukaan MDF yang mudah dibersihkan.',
    specs: ['Ukuran 70 × 48 × 74 cm', 'Permukaan MDF, kaki metal', 'Untuk 1 anak', 'Perlu dirakit'] },
];

export interface ImportPartner {
  code: string; name: string; partnerType: 'principal' | 'distributor' | 'wholesaler' | 'retailer'; brands: string[];
  region: string; city: string; address?: string; phone?: string; email?: string; whatsapp?: string; website?: string;
  schemes: string[]; verified: boolean; sourceUrl: string; notes: string;
}

const POLYTRON_DEALERS = 'https://polytron.co.id/dealer-dan-distributor/';
export const IMPORT_PARTNERS: ImportPartner[] = [
  // ----- Distributor wilayah (prioritas: dekat Payakumbuh) -----
  { code: 'D-SKM-PDG', name: 'PT. Sarana Kencana Mulya (Padang)', partnerType: 'distributor', brands: ['Polytron'], region: 'Sumatera Barat', city: 'Padang',
    address: 'Jl. Bypass KM 8 Paralaweh, Komplek Pergudangan 3 in 1 Blok F No. 7, Padang', phone: '0751-767100',
    schemes: ['preorder', 'dropship', 'consignment'], verified: true, sourceUrl: POLYTRON_DEALERS,
    notes: 'Distributor resmi Polytron untuk Padang (halaman resmi Polytron). Fax 0751-767802. Ajukan: PO berbasis pesanan + konsinyasi 1–2 unit pajang.' },
  { code: 'D-SKM-PKU', name: 'PT. Sarana Kencana Mulya (Pekanbaru)', partnerType: 'distributor', brands: ['Polytron'], region: 'Riau', city: 'Pekanbaru',
    address: 'Jl. Siak II / Air Hitam, Komp. Pergudangan Platinum Blok E No. 7, Pekanbaru', phone: '0761-7875558',
    schemes: ['preorder'], verified: true, sourceUrl: POLYTRON_DEALERS, notes: 'Cadangan bila stok Padang kosong.' },
  { code: 'D-SKM-MDN', name: 'PT. Sarana Kencana Mulya (Medan)', partnerType: 'distributor', brands: ['Polytron'], region: 'Sumatera Utara', city: 'Medan',
    address: 'Jl. Gatot Subroto Km 6.2 No. 175, Medan 20122', phone: '061-8442883',
    schemes: ['preorder'], verified: true, sourceUrl: POLYTRON_DEALERS, notes: 'Cadangan regional Sumatera. Fax 061-8451722.' },
  { code: 'W-HN-PDG', name: 'HN Elektronik', partnerType: 'wholesaler', brands: ['Sharp', 'Polytron', 'Cosmos', 'Samsung', 'Daikin', 'Panasonic', 'AQUA'], region: 'Sumatera Barat', city: 'Padang',
    address: 'Jl. Bandar Purus No. 59, Padang Pasir, Padang Barat, Padang', whatsapp: '+6281363025531',
    schemes: ['dropship', 'preorder'], verified: false, sourceUrl: 'https://www.facebook.com/hnelektronikpdg/',
    notes: 'Ritel & grosir multi-merek (sumber: halaman Facebook & ulasan toko). Pastikan harga grosir, minimum order, dan garansi resmi saat dihubungi.' },
  // ----- Principal (kantor pusat merek) — minta rujukan distributor/dealer resmi Sumatera Barat -----
  { code: 'P-POLYTRON', name: 'PT Hartono Istana Teknologi (Polytron)', partnerType: 'principal', brands: ['Polytron'], region: 'Nasional', city: 'Jakarta',
    phone: '021-39516188', email: 'CS@polytron.co.id', whatsapp: '+6285321005100', website: 'https://polytron.co.id',
    schemes: ['stock'], verified: true, sourceUrl: POLYTRON_DEALERS, notes: 'Marketing office Jakarta; CS 1500833. Pabrik di Kudus.' },
  { code: 'P-SAMSUNG', name: 'PT Samsung Electronics Indonesia', partnerType: 'principal', brands: ['Samsung'], region: 'Nasional', city: 'Jakarta',
    website: 'https://www.samsung.com/id/', schemes: ['preorder'], verified: false, sourceUrl: 'https://www.samsung.com/id/',
    notes: 'Minta rujukan dealer/distributor resmi peralatan rumah tangga untuk Sumatera Barat. Kontak kemitraan belum diverifikasi.' },
  { code: 'P-LG', name: 'PT LG Electronics Indonesia', partnerType: 'principal', brands: ['LG'], region: 'Nasional', city: 'Jakarta',
    website: 'https://www.lg.com/id/', schemes: ['preorder'], verified: false, sourceUrl: 'https://www.lg.com/id/',
    notes: 'Minta rujukan dealer resmi Sumatera Barat (mesin cuci front loading, TV, microwave). Kontak kemitraan belum diverifikasi.' },
  { code: 'P-SHARP', name: 'PT Sharp Electronics Indonesia', partnerType: 'principal', brands: ['Sharp'], region: 'Nasional', city: '',
    website: 'https://id.sharp/', schemes: ['preorder'], verified: false, sourceUrl: 'https://id.sharp/', notes: 'Kontak kemitraan belum diverifikasi.' },
  { code: 'P-PANASONIC', name: 'PT Panasonic Gobel Indonesia', partnerType: 'principal', brands: ['Panasonic'], region: 'Nasional', city: '',
    website: 'https://www.panasonic.com/id/', schemes: ['preorder'], verified: false, sourceUrl: 'https://www.panasonic.com/id/', notes: 'Kontak kemitraan belum diverifikasi.' },
  { code: 'P-MIDEA', name: 'PT Midea Planet Indonesia', partnerType: 'principal', brands: ['Midea'], region: 'Nasional', city: '',
    website: 'https://www.midea.com/id', schemes: ['preorder'], verified: false, sourceUrl: 'https://www.midea.com/id', notes: 'Kontak kemitraan belum diverifikasi.' },
  { code: 'P-AQUA', name: 'PT Haier Sales Indonesia (AQUA Elektronik)', partnerType: 'principal', brands: ['AQUA'], region: 'Nasional', city: '',
    schemes: ['preorder'], verified: false, sourceUrl: 'https://sgpgrid.com/company/haier-sales-indonesia-aqua-elektronik-ID0000',
    notes: 'Pabrik AQUA Elektronik di Cikarang dioperasikan PT Haier Electrical Appliances Indonesia. Kontak kemitraan belum diverifikasi.' },
  { code: 'P-MIYAKO', name: 'PT Kencana Gemilang (Miyako)', partnerType: 'principal', brands: ['Miyako'], region: 'Nasional', city: 'Tangerang',
    website: 'https://miyako.co.id', schemes: ['preorder', 'affiliate'], verified: false, sourceUrl: 'https://www.emis.cn/php/company-profile/ID/PT_Kencana_Gemilang_en_9295142.html',
    notes: 'Produsen peralatan rumah tangga kecil (rice cooker, dispenser, blender). Kontak kemitraan belum diverifikasi.' },
  { code: 'P-COSMOS', name: 'PT Star Cosmos (Cosmos)', partnerType: 'principal', brands: ['Cosmos'], region: 'Nasional', city: 'Jakarta Barat',
    website: 'https://store.cosmos.id', schemes: ['preorder', 'affiliate'], verified: false, sourceUrl: 'https://store.cosmos.id/en/pages/history',
    notes: 'Produsen peralatan rumah tangga sejak 1976. Kontak kemitraan belum diverifikasi.' },
  // ----- Toko online sumber data uji (5 Des 2026) — prospek DROPSHIP / pre-order. Identitas sesuai etalase toko. -----
  { code: 'R-THOMAS-JBR', name: 'Thomas Electronics', partnerType: 'retailer', brands: ['Sharp'], region: 'Jawa Timur', city: 'Jember',
    address: 'Jl. Gajah Mada No. 9, Jember (cabang: Jl. Raya Sudirman No. 72, Ambulu)', whatsapp: '+6281291882747',
    website: 'https://www.tokopedia.com/thomaselektronik', schemes: ['dropship', 'preorder'], verified: false,
    sourceUrl: 'https://www.tokopedia.com/thomaselektronik/sharp-led-tv-40-inch-lc-40sa5100i-wh',
    notes: 'Sumber foto Sharp LC-40SA5100i (alamat & WA dari foto produk toko). Tanyakan harga dropship & garansi resmi 5 tahun.' },
  { code: 'R-KIM-TKP', name: 'KIM Electronics (Tokopedia)', partnerType: 'retailer', brands: ['Sharp'], region: '', city: '',
    website: 'https://www.tokopedia.com/kim-elektronik', schemes: ['dropship'], verified: false,
    sourceUrl: 'https://www.tokopedia.com/kim-elektronik/sharp-led-lc-40sa5100i-full-hd-tv-40-inch-aquas-garansi-5-thn-resmi',
    notes: 'Sumber harga Sharp LC-40SA5100I Rp5.246.985 (garansi resmi 5 tahun). Kota gudang belum tercatat.' },
  { code: 'R-AQUA-OS', name: 'AQUA Elektronik Official Store (Tokopedia)', partnerType: 'retailer', brands: ['AQUA'], region: 'Nasional', city: '',
    website: 'https://www.tokopedia.com/aquaelektronik', schemes: ['dropship', 'preorder'], verified: false,
    sourceUrl: 'https://www.tokopedia.com/aquaelektronik/aqua-elektronik-aqr-dtm268cbp-me-kulkas-2-door-205l-turbo-cooling-matcha-1735546242928641541',
    notes: 'Toko resmi merek AQUA. Sumber foto & harga kulkas AQR-DTM268CB (Rp3.610.000). Gratis ongkir ke banyak wilayah.' },
  { code: 'R-RUPARUPA', name: 'ruparupa.com (PT Omni Digitama Internusa, Kawan Lama Group)', partnerType: 'retailer', brands: ['AQUA', 'LG', 'Sharp', 'Polytron', 'Philips', 'Informa', 'Selma', 'Rolka'], region: 'Nasional', city: 'Jakarta Barat',
    website: 'https://www.ruparupa.com', schemes: ['dropship', 'preorder'], verified: false,
    sourceUrl: 'https://www.ruparupa.com/p/aqua-8-kg-mesin-cuci-top-loading-aqw-800f.html',
    notes: 'Sumber foto & harga AQUA AQW-800F (Rp3.159.000), Philips setrika HD1172 (Rp389.000) & blender HR2115/00 (Rp779.000). Jaringan toko fisik Informa/ACE; tanyakan program B2B/korporat.' },
  { code: 'R-MIDEA-OS', name: 'Midea Official Store (Tokopedia)', partnerType: 'retailer', brands: ['Midea'], region: 'Nasional', city: '',
    website: 'https://www.tokopedia.com/mideaofficial', schemes: ['dropship'], verified: false,
    sourceUrl: 'https://www.tokopedia.com/mideaofficial/midea-mesin-cuci-2-tabung-twin-tub-kapasitas-8-kg-model-mt100w80',
    notes: 'Toko resmi Midea. Sumber harga MT100W80 Rp1.449.000 (harga coret Rp3.499.000). Berat 20 kg dari spesifikasi Midea regional.' },
  { code: 'R-MODERN-SMG', name: 'Modern Elektronik Semarang', partnerType: 'retailer', brands: ['Samsung'], region: 'Jawa Tengah', city: 'Semarang',
    website: 'https://www.tokopedia.com/modernelektroniksemarang', schemes: ['dropship'], verified: false,
    sourceUrl: 'https://www.tokopedia.com/modernelektroniksemarang/ww70t504dtt-se-mesin-cuci-front-loading-7kg-ecobubble-ai-steam-1729723041375620049',
    notes: 'Sumber harga Samsung WW70T504DTT/SE Rp6.499.999. Pembanding: Dinomarket Rp5.839.000.' },
  { code: 'R-LGAD-TKP', name: 'LG Authorized Dealer (Tokopedia)', partnerType: 'retailer', brands: ['LG'], region: 'Nasional', city: '',
    website: 'https://www.tokopedia.com/lgauthorizeddealer', schemes: ['dropship', 'preorder'], verified: false,
    sourceUrl: 'https://www.tokopedia.com/lgauthorizeddealer/mesin-cuci-lg-fb1209s5m-front-loading-9kg-6-motion-ai-dd-inverter-steam-nfc-middle-black-stainless-listrik-1731072525699679485',
    notes: 'Dealer resmi LG. Sumber berat bersih & dimensi FB1209S5M (66 kg; 600×485×850 mm).' },
  { code: 'R-ATLANTA-SMG', name: 'Atlanta Electronics', partnerType: 'retailer', brands: ['LG', 'Samsung', 'Sharp'], region: 'Jawa Tengah', city: 'Semarang',
    website: 'https://atlantaelectronics.co.id', schemes: ['dropship'], verified: false,
    sourceUrl: 'https://atlantaelectronics.co.id/detail-produk/detail_flashsale/tv-led-lg-32-inch-32lr600',
    notes: 'Sumber berat & dimensi LG 32LR600BPSB (4,54 kg tanpa stand; 728×431×60 mm).' },
  { code: 'R-ERABLUE', name: 'Erablue Indonesia', partnerType: 'retailer', brands: ['Cosmos', 'Midea', 'Sharp', 'Miyako'], region: 'Nasional', city: 'Jakarta',
    phone: '021-30200946', website: 'https://www.erablue.id', schemes: ['dropship'], verified: false,
    sourceUrl: 'https://www.erablue.id/rice-cooker/rice-cooker-cosmos-crj-3306-18l',
    notes: 'Sumber garansi Cosmos CRJ-3306 (12 bulan; harga Rp339.000) dan produk fast-moving: Miyako MCM-508, KAW-1689 RC, WD-290 PHC, Cosmos 16-XDC. Call center 09:00–21:00.' },
  // ----- Furnitur: jaringan Kawan Lama (Informa, Selma, Rolka, ruparupa) — toko terdekat Payakumbuh -----
  { code: 'R-INFSEL-BKT', name: 'INFORMA Electronics & SELMA Bukittinggi (Hoki Store)', partnerType: 'retailer', brands: ['Informa', 'Selma', 'Rolka'],
    region: 'Sumatera Barat', city: 'Bukittinggi', address: 'Hoki Store, Jl. Soekarno Hatta, Manggis Ganting, Kota Bukittinggi', whatsapp: '+6281511002000',
    website: 'https://www.informa.co.id', schemes: ['preorder', 'dropship'], verified: true,
    sourceUrl: 'https://www.kawanlamagroup.com/storage/1599/Perluas-Jangkauan-di-Sumatera-Barat%2C-INFORMA-Electronics-dan-SELMA-Buka-Toko-di-Kota-Bukittinggi.pdf',
    notes: 'Toko TERDEKAT dari Payakumbuh (±1 jam). Dibuka 8 Jan 2026 (siaran pers Kawan Lama). WA = asisten virtual INFORMA, bukan nomor toko langsung. Tanyakan harga korporat/B2B, pengiriman & perakitan ke Payakumbuh.' },
  { code: 'R-INFSEL-PDG', name: 'INFORMA Electronics & SELMA Basko City Mall Padang', partnerType: 'retailer', brands: ['Informa', 'Selma', 'Rolka'],
    region: 'Sumatera Barat', city: 'Padang', address: 'Basko City Mall Lt. 1, Jl. By Pass KM 9,5, Kuranji, Padang', whatsapp: '+6281511002000',
    website: 'https://www.informa.co.id', schemes: ['preorder', 'dropship'], verified: true,
    sourceUrl: 'https://www.kawanlamagroup.com/storage/1483/Siaran-Pers---Hadir-di-Basko-City-Mall%2C-SELMA-dan-INFORMA-Electronics-Hadirkan-Solusi-Hemat-Isi-Rumah-dan-Elektronik-untuk-Masyarakat-Padang.pdf',
    notes: 'Cadangan bila stok Bukittinggi kosong. Alamat dari siaran pers Kawan Lama Group.' },
  { code: 'P-KAWANLAMA', name: 'PT Home Center Indonesia (INFORMA, Kawan Lama Group)', partnerType: 'principal', brands: ['Informa', 'Selma', 'Rolka'], region: 'Nasional', city: 'Jakarta Barat',
    website: 'https://www.kawanlamagroup.com', schemes: ['preorder'], verified: false,
    sourceUrl: 'https://www.kawanlamagroup.com/en/brand/consumer-retail/informa',
    notes: 'Pengelola INFORMA; Selma, Rolka & ruparupa satu grup (Kawan Lama). Jalur kerja sama korporat/B2B. Kontak kemitraan belum diverifikasi.' },
  { code: 'P-OLYMPIC', name: 'Olympic Group (PT Cahaya Sakti Furintraco / PT Cahaya Sakti Multi Intraco)', partnerType: 'principal', brands: ['Olympic'], region: 'Nasional', city: 'Bogor',
    address: 'Jl. Kaum Sari, Kedung Halang, Bogor 16710', schemes: ['preorder'], verified: false,
    sourceUrl: 'https://indonesia-product.com/news/?p=1579',
    notes: 'Produsen furnitur panel/knockdown terjangkau sejak 1983; distribusi lewat PT Cahaya Sakti Multi Intraco. Alamat dari direktori pihak ketiga (bisa usang). Calon pemasok lini furnitur murah berikutnya.' },
  { code: 'R-COSMOS-OS', name: 'Cosmos Official Store (store.cosmos.id)', partnerType: 'retailer', brands: ['Cosmos'], region: 'Nasional', city: 'Jakarta Barat',
    website: 'https://store.cosmos.id', schemes: ['dropship', 'preorder'], verified: false,
    sourceUrl: 'https://store.cosmos.id/products/cosmos-kipas-angin-stand-fan-16-xdc-1',
    notes: 'Toko resmi PT Star Cosmos. Sumber foto & berat kirim 10 kg kipas 16-XDC (harga toko resmi Rp266.900).' },
  { code: 'R-LANGITMAS', name: 'Langitmas Gemilang', partnerType: 'retailer', brands: ['Samsung'], region: '', city: '',
    website: 'https://langitmas.com', schemes: ['dropship'], verified: false,
    sourceUrl: 'https://langitmas.com/product/samsung-ac-inverter-wind-free-1%c2%bd-pk-ar13tyeaewknse/',
    notes: 'Sumber garansi & berat Samsung AR13TYEAEWKNSE (suku cadang 1 th, kompresor 3 th). Harga jual memakai harga promo samsung.com Rp6.979.000.' },
];

/**
 * Foto produk, diunduh lalu disimpan di CDN Masri-M. Utamakan situs resmi merek; untuk staging (keputusan pemilik
 * 5 Des 2026) model yang tidak ada di situs resmi memakai foto toko online — WAJIB dicek cocok dengan nomor model,
 * dan toko sumbernya dicatat di IMPORT_PARTNERS. Sebelum rilis resmi: konfirmasi izin foto ke principal/toko.
 */
export const IMPORT_PRODUCT_IMAGES: { sku: string; image: string; source: string }[] = [
  { sku: 'SAM-WW70T504DTT', image: 'https://images.samsung.com/is/image/samsung/p6pim/id/ww70t504dtt-se/gallery/id-front-loading-washer-ww10t534daws1-ww70t504dtt-se-395229452', source: 'https://www.samsung.com/id/washers-and-dryers/washing-machines/ww5300t-front-loading-eco-bubble-ai-control-auto-dispense-7kg-white-ww70t504dtt-se/' },
  { sku: 'SAM-AR13TYEAEW', image: 'https://images.samsung.com/is/image/samsung/id-wind-free-ar9500t-ar13tyeaewknse-frontwhite-207369328?$624_624_PNG$', source: 'https://www.samsung.com/id/support/model/AR13TYEAEWKNSE/' },
  { sku: 'LG-FB1209S5M', image: 'https://www.lg.com/content/dam/channel/wcms/id/images/top-brand/hs/wm/450x450/Front_load__FB1209S5M_450x450.jpg', source: 'https://www.lg.com/id/laundry/mesin-cuci-front-loading/fb1209s5m/' },
  { sku: 'LG-FB1208S6W', image: 'https://www.lg.com/content/dam/channel/wcms/id/images/top-brand/hs/wm/450x450/Front_load__FB1208S6W_450x450.jpg', source: 'https://www.lg.com/id/laundry/mesin-cuci-front-loading/fb1208s6w/' },
  { sku: 'LG-FB1207S6W', image: 'https://www.lg.com/content/dam/channel/wcms/id/images/top-brand/hs/wm/450x450/Front_load__FB1207S6W_450x450.jpg', source: 'https://www.lg.com/id/laundry/mesin-cuci-front-loading/fb1207s6w/' },
  { sku: 'LG-32LR600BPSB', image: 'https://www.lg.com/content/dam/channel/wcms/id/32lr600/hd-lr60-32-a-basic.jpg', source: 'https://www.lg.com/id/tv-soundbars/fhd-hd-tvs/32lr600bpsb/' },
  { sku: 'LG-MS2336GIB', image: 'https://www.lg.com/content/dam/channel/wcms/id/images/microwave/ms2336gib_bbkplgn_eain_id_c/TH-450.jpg', source: 'https://www.lg.com/id/peralatan-memasak/ms2336gib/' },
  { sku: 'PLT-PWM9076G', image: 'https://cdn.polytron.co.id/public-assets/polytroncoid/2026/07/PWM-9076G_result.webp', source: 'https://polytron.co.id/produk/polytron-mesin-cuci-2-tabung-giant-series-hijab-9-kg-pwm-9076g/' },
  { sku: 'MDA-MT100W80', image: 'https://www.midea.com/content/dam/midea-aem/id/MT100-05-NEW.png', source: 'https://www.midea.com/id/Laundry/washer/twin-tub/midea-8-kg-air-fresh-twin-tub-washer-mt100w80.mt100w80' },
  { sku: 'CSM-CRJ3306', image: 'https://store.cosmos.id/cdn/shop/files/CRJ_3306_-_a_new.jpg?v=1756733569', source: 'https://store.cosmos.id/en/products/cosmos-rice-cooker-non-stick-crj-3306-1-8l-1' },
  // ----- DATA UJI (staging): foto dari toko online, dicek manual cocok dengan nomor model (5 Des 2026) -----
  { sku: 'SHP-LC40SA5100I', image: 'https://images.tokopedia.net/img/cache/700/product-1/2020/3/1/21329495/21329495_4e056149-2691-413f-a455-9d350a918bda_2048_2048',
    source: 'https://www.tokopedia.com/thomaselektronik/sharp-led-tv-40-inch-lc-40sa5100i-wh' },
  // Tautan bertanda tangan Tokopedia (kedaluwarsa ±6 Des 2026); setelah diimpor foto tersimpan permanen di CDN Masri-M.
  { sku: 'AQU-AQRDTM268CB', image: 'https://p16-images-sign-sg.tokopedia-static.net/tos-alisg-i-aphluv4xwc-sg/16e035cca3d54f25abf6eb6e6b2e539e~tplv-aphluv4xwc-resize-jpeg:700:0.jpeg?lk3s=0ccea506&x-expires=1796492924&x-signature=vBvlkX0FwW3%2FAS6KwRYa5tiO1M4%3D&x-signature-webp=UptGVexN3BoHd0ZLir2kF2sow84%3D',
    source: 'https://www.tokopedia.com/aquaelektronik/aqua-elektronik-aqr-dtm268cbp-me-kulkas-2-door-205l-turbo-cooling-matcha-1735546242928641541' },
  { sku: 'AQU-AQW800F', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10571684_1.jpg', source: 'https://www.ruparupa.com/p/aqua-8-kg-mesin-cuci-top-loading-aqw-800f.html' },
  { sku: 'MYK-MCM508', image: 'https://static.retailworldvn.com/Products/Images/12205/296631/rice-cooker-miyako-mcm-508-18l-600x600.jpg', source: 'https://www.erablue.id/rice-cooker/rice-cooker-miyako-mcm-508-18l' },
  { sku: 'CSM-16XDC', image: 'https://cdn.shopify.com/s/files/1/0586/0838/6151/files/16XDC-a_29e3b52e-b60b-479d-9cb7-2a48c98ec3bd.jpg?v=1776244199', source: 'https://store.cosmos.id/products/cosmos-kipas-angin-stand-fan-16-xdc-1' },
  { sku: 'MYK-KAW1689RC', image: 'https://static.retailworldvn.com/Products/Images/12203/321958/kipas-angin-dinding-miyako-kaw-1689-rc-thumb-600x600.jpg', source: 'https://www.erablue.id/kipas-angin/kipas-angin-dinding-miyako-kaw-1689-rc' },
  { sku: 'MYK-WD290PHC', image: 'https://static.retailworldvn.com/Products/Images/12212/296619/portable-water-dispenser-miyako-wd-290-phc-600x600.jpg', source: 'https://www.erablue.id/water-dispenser/portable-water-dispenser-miyako-wd-290-phc' },
  { sku: 'PHL-HD1172', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10074585_1.jpg', source: 'https://www.ruparupa.com/p/philips-setrika-hd1172-silver-hitam.html' },
  { sku: 'INF-NEOARYANA2S', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10677099_1.jpg', source: 'https://www.ruparupa.com/informastore/informa-neo-aryana-sofa-fabric-2-seater-abu-abu.html' },
  { sku: 'RLK-ESS160', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10518620_1.jpg', source: 'https://www.ruparupa.com/p/rolka-essential-160x200-cm-kasur-bonnel-springbed-in-box.html' },
  { sku: 'SLM-WHITNEY160', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10563571_1.jpg', source: 'https://www.ruparupa.com/p/selma-160x200-cm-whitney-tempat-tidur-metal-putih.html' },
  { sku: 'INF-WILMER2P', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10605207_1.jpg', source: 'https://www.ruparupa.com/p/informa-wilmer-lemari-pakaian-2-pintu-putih.html' },
  { sku: 'SLM-LAMIRA4', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10562364_1.jpg', source: 'https://www.ruparupa.com/p/selma-lamira-set-meja-makan-4-kursi-putih-cokelat.html' },
  { sku: 'INF-SPENCER-TV', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10606554_1.jpg', source: 'https://www.ruparupa.com/p/informa-spencer-rak-tv-putih.html' },
  { sku: 'INF-TARO-BIRU', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10594893_1.jpg', source: 'https://www.ruparupa.com/p/informa-taro-meja-belajar-anak-biru-solid.html' },
  { sku: 'PHL-HR2115', image: 'https://cdn.ruparupa.io/ruparupa-com/image/upload/Products/10658643_1.jpg', source: 'https://www.ruparupa.com/p/philips-2-ltr-blender-san-hr2115-00-putih-ungu.html' },
];

/**
 * Harga, berat, dimensi & garansi dari situs resmi merek (dicek 5 Des 2026). Hanya yang TERTULIS di sumber resmi;
 * yang tidak tertulis dibiarkan kosong (dilengkapi dari leaflet / kartu garansi distributor). Harga = harga jual
 * yang tercantum di situs resmi saat dicek (boleh diubah System Admin). Dimensi dalam cm (P x L x T untuk ongkir).
 */
export interface ImportDetail {
  sku: string; source: string; priceIdr?: number; weightKg?: number; lengthCm?: number; widthCm?: number; heightCm?: number;
  warrantyMonths?: number; warrantyText?: string;
}
export const IMPORT_PRODUCT_DETAILS: ImportDetail[] = [
  { sku: 'LG-FB1208S6W', source: 'https://www.lg.com/id/laundry/mesin-cuci-front-loading/fb1208s6w/', priceIdr: 4_528_800, weightKg: 60, lengthCm: 60, widthCm: 57, heightCm: 85,
    warrantyText: 'Garansi motor Inverter Direct Drive 10 tahun' },
  { sku: 'LG-FB1207S6W', source: 'https://www.lg.com/id/laundry/mesin-cuci-front-loading/fb1207s6w/', priceIdr: 3_940_500, weightKg: 56, lengthCm: 60, widthCm: 44, heightCm: 85,
    warrantyText: 'Garansi motor Inverter Direct Drive 10 tahun' },
  { sku: 'LG-FB1209S5M', source: 'https://www.lg.com/id/support/dukungan-produk/cs-FB1209S5M.AMBPEIN/', priceIdr: 6_216_000, warrantyMonths: 12,
    warrantyText: 'Garansi perbaikan & suku cadang 1 tahun; motor Direct Drive 10 tahun' },
  { sku: 'LG-MS2336GIB', source: 'https://www.lg.com/id/peralatan-memasak/ms2336gib/', priceIdr: 1_332_000, weightKg: 8.5, lengthCm: 48, widthCm: 37, heightCm: 28 },
  { sku: 'LG-32LR600BPSB', source: 'https://www.lg.com/id/tv-soundbars/fhd-hd-tvs/32lr600bpsb/', priceIdr: 2_952_600 },
  { sku: 'SAM-WW70T504DTT', source: 'https://www.samsung.com/id/washers-and-dryers/washing-machines/ww5300t-front-loading-eco-bubble-ai-control-auto-dispense-7kg-white-ww70t504dtt-se/',
    weightKg: 65, lengthCm: 60, widthCm: 55, heightCm: 85, warrantyText: 'Garansi motor Digital Inverter 10 tahun' },
  { sku: 'PLT-PWM9076G', source: 'https://polytron.co.id/produk/polytron-mesin-cuci-2-tabung-giant-series-hijab-9-kg-pwm-9076g/', priceIdr: 1_799_000, weightKg: 22, lengthCm: 86, widthCm: 55, heightCm: 95,
    warrantyMonths: 36, warrantyText: 'Garansi resmi Polytron 3 tahun' },
  { sku: 'MDA-MT100W80', source: 'https://www.midea.com/id/Laundry/washer/twin-tub/midea-8-kg-air-fresh-twin-tub-washer-mt100w80.mt100w80', lengthCm: 76, widthCm: 45, heightCm: 91,
    warrantyMonths: 24, warrantyText: 'Garansi servis & suku cadang 2 tahun; motor 5 tahun' },
  { sku: 'CSM-CRJ3306', source: 'https://store.cosmos.id/en/products/cosmos-rice-cooker-non-stick-crj-3306-1-8l-1', priceIdr: 320_400 },
  // ----- DATA UJI (staging, keputusan pemilik 5 Des 2026): dilengkapi dari toko online. Toko sumber tercatat di
  //       IMPORT_PARTNERS (tipe retailer, prospek dropship). Wajib dicek ulang dengan kartu garansi sebelum rilis. -----
  { sku: 'LG-FB1209S5M', source: 'https://www.tokopedia.com/lgauthorizeddealer/mesin-cuci-lg-fb1209s5m-front-loading-9kg-6-motion-ai-dd-inverter-steam-nfc-middle-black-stainless-listrik-1731072525699679485',
    weightKg: 66, lengthCm: 60, widthCm: 49, heightCm: 85 },
  { sku: 'LG-32LR600BPSB', source: 'https://atlantaelectronics.co.id/detail-produk/detail_flashsale/tv-led-lg-32-inch-32lr600',
    weightKg: 4.54, lengthCm: 73, widthCm: 6, heightCm: 44 },
  { sku: 'CSM-CRJ3306', source: 'https://www.erablue.id/rice-cooker/rice-cooker-cosmos-crj-3306-18l',
    weightKg: 3.5, lengthCm: 29, widthCm: 29, heightCm: 30, warrantyMonths: 12, warrantyText: 'Garansi resmi service center Cosmos 1 tahun' },
  { sku: 'MDA-MT100W80', source: 'https://www.tokopedia.com/mideaofficial/midea-mesin-cuci-2-tabung-twin-tub-kapasitas-8-kg-model-mt100w80',
    priceIdr: 1_449_000, weightKg: 20 },
  { sku: 'SAM-WW70T504DTT', source: 'https://www.tokopedia.com/modernelektroniksemarang/ww70t504dtt-se-mesin-cuci-front-loading-7kg-ecobubble-ai-steam-1729723041375620049',
    priceIdr: 6_499_999 },
  { sku: 'SAM-AR13TYEAEW', source: 'https://langitmas.com/product/samsung-ac-inverter-wind-free-1%c2%bd-pk-ar13tyeaewknse/',
    priceIdr: 6_979_000, weightKg: 19.1, lengthCm: 82, widthCm: 30, heightCm: 22, warrantyMonths: 12,
    warrantyText: 'Garansi resmi Samsung: suku cadang 1 tahun, kompresor 3 tahun (unit indoor 8,9 kg + outdoor 10,2 kg)' },
  { sku: 'SHP-LC40SA5100I', source: 'https://www.tokopedia.com/kim-elektronik/sharp-led-lc-40sa5100i-full-hd-tv-40-inch-aquas-garansi-5-thn-resmi',
    priceIdr: 5_246_985, weightKg: 7.4, lengthCm: 92, widthCm: 8, heightCm: 57,
    warrantyText: 'Garansi panel 5 tahun (klaim penjual; cek kartu garansi Sharp)' },
  { sku: 'AQU-AQRDTM268CB', source: 'https://www.tokopedia.com/aquaelektronik/aqua-elektronik-aqr-dtm268cbp-me-kulkas-2-door-205l-turbo-cooling-matcha-1735546242928641541',
    priceIdr: 3_610_000, weightKg: 37.5, lengthCm: 55, widthCm: 58, heightCm: 143, warrantyMonths: 12,
    warrantyText: 'Garansi kompresor 7 tahun, suku cadang 1 tahun' },
  { sku: 'AQU-AQW800F', source: 'https://www.ruparupa.com/p/aqua-8-kg-mesin-cuci-top-loading-aqw-800f.html',
    priceIdr: 3_159_000, weightKg: 37, lengthCm: 52, widthCm: 54, heightCm: 92, warrantyMonths: 12,
    warrantyText: 'Garansi motor 7 tahun, suku cadang 1 tahun' },
  // ----- Fast-moving (DATA UJI) -----
  // Berat MCM-508: 2,95 kg dari ulasan productnation.co (varian BTK WYG); CSM-16XDC: berat KIRIM 10 kg dari store.cosmos.id.
  { sku: 'MYK-MCM508', source: 'https://www.erablue.id/rice-cooker/rice-cooker-miyako-mcm-508-18l', priceIdr: 249_000, weightKg: 2.95,
    warrantyMonths: 12, warrantyText: 'Garansi resmi Miyako 12 bulan' },
  { sku: 'CSM-16XDC', source: 'https://www.erablue.id/kipas-angin/kipas-berdiri-cosmos-16-xdc', priceIdr: 229_000, weightKg: 10, lengthCm: 55, widthCm: 21, heightCm: 45,
    warrantyMonths: 12, warrantyText: 'Garansi resmi Cosmos 12 bulan' },
  { sku: 'MYK-KAW1689RC', source: 'https://www.erablue.id/kipas-angin/kipas-angin-dinding-miyako-kaw-1689-rc', priceIdr: 419_000, weightKg: 3.5, lengthCm: 33, widthCm: 45, heightCm: 60,
    warrantyMonths: 12, warrantyText: 'Garansi resmi Miyako 12 bulan' },
  { sku: 'MYK-WD290PHC', source: 'https://www.erablue.id/water-dispenser/portable-water-dispenser-miyako-wd-290-phc', priceIdr: 469_000, weightKg: 1.6, lengthCm: 30, widthCm: 30, heightCm: 36,
    warrantyMonths: 12, warrantyText: 'Garansi resmi Miyako 12 bulan' },
  { sku: 'PHL-HD1172', source: 'https://www.ruparupa.com/p/philips-setrika-hd1172-silver-hitam.html', priceIdr: 389_000, weightKg: 1.09,
    warrantyMonths: 24, warrantyText: 'Garansi servis Philips 24 bulan' },
  { sku: 'PHL-HR2115', source: 'https://www.ruparupa.com/p/philips-2-ltr-blender-san-hr2115-00-putih-ungu.html', priceIdr: 779_000, weightKg: 3, lengthCm: 66, widthCm: 23, heightCm: 38,
    warrantyMonths: 12, warrantyText: 'Garansi servis 12 bulan' },
  // ----- Furnitur (DATA UJI): harga = harga promo ruparupa 5 Des 2026; berat & dimensi produk dari halaman yang sama. -----
  { sku: 'INF-NEOARYANA2S', source: 'https://www.ruparupa.com/informastore/informa-neo-aryana-sofa-fabric-2-seater-abu-abu.html', priceIdr: 1_999_000, weightKg: 22.3, lengthCm: 130, widthCm: 73, heightCm: 81 },
  { sku: 'RLK-ESS160', source: 'https://www.ruparupa.com/p/rolka-essential-160x200-cm-kasur-bonnel-springbed-in-box.html', priceIdr: 1_499_000, weightKg: 30.1, lengthCm: 200, widthCm: 160, heightCm: 20, warrantyMonths: 120, warrantyText: 'Garansi unit 10 tahun' },
  { sku: 'SLM-WHITNEY160', source: 'https://www.ruparupa.com/p/selma-160x200-cm-whitney-tempat-tidur-metal-putih.html', priceIdr: 1_099_000, weightKg: 23.5, lengthCm: 207, widthCm: 162, heightCm: 89 },
  { sku: 'INF-WILMER2P', source: 'https://www.ruparupa.com/p/informa-wilmer-lemari-pakaian-2-pintu-putih.html', priceIdr: 1_699_000, weightKg: 40, lengthCm: 90, widthCm: 50, heightCm: 185 },
  { sku: 'SLM-LAMIRA4', source: 'https://www.ruparupa.com/p/selma-lamira-set-meja-makan-4-kursi-putih-cokelat.html', priceIdr: 1_499_000, weightKg: 27.6, lengthCm: 110, widthCm: 70, heightCm: 75 },
  { sku: 'INF-SPENCER-TV', source: 'https://www.ruparupa.com/p/informa-spencer-rak-tv-putih.html', priceIdr: 999_000, weightKg: 17.3, lengthCm: 122, widthCm: 39, heightCm: 55 },
  { sku: 'INF-TARO-BIRU', source: 'https://www.ruparupa.com/p/informa-taro-meja-belajar-anak-biru-solid.html', priceIdr: 299_000, weightKg: 7.3, lengthCm: 70, widthCm: 48, heightCm: 74 },
];
