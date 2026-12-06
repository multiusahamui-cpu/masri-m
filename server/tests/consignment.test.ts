import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { db } from '../src/db/client.js';
import { adjustStock, commitReservedOut, reserveStock } from '../src/lib/stock.js';
import { syncJournals } from '../src/lib/accounting.js';
import { activeCredit, api, call, login, q1, startApp, user } from './helpers.js';

/** Konsinyasi: titipan tidak dijurnal, stok sendiri terjual dulu, titipan dibeli saat terpakai, retur, akad, hilang, tagihan. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
let r: any;
const ctx: Record<string, any> = {};
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const bought = () => q1(`select coalesce(sum(qty),0)::int units, coalesce(sum(amount),0)::float amount from consignment_sales where product_id=$1`, [ctx.pid]);
const lot = () => q1(`select qty_in, qty_sold, qty_returned from consignment_lots where id=$1`, [ctx.lotId]);
/** Simulasi barang keluar terjual (order tunai) dari Gudang Pusat. */
const sell = (qty: number) => db.transaction(async (tx) => {
  const ref = { refType: 'order', refId: randomUUID(), refNo: 'ORD-KSG-UJI' };
  await reserveStock(tx, ctx.pid, ctx.ho, qty, ref);
  await commitReservedOut(tx, ctx.pid, ctx.ho, qty, ref);
});

beforeAll(async () => { app = await startApp(); });
afterAll(async () => { app.server.close(); });

test('Terima titipan: stok bertambah, tidak menjadi persediaan Masri-M', async () => {
  const adm = await login('sysadmin@masri-m.local');
  const cat = await q1(`select id from product_categories where is_active order by sort_order limit 1`);
  r = await adm.post('/products', { sku: 'KSG-UJI-01', name: 'Kompor Titipan Uji', brand: 'Uji', categoryId: cat.id, cashPriceID: 1_500_000, status: 'active' });
  check(r.s === 201, `produk ${r.error ?? ''}`);
  ctx.pid = r.product.id;
  ctx.ho = (await q1(`select id from branches where type='head_office' and country_code='ID'`)).id;
  ctx.sup = (await q1(`select id from suppliers where code='SUP-ELN'`)).id;
  const wh = await login('wh@masri-m.local');
  r = await wh.post('/purchase-orders', { supplierId: ctx.sup, items: [{ productId: ctx.pid, qty: 2, unitCost: 900_000 }] });
  check(r.s === 201 && r.purchaseOrder.status === 'approved', `PO 1,8 jt disetujui otomatis (≤ batas) ${r.error ?? ''}`);
  r = await wh.post('/inventory/receipts', { purchaseOrderId: r.purchaseOrder.id, items: [{ productId: ctx.pid, qty: 2 }] });
  check(r.s === 201, `stok milik sendiri 2 unit ${r.error ?? ''}`);
  const ao = await login('ao.pyk@masri-m.local');
  check((await ao.get('/consignment/lots')).s === 403, 'AO tidak melihat konsinyasi');
  r = await wh.post('/consignment/receipts', { supplierId: ctx.sup, supplierRef: 'SJ-TITIP-01', returnBy: plus(60), items: [{ productId: ctx.pid, qty: 5, unitCost: 1_000_000 }] });
  check(r.s === 201 && r.lots[0].lotNo.startsWith('KSG-'), `titipan 5 unit ${r.error ?? ''}`);
  ctx.lotId = r.lots[0].id;
  const lvl = await q1(`select on_hand from stock_levels where product_id=$1 and branch_id=$2`, [ctx.pid, ctx.ho]);
  check(lvl.on_hand === 7, 'stok fisik Pusat 7 (2 milik + 5 titipan)');
  await syncJournals();
  const j = await q1(`select count(*) filter (where l.id is not null)::int lines from journal_entries e left join journal_lines l on l.entry_id=e.id
    join stock_movements m on e.source_type='stock' and e.source_id=m.id::text where m.ref_type='consignment' and m.product_id=$1`, [ctx.pid]);
  check(j.lines === 0, 'penerimaan titipan dijurnal tanpa baris (bukan persediaan)');
  r = await wh.get('/consignment/lots');
  const row = r.lots.find((x: any) => x.id === ctx.lotId);
  check(row?.qtyOpen === 5 && row.openValue === 5_000_000 && !row.overdueReturn, `daftar lot: ${JSON.stringify(row)}`);
});

