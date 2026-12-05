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
];

/**
 * Foto resmi dari situs merek (halaman produk / dukungan resmi), diunduh lalu disimpan di CDN Masri-M.
 * Belum ada: Sharp LC-40SA5100I (tidak ada di situs Sharp Indonesia) dan AQUA AQR-DTM268CB / AQW-800F
 * (AQUA tidak punya situs produk resmi) — jangan ambil foto toko lain (hak cipta penjual); minta dari distributor.
 * Pemakaian foto merek: konfirmasi izin ke principal/distributor saat menjalin kerja sama.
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
];
