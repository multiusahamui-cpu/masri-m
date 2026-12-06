import { afterAll, beforeAll, expect, test } from 'vitest';
import { syncJournals } from '../src/lib/accounting.js';
import { login, pool, q1, startApp } from './helpers.js';

/** Pengadaan paperless: PO -> penerimaan -> faktur (cocok 3 arah) -> SPB disetujui BM (> Rp 5 jt) -> bayar transfer / tunai kasir. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
let r: any;
const ctx: Record<string, any> = {};
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
let wh: any, acc: any, bm: any, bm2: any, adm: any;

beforeAll(async () => {
  app = await startApp();
  ctx.ho = (await q1(`select id from branches where type='head_office' and country_code='ID'`)).id;
  // Kasir Pusat untuk pembayaran tunai pemasok
  await pool.query(`insert into users (email, full_name, password_hash, role_code, branch_id, status, must_change_password)
    select 'ksr.ho@masri-m.local', 'Kasir Pusat', password_hash, 'cashier', $1, 'active', false from users where email='ksr.jkt@masri-m.local' on conflict (email) do nothing`, [ctx.ho]);
  [wh, acc, bm, bm2, adm] = await Promise.all(['wh', 'acc', 'bm', 'bm2', 'sysadmin'].map((u) => login(`${u}@masri-m.local`)));
  ctx.sup = (await q1(`select id from suppliers where code='SUP-MJJ'`)).id;
  ctx.p1 = (await q1(`select id from products where sku='TV-LG-43UR'`)).id;
  ctx.p2 = (await q1(`select id from products where sku='KLK-LG-2P300'`)).id;
});
afterAll(async () => { app.server.close(); });

test('PO: batas persetujuan BM, pembuat tidak menyetujui sendiri, dua BM di atas batas kedua, penolakan', async () => {
  r = await wh.post('/purchase-orders', { supplierId: ctx.sup, items: [{ productId: ctx.p1, qty: 1, unitCost: 4_900_000 }] });
  check(r.s === 201 && r.purchaseOrder.status === 'approved' && r.purchaseOrder.requiredApprovals === 0, 'PO ≤ Rp 5 jt disetujui otomatis');
  r = await bm.post('/purchase-orders', { supplierId: ctx.sup, items: [{ productId: ctx.p1, qty: 2, unitCost: 3_000_000 }] });
  check(r.s === 201 && r.purchaseOrder.status === 'submitted' && r.purchaseOrder.requiredApprovals === 1, 'PO Rp 6 jt perlu 1 persetujuan BM');
  const own = r.purchaseOrder;
  r = await bm.post(`/approvals/po/${own.id}`, { decision: 'approve' });
  check(r.s === 403 && /pemisahan tugas/.test(r.error), 'pembuat PO tidak boleh menyetujui sendiri');
  r = await bm2.post(`/approvals/po/${own.id}`, { decision: 'reject' });
  check(r.s === 400, 'penolakan wajib beralasan');
  r = await bm2.post(`/approvals/po/${own.id}`, { decision: 'reject', note: 'Harga terlalu tinggi' });
  check(r.status === 'rejected', 'PO ditolak');
  check((await wh.post('/inventory/receipts', { purchaseOrderId: own.id, items: [{ productId: ctx.p1, qty: 1 }] })).s === 409, 'PO ditolak tidak bisa diterima');

  r = await wh.post('/purchase-orders', { supplierId: ctx.sup, items: [{ productId: ctx.p1, qty: 30, unitCost: 3_500_000 }, { productId: ctx.p2, qty: 5, unitCost: 4_000_000 }] });
  check(r.purchaseOrder.requiredApprovals === 2, 'PO Rp 125 jt perlu 2 persetujuan BM');
  ctx.big = r.purchaseOrder;
  r = await bm.post(`/approvals/po/${ctx.big.id}`, { decision: 'approve', note: 'OK stok lebaran' });
  check(r.status === 'submitted' && r.approvals === 1, 'setelah 1 persetujuan masih menunggu');
  check((await bm.post(`/approvals/po/${ctx.big.id}`, { decision: 'approve' })).s === 409, 'BM yang sama tidak bisa menyetujui dua kali');
  check((await acc.post(`/approvals/po/${ctx.big.id}`, { decision: 'approve' })).s === 403, 'Bookkeeping tidak menyetujui PO');
  r = await bm2.post(`/approvals/po/${ctx.big.id}`, { decision: 'approve' });
  check(r.status === 'approved', 'BM kedua -> PO disetujui');
  const notif = await q1(`select count(*)::int n from notifications n join users u on u.id=n.user_id where u.email='wh@masri-m.local' and n.title like $1`, [`${ctx.big.poNo} disetujui%`]);
  check(notif.n === 1, 'pembuat PO dikabari');
});

test('Penerimaan atas PO: sebagian, kelebihan ditolak, harga mengikuti PO, PO ditutup', async () => {
  r = await wh.post('/inventory/receipts', { purchaseOrderId: ctx.big.id, items: [{ productId: ctx.p1, qty: 31 }] });
  check(r.s === 400 && /sisa PO 30/.test(r.error), `kelebihan dari PO ditolak: ${r.error}`);
  r = await wh.post('/inventory/receipts', { purchaseOrderId: ctx.big.id, supplierRef: 'SJ-PO-1', items: [{ productId: ctx.p1, qty: 20, unitCost: 1 }, { productId: ctx.p2, qty: 5 }] });
  check(r.s === 201, `penerimaan sebagian ${r.error ?? ''}`);
  ctx.gr = r.receipt;
  const cost = await q1(`select unit_cost::float c from goods_receipt_items where receipt_id=$1 and product_id=$2`, [ctx.gr.id, ctx.p1]);
  check(cost.c === 3_500_000, 'harga penerimaan = harga PO (bukan ketikan gudang)');
  const po = (await wh.get('/purchase-orders?status=open')).purchaseOrders.find((x: any) => x.id === ctx.big.id);
  check(po.status === 'partially_received' && po.items.find((i: any) => i.productId === ctx.p1).qtyReceived === 20, 'PO diterima sebagian');
  r = await wh.post(`/purchase-orders/${ctx.big.id}/close`, { reason: 'Pemasok hanya sanggup 20 unit' });
  check(r.s === 200 && r.purchaseOrder.status === 'closed', 'sisa PO ditutup');
});

test('Faktur: cocok 3 arah; selisih di atas toleransi wajib dijelaskan', async () => {
  const value = 20 * 3_500_000 + 5 * 4_000_000; // 90 jt
  r = await acc.post('/payables/invoices', { supplierId: ctx.sup, receiptId: ctx.gr.id, supplierInvoiceNo: 'MJJ-901', invoiceDate: today(), subtotal: value + 3_000_000, tax: 0 });
  check(r.s === 400 && /toleransi/.test(r.error), `selisih 3,3% tanpa keterangan ditolak: ${r.error}`);
  r = await acc.post('/payables/invoices', { supplierId: ctx.sup, receiptId: ctx.gr.id, supplierInvoiceNo: 'MJJ-901', invoiceDate: today(), subtotal: value + 3_000_000, tax: 0, note: 'Ongkos bongkar disepakati via telepon' });
  check(r.s === 201 && r.invoice.matchStatus === 'variance', 'faktur selisih tercatat dengan penanda');
  ctx.inv = r.invoice;
});

test('SPB: > Rp 5 jt disetujui BM, catatan wajib untuk faktur selisih, transfer oleh Bookkeeping', async () => {
  r = await acc.post('/payment-orders', { items: [{ invoiceId: ctx.inv.id, amount: 50_000_000 }], method: 'transfer' });
  check(r.s === 400 && /tidak cocok dengan PO/.test(r.error), 'SPB atas faktur selisih wajib catatan');
  r = await acc.post('/payment-orders', { items: [{ invoiceId: ctx.inv.id, amount: 50_000_000 }], method: 'transfer', note: 'Selisih = ongkos bongkar, disetujui Gudang' });
  check(r.s === 201 && r.paymentOrder.status === 'submitted' && r.paymentOrder.requiredApprovals === 1 && r.paymentOrder.accountNo, `SPB 50 jt menunggu BM ${r.error ?? ''}`);
  ctx.spb = r.paymentOrder;
  check((await acc.post(`/payment-orders/${ctx.spb.id}/pay`, { bankRef: 'TRF-1' })).s === 409, 'belum disetujui -> belum bisa dibayar');
  r = await acc.post('/payment-orders', { items: [{ invoiceId: ctx.inv.id, amount: 50_000_000 }], method: 'transfer', note: 'x' });
  check(r.s === 400 && /maksimal/.test(r.error), 'faktur tidak bisa di-SPB-kan melebihi sisa (SPB lain masih berjalan)');
  const list = (await bm.get('/payment-orders?status=open')).paymentOrders.find((x: any) => x.id === ctx.spb.id);
  check(list.items[0].matchStatus === 'variance', 'BM melihat penanda selisih PO di layar persetujuan');
  check((await bm.post(`/approvals/spb/${ctx.spb.id}`, { decision: 'approve', note: 'OK' })).status === 'approved', 'BM menyetujui');
  check((await bm.post(`/payment-orders/${ctx.spb.id}/pay`, { bankRef: 'X' })).s === 403, 'BM tidak mengeksekusi pembayaran');
  r = await acc.post(`/payment-orders/${ctx.spb.id}/pay`, {});
  check(r.s === 400, 'transfer wajib no. referensi');
  r = await acc.post(`/payment-orders/${ctx.spb.id}/pay`, { bankRef: 'TRF-MJJ-01' });
  check(r.s === 200 && r.paymentOrder.status === 'paid' && r.payments[0].paymentNo.startsWith('SPY-'), `dibayar ${r.error ?? ''}`);
  const sp = await q1(`select payment_order_id from supplier_payments where id=$1`, [r.payments[0].id]);
  check(sp.payment_order_id === ctx.spb.id, 'bukti bayar tertaut ke SPB');
});

test('SPB tunai: dibayarkan Kasir Pusat dari kas shift; masuk kas keluar shift & jurnal', async () => {
  r = await acc.post('/payment-orders', { items: [{ invoiceId: ctx.inv.id, amount: 2_500_000 }], method: 'cash', note: 'Uang bongkar dibayar tunai' });
  check(r.s === 201 && r.paymentOrder.status === 'approved', 'SPB tunai 2,5 jt disetujui otomatis');
  const spb = r.paymentOrder;
  check((await acc.post(`/payment-orders/${spb.id}/pay`, {})).s === 403, 'SPB tunai tidak dibayar Bookkeeping');
  const ksr = await login('ksr.ho@masri-m.local');
  r = await ksr.get('/payment-orders');
  check(r.paymentOrders?.some((x: any) => x.id === spb.id), `kasir Pusat melihat SPB tunai di Kas Keluar (${r.s} ${r.error ?? ''})`);
  check((await (await login('ksr.jkt@masri-m.local')).post(`/payment-orders/${spb.id}/pay`, {})).s === 403, 'kasir cabang lain ditolak');
  r = await ksr.post('/shifts/open', { openingCash: 5_000_000 });
  r = await ksr.post(`/payment-orders/${spb.id}/pay`, {});
  check(r.s === 200 && r.paymentOrder.status === 'paid', `kasir membayar tunai ${r.error ?? ''}`);
  const sh = await ksr.get('/shifts/current');
  check(sh.summary?.cashOut === 2_500_000 && sh.summary.movements.some((m: any) => /Bayar pemasok/.test(m.label)), `kas keluar shift memuat pembayaran pemasok (${sh.summary?.cashOut})`);
  await syncJournals();
  const j = await q1(`select sum(l.credit) filter (where l.account_code='1101')::float kas from journal_entries e join journal_lines l on l.entry_id=e.id
    join supplier_payments p on e.source_type='ap_payment' and e.source_id=p.id::text where p.payment_order_id=$1`, [spb.id]);
  check(j.kas === 2_500_000, 'jurnal: Kas Pusat berkurang');
  r = await acc.post('/payment-orders', { items: [{ invoiceId: ctx.inv.id, amount: 1_000_000 }], method: 'transfer', note: 'Cicilan berikutnya' });
  r = await acc.post(`/payment-orders/${r.paymentOrder.id}/cancel`, { reason: 'Salah nominal' });
  check(r.s === 200 && r.paymentOrder.status === 'cancelled', 'SPB yang belum dibayar bisa dibatalkan');
  check((await q1(`select count(*)::int n from audit_logs where action like 'spb.%'`)).n >= 5, 'setiap langkah SPB tercatat di audit log');
});

test('Dokumen paperless: PO, BPB, surat jalan, SPB, bukti bayar; lampiran scan faktur', async () => {
  let d = await wh.get(`/documents/po/${ctx.big.id}`);
  check(d.s === 200 && d.doc.title === 'PURCHASE ORDER' && d.doc.table.rows.length === 2 && d.doc.approvals.filter((a: any) => /Disetujui/.test(a.label)).length === 2, 'PO: barang + 2 persetujuan BM');
  d = await wh.get(`/documents/grn/${ctx.gr.id}`);
  check(d.doc.title === 'BUKTI PENERIMAAN BARANG' && d.doc.extras.some((x: any) => x.value === ctx.big.poNo), 'BPB merujuk PO');
  const spbId = ctx.spb.id; // SPB 50 jt yang disetujui BM lalu ditransfer
  d = await acc.get(`/documents/spb/${spbId}`);
  check(d.doc.title === 'SURAT PERINTAH BAYAR' && d.doc.approvals.some((a: any) => /Business Manager/.test(a.label)) && d.doc.approvals.some((a: any) => /Ditransfer/.test(a.label)), 'SPB: dibuat → disetujui BM → ditransfer');
  check((await wh.get(`/documents/spb/${spbId}`)).s === 403, 'gudang tidak membuka SPB');
  const pay = await q1(`select id from supplier_payments where payment_order_id=$1 limit 1`, [spbId]);
  d = await acc.get(`/documents/ap_payment/${pay.id}`);
  check(d.doc.title === 'BUKTI PEMBAYARAN PEMASOK' && d.doc.extras.some((x: any) => /^SPB-/.test(x.value)), 'bukti bayar menyebut SPB');
  const tr = await q1(`select id from stock_transfers order by created_at limit 1`);
  d = await wh.get(`/documents/transfer/${tr.id}`);
  check(d.doc.title === 'SURAT JALAN' && d.doc.signs.length === 3, 'surat jalan transfer dengan 3 tanda tangan');

  const pdf = Buffer.from('%PDF-1.4\n% faktur uji\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  const base = (await import('./helpers.js')).api();
  let res = await fetch(`${base}/payables/invoices/${ctx.inv.id}/attachment?filename=faktur-MJJ-901.pdf`, { method: 'POST', headers: { cookie: acc.cookie, 'content-type': 'application/octet-stream' }, body: pdf });
  check(res.status === 201, 'scan faktur diunggah');
  res = await fetch(`${base}/payables/invoices/${ctx.inv.id}/attachment`, { headers: { cookie: bm.cookie } });
  const got = Buffer.from(await res.arrayBuffer());
  check(res.status === 200 && got.equals(pdf), 'BM membuka lampiran faktur saat menyetujui');
  res = await fetch(`${base}/payables/invoices/${ctx.inv.id}/attachment?filename=x.exe`, { method: 'POST', headers: { cookie: acc.cookie, 'content-type': 'application/octet-stream' }, body: Buffer.from('MZ bukan dokumen') });
  check(res.status === 415, 'file selain PDF/gambar ditolak');
});
