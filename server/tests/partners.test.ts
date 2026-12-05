import { afterAll, beforeAll, expect, test } from 'vitest';
import { importCatalog } from '../src/db/import-catalog.js';
import { api, call, login, pool, q1, startApp } from './helpers.js';

/** Strategi pengadaan: impor produk fokus (draft) & mitra B2B, direktori mitra, ekspor tabel distributor. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
let B = '';

beforeAll(async () => { app = await startApp(); B = api(); });
afterAll(async () => { app.server.close(); });

test('Impor katalog & mitra: produk DRAFT tanpa harga, aman diulang, perubahan admin tidak ditimpa', async () => {
  const r1 = await importCatalog();
  check(r1.newProducts === r1.totalProducts && r1.newPartners === r1.totalPartners, `impor pertama: ${JSON.stringify(r1)}`);
  const p = await q1(`select status, (select count(*)::int from product_prices pp where pp.product_id=p.id) prices from products p where sku='PLT-PWM9076G'`);
  check(p.status === 'draft' && p.prices === 0, 'produk masuk sebagai draft tanpa harga jual');
  const dapur = await q1(`select c.code from products p join product_categories c on c.id=p.category_id where p.sku='CSM-CRJ3306'`);
  check(dapur.code === 'DAPUR', 'kategori Peralatan Dapur dibuat');
  await pool.query(`update products set name='Diubah admin' where sku='LG-FB1209S5M'`);
  const r2 = await importCatalog();
  check(r2.newProducts === 0 && r2.newPartners === 0, 'impor ulang tidak menggandakan data');
  check((await q1(`select name from products where sku='LG-FB1209S5M'`)).name === 'Diubah admin', 'perubahan admin tetap utuh');
  const skm = await q1(`select partner_type, verified, is_active, brands from suppliers where code='D-SKM-PDG'`);
  check(skm.partner_type === 'distributor' && skm.verified && !skm.is_active && skm.brands.includes('Polytron'), 'distributor Padang terverifikasi, belum aktif sebagai pemasok');
});

test('Direktori mitra B2B: hak akses, status kerja sama, file tabel CSV', async () => {
  const bm = await login('bm@masri-m.local');
  let r = await bm.get('/partners?region=Sumatera');
  check(r.s === 200 && r.partners.some((x: any) => x.code === 'D-SKM-PDG') && r.partners[0].partnerType !== 'principal', 'BM melihat mitra Sumatera Barat (distributor di atas)');
  const ao = await login('ao.jkt@masri-m.local');
  check((await ao.get('/partners')).s === 403, 'AO tidak bisa melihat direktori mitra');
  const adm = await login('sysadmin@masri-m.local');
  check((await adm.get('/partners')).s === 200, 'System Admin melihat direktori mitra');
  const skm = r.partners.find((x: any) => x.code === 'D-SKM-PDG');
  r = await call('PATCH', `${B}/partners/${skm.id}`, { partnerStatus: 'negotiating', nextFollowUp: '2026-12-10', contactName: 'Bagian penjualan' }, { cookie: bm.cookie });
  check(r.s === 200 && r.partner.partnerStatus === 'negotiating' && !r.partner.isActive, 'status negosiasi, belum pemasok aktif');
  r = await call('PATCH', `${B}/partners/${skm.id}`, { partnerStatus: 'active' }, { cookie: bm.cookie });
  check(r.partner.isActive, 'kerja sama disepakati -> pemasok aktif untuk penerimaan barang & faktur');
  r = await call('PATCH', `${B}/partners/${skm.id}`, { website: 'bukan-url' }, { cookie: bm.cookie });
  check(r.s === 400, 'validasi website');
  r = await call('POST', `${B}/partners`, { name: 'Grosir Uji Bukittinggi', partnerType: 'wholesaler', brands: ['Miyako'], region: 'Sumatera Barat', city: 'Bukittinggi', schemes: ['dropship'] }, { cookie: bm.cookie });
  check(r.s === 201 && r.partner.code.startsWith('M-'), 'mitra baru ditambahkan');
  const csv = await fetch(`${B}/partners/export.csv`, { headers: { cookie: bm.cookie } });
  const bytes = Buffer.from(await csv.arrayBuffer());
  const text = bytes.toString('utf8');
  check(csv.status === 200 && /text\/csv/.test(csv.headers.get('content-type') ?? '') && bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) && text.includes('Kode,Nama,Jenis') && text.includes('Sarana Kencana Mulya'), 'file tabel distributor (CSV, UTF-8 dengan BOM untuk Excel)');
  const audit = await q1(`select count(*)::int n from audit_logs where action like 'partner.%'`);
  check(audit.n >= 3, 'perubahan mitra tercatat di audit log');
});
