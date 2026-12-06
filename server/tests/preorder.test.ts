import { afterAll, beforeAll, expect, test } from 'vitest';
import { allocatePreorders } from '../src/lib/preorder.js';
import { syncJournals } from '../src/lib/accounting.js';
import { call, ensureShift, login, pool, pub, q1, startApp, api } from './helpers.js';

/** Pre-order tunai tanpa stok: kuota, bayar di muka, alokasi FIFO saat barang datang, ambil sendiri, batal + refund. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
let r: any;
const ctx: Record<string, any> = {};
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const plusDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

beforeAll(async () => { app = await startApp(); });
afterAll(async () => { app.server.close(); });

test('Produk tanpa stok: ditolak bila pre-order nonaktif; dibuka dengan estimasi & kuota', async () => {
  const adm = await login('sysadmin@masri-m.local');
  const cat = await q1(`select id from product_categories where is_active order by sort_order limit 1`);
  r = await adm.post('/products', { sku: 'PO-UJI-01', name: 'Kulkas Pre-order Uji', brand: 'Uji', categoryId: cat.id, cashPriceID: 2_000_000, status: 'active', weightKg: 40, description: 'Deskripsi uji', specs: ['2 pintu'] });
  check(r.s === 201, `produk baru ${r.error ?? ''}`);
  ctx.pid = r.product.id;
  ctx.jkt = (await q1(`select id from branches where code='JKT01'`)).id;
  const items = [{ productId: ctx.pid, qty: 2 }];
  r = await pub('POST', '/public/cart/quote', { branchId: ctx.jkt, city: 'Jakarta Timur', items });
  check(r.available === false && !r.preorder, 'tanpa stok & pre-order nonaktif: tidak tersedia');
  r = await pub('POST', '/public/orders', { customer: { fullName: 'Pembeli PO', phone: '081277776601' }, branchId: ctx.jkt, items, delivery: { mode: 'internal', address: 'Jl. Pre Order No. 1', city: 'Jakarta Timur' }, paymentMethod: 'cashier' });
  check(r.s === 409, 'checkout ditolak');

  r = await call('PATCH', `${api()}/products/${ctx.pid}`, { preorderEnabled: true, preorderLeadDays: 10, preorderLimit: 3 }, { cookie: adm.cookie });
  check(r.s === 200 && r.product.preorderEnabled && r.product.preorderLimit === 3, `pre-order dibuka ${r.error ?? ''}`);
  check(r.product.status === 'active' && r.product.weightKg === 40 && r.product.description === 'Deskripsi uji' && r.product.specs.length === 1, 'ubah sebagian tidak mengosongkan kolom lain (status, berat, deskripsi, spesifikasi)');
  r = await pub('GET', `/catalog/products/${ctx.pid}?country=ID`);
  check(!r.product.inStock && r.product.preorder?.leadDays === 10, 'katalog menampilkan pre-order ±10 hari');
  r = await pub('POST', '/public/cart/quote', { branchId: ctx.jkt, city: 'Jakarta Timur', items });
  check(r.available && r.preorder?.eta === plusDays(10) && r.preorder.items[0].qty === 2 && r.options.some((o: any) => o.mode === 'pickup'), `kutipan pre-order: ${JSON.stringify(r.preorder)}`);
});

test('Checkout pre-order: kuota, bayar di kasir -> menunggu barang (bukan dikirim)', async () => {
  const order = (phone: string, qty: number, mode: string) => pub('POST', '/public/orders', {
    customer: { fullName: `Pembeli PO ${phone.slice(-2)}`, phone }, branchId: ctx.jkt, items: [{ productId: ctx.pid, qty }],
    delivery: { mode, address: mode === 'pickup' ? '' : 'Jl. Pre Order No. 1', city: 'Jakarta Timur' }, paymentMethod: 'cashier' });
  r = await order('081277776601', 2, 'internal');
  check(r.s === 201 && r.preorder?.eta === plusDays(10), `order A ${r.orderNo ?? r.error}`);
  ctx.a = await q1(`select id, order_no, is_preorder, preorder_eta from orders where order_no=$1`, [r.orderNo]);
  check(ctx.a.is_preorder && (await q1(`select backorder_qty from order_items where order_id=$1`, [ctx.a.id])).backorder_qty === 2, 'order A: 2 unit menunggu stok');
  r = await order('081277776602', 1, 'pickup');
  check(r.s === 201, `order B (ambil sendiri) ${r.orderNo ?? r.error}`);
  ctx.b = await q1(`select id, order_no, fulfill_branch_id from orders where order_no=$1`, [r.orderNo]);
  check(ctx.b.fulfill_branch_id === ctx.jkt, 'ambil sendiri: barang disiapkan di cabang pengambilan');
  r = await order('081277776603', 1, 'internal');
  check(r.s === 409 && /Kuota pre-order/.test(r.error), `kuota 3 unit penuh: ${r.error}`);

  await ensureShift('ksr.jkt@masri-m.local');
  const ksr = await login('ksr.jkt@masri-m.local');
  for (const o of [ctx.a, ctx.b]) {
    r = await ksr.post(`/orders/${o.id}/pay`, { method: 'cash' });
    check(r.payment?.status === 'paid', `kasir menerima ${o.order_no} ${r.error ?? ''}`);
  }
  const st = await q1(`select status, paid_at, (select count(*)::int from shipments where source_id=o.id) ships from orders o where id=$1`, [ctx.a.id]);
  check(st.status === 'paid' && st.paid_at && st.ships === 0, `lunas, menunggu barang, belum ada pengiriman (${st.status})`);
  const wa = await q1(`select body from notification_outbox where template='payment_received' and recipient like '%81277776601' order by id desc limit 1`);
  check(/pre-order/i.test(wa?.body ?? '') && /estimasi/.test(wa.body), 'nasabah diberi tahu estimasi barang tersedia');
  const wh = await q1(`select count(*)::int n from notifications n join users u on u.id=n.user_id where u.email='wh@masri-m.local' and n.title like 'Pre-order % lunas%'`);
  check(wh.n >= 2, 'Gudang Pusat diberi tahu untuk menyiapkan barang');
  r = await pub('GET', `/public/orders/track?orderNo=${ctx.a.order_no}&phone=081277776601`);
  check(r.status === 'paid' && /menunggu barang/.test(r.statusLabel) && r.isPreorder && r.items[0].backorderQty === 2, 'lacak pesanan: menunggu barang');
  const whU = await login('wh@masri-m.local');
  r = await whU.get('/preorders?country=ID');
  const row = r.products.find((p: any) => p.productId === ctx.pid);
  check(row?.paidUnits === 3 && row.availableNow === 0 && r.orders.length >= 2, `antrean pengadaan: ${JSON.stringify(row)}`);
});

test('Barang datang -> dialokasikan FIFO; ambil sendiri hanya dari cabang pengambilan; batal pre-order = refund', async () => {
  const wh = await login('wh@masri-m.local');
  const sup = (await q1(`select id from suppliers where code='SUP-ELN'`)).id;
  r = await wh.post('/purchase-orders', { supplierId: sup, items: [{ productId: ctx.pid, qty: 3, unitCost: 1_600_000 }] });
  r = await wh.post('/inventory/receipts', { purchaseOrderId: r.purchaseOrder.id, items: [{ productId: ctx.pid, qty: 3 }] });
  check(r.s === 201, `penerimaan barang di Gudang Pusat ${r.error ?? ''}`);
  const res = await allocatePreorders();
  check(res.ready === 1, `1 order siap (${JSON.stringify(res)})`);
  const a = await q1(`select status, stock_ready_at, allocation, (select count(*)::int from shipments where source_id=o.id) ships from orders o where id=$1`, [ctx.a.id]);
  check(a.status === 'fulfilling' && a.stock_ready_at && a.ships === 1 && a.allocation.reduce((s: number, x: any) => s + x.qty, 0) === 2, `order A diproses & dikirim dari Pusat (${a.status})`);
  check(!!(await q1(`select 1 x from notification_outbox where template='preorder_ready' and recipient like '%81277776601'`)), 'nasabah A dikabari barang tersedia');
  const b = await q1(`select status from orders where id=$1`, [ctx.b.id]);
  check(b.status === 'paid', 'order B ambil sendiri tetap menunggu (stok ada di Pusat, bukan di cabang pengambilan)');
  const ho = await q1(`select l.on_hand, l.reserved from stock_levels l join branches br on br.id=l.branch_id where br.type='head_office' and br.country_code='ID' and l.product_id=$1`, [ctx.pid]);
  check(ho.on_hand === 3 && ho.reserved === 2, `stok Pusat: 3 ada, 2 dipesan untuk A`);

  // Batal pre-order yang belum mendapat barang -> refund penuh
  const mc = await login('mc.jkt@masri-m.local');
  const adm = await login('admin.jkt@masri-m.local');
  r = await adm.get(`/aftersales/lookup?no=${ctx.b.order_no}`);
  check(r.source?.canRefund && r.source.paidAmount > 0, `pre-order lunas bisa dibatalkan dengan refund (${r.error ?? ''})`);
  r = await adm.post('/refunds', { sourceNo: ctx.b.order_no, amount: r.source.paidAmount, reason: 'Nasabah tidak jadi menunggu', method: 'cash' });
  check(r.s === 201, `ajukan refund ${r.error ?? ''}`);
  r = await mc.post(`/refunds/${r.refund.id}/decide`, { decision: 'approve', note: 'Setuju' });
  check(r.s === 200, `refund disetujui ${r.error ?? ''}`);
  check((await q1(`select status from orders where id=$1`, [ctx.b.id])).status === 'cancelled', 'order B dibatalkan');
  const q = await wh.get('/preorders?country=ID');
  check(!q.products.some((p: any) => p.productId === ctx.pid && p.paidUnits > 0), 'antrean pengadaan kosong');

  await syncJournals();
  const pay = await q1(`select coalesce(sum(l.credit), 0)::float adv from journal_lines l join journal_entries e on e.id=l.entry_id join payments p on e.source_type='payment' and e.source_id=p.id::text
    where p.ref_id=$1 and l.account_code='2202'`, [ctx.a.id]);
  check(pay.adv > 0, 'pembayaran pre-order dibukukan sebagai uang muka penjualan (2202), belum pendapatan');
  check((await q1(`select count(*)::int n from posting_errors`)).n === 0, 'tanpa kesalahan posting');
  await pool.query(`update products set preorder_enabled=false where id=$1`, [ctx.pid]);
});