test('Penjualan: stok sendiri dulu, titipan dibeli saat stok sendiri habis; retur ke pemasok', async () => {
  await sell(1);
  check((await bought()).units === 0, 'jual 1: masih memakai stok sendiri');
  await sell(3);
  const b = await bought();
  check(b.units === 2 && b.amount === 2_000_000, `jual 3 (stok sendiri sisa 1): 2 unit titipan dibeli (${JSON.stringify(b)})`);
  const j = await q1(`select sum(l.debit) filter (where l.account_code='1301')::float inv, sum(l.credit) filter (where l.account_code='2102')::float ap
    from journal_entries e join journal_lines l on l.entry_id=e.id where e.source_type='consignment' and e.meta->>'productId'=$1`, [ctx.pid]);
  check(j.inv === 2_000_000 && j.ap === 2_000_000, 'jurnal pembelian titipan: Dr 1301 / Cr 2102');
  const wh = await login('wh@masri-m.local');
  r = await wh.post(`/consignment/lots/${ctx.lotId}/return`, { qty: 4, note: 'terlalu banyak' });
  check(r.s === 409, `retur melebihi sisa titipan ditolak (${r.error})`);
  r = await wh.post(`/consignment/lots/${ctx.lotId}/return`, { qty: 1, note: 'Tidak laku, kembalikan' });
  check(r.s === 201 && r.return.returnNo.startsWith('RKS-'), `retur 1 unit ${r.error ?? ''}`);
  const l = await lot();
  check(l.qty_sold === 2 && l.qty_returned === 1, 'lot: 2 terjual, 1 diretur, 2 masih titipan');
  check((await q1(`select on_hand from stock_levels where product_id=$1 and branch_id=$2`, [ctx.pid, ctx.ho])).on_hand === 2, 'stok fisik 2 (semuanya titipan)');
});

test('Akad Murabahah membeli titipan sebelum barang diserahkan; barang hilang = dibeli', async () => {
  const a = await activeCredit('pyk', 'KSG-UJI-01', { phone: '081277773301', nik: '1376014505889901', name: 'Nasabah Titipan' });
  check(a.status === 'active', 'akad aktif & barang diserahkan');
  const s = await q1(`select qty, reason, ref_type from consignment_sales where ref_id=$1`, [a.id]);
  check(s?.qty === 1 && s.reason === 'credit', 'saat uang muka lunas, 1 unit titipan dibeli untuk akad');
  check((await bought()).units === 3, 'serah terima tidak membeli dua kali');
  check(!!(await q1(`select 1 x from credit_events where application_id=$1 and type='consignment_bought'`, [a.id])), 'riwayat akad mencatat pembelian titipan');
  await adjustStock(await user('wh@masri-m.local'), { branchId: ctx.ho, reason: 'lost', note: 'Hilang saat opname', items: [{ productId: ctx.pid, countedQty: 0 }] });
  const l = await lot();
  check(l.qty_sold === 4 && l.qty_returned === 1 && (await bought()).units === 4, 'unit titipan yang hilang ikut dibeli (lot habis)');
  check((await q1(`select reason from consignment_sales where product_id=$1 order by created_at desc limit 1`, [ctx.pid])).reason === 'loss', 'alasan: hilang');
});

test('Tagihan konsinyasi: faktur pemasok dari titipan terjual, dibayar seperti hutang biasa', async () => {
  const acc = await login('acc@masri-m.local');
  r = await acc.get('/consignment/unbilled?country=ID');
  const u = r.suppliers.find((x: any) => x.supplierId === ctx.sup);
  check(u?.units === 4 && u.amount === 4_000_000, `belum ditagih: ${JSON.stringify(u)}`);
  r = await acc.post('/consignment/settle', { supplierId: ctx.sup, upTo: today, supplierInvoiceNo: 'KSG-INV-001', invoiceDate: today, tax: 0 });
  check(r.s === 201 && r.amount === 4_000_000 && r.invoice.status === 'open', `faktur konsinyasi ${r.error ?? ''}`);
  const inv = r.invoice;
  r = await acc.post('/consignment/settle', { supplierId: ctx.sup, upTo: today, supplierInvoiceNo: 'KSG-INV-002', invoiceDate: today, tax: 0 });
  check(r.s === 409, 'tidak ada lagi yang belum ditagih');
  r = await acc.post('/payment-orders', { items: [{ invoiceId: inv.id, amount: 4_000_000 }], method: 'transfer' });
  check(r.s === 201, `SPB tagihan konsinyasi ${r.error ?? ''}`);
  r = await acc.post(`/payment-orders/${r.paymentOrder.id}/pay`, { bankRef: 'TRF-KSG-1' });
  check(r.s === 200, `bayar pemasok ${r.error ?? ''}`);
  await syncJournals();
  const bal = await q1(`select coalesce(sum(credit-debit) filter (where account_code='2102'),0)::float k, coalesce(sum(credit-debit) filter (where account_code='2101'),0)::float ap
    from journal_lines where sub_type='supplier' and sub_id=$1 and entry_id in (select e.id from journal_entries e where e.source_type in ('consignment','ap_payment') or (e.source_type='ap_invoice' and e.source_id=$2))`, [ctx.sup, inv.id]);
  check(Math.abs(bal.k) < 0.01, `hutang konsinyasi belum ditagih nol setelah difakturkan (${bal.k})`);
  check((await q1(`select count(*)::int n from posting_errors`)).n === 0, 'tanpa kesalahan posting');
  const hpp = await q1(`select e.meta->>'unitCost' uc from journal_entries e join stock_movements m on e.source_type='stock' and e.source_id=m.id::text
    where m.product_id=$1 and m.type='sale_out' order by m.id desc limit 1`, [ctx.pid]);
  check(Number(hpp.uc) > 900_000 && Number(hpp.uc) < 1_000_000, `HPP rata-rata memasukkan pembelian titipan (${hpp.uc})`);
});
