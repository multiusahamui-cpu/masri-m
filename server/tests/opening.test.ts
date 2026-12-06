import { afterAll, beforeAll, expect, test } from 'vitest';
import { syncJournals } from '../src/lib/accounting.js';
import { createInvoice } from '../src/lib/payables.js';
import { api, call, login, q1, startApp, user } from './helpers.js';

/** Saldo awal dari sistem manual: kas & bank, stok, hutang pemasok, piutang lain-lain (lawan akun 3901). */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const csv = (...rows: string[]) => rows.join('\r\n');
const jl = (sourceType: string, extra = '') => q1(`select count(distinct e.id)::int n,
    coalesce(sum(l.debit) filter (where l.account_code <> '3901'), 0)::float dr, coalesce(sum(l.credit) filter (where l.account_code = '3901'), 0)::float opening,
    coalesce(sum(l.credit) filter (where l.account_code <> '3901'), 0)::float cr, coalesce(sum(l.debit) filter (where l.account_code = '3901'), 0)::float opening_dr,
    string_agg(distinct l.account_code, ',' order by l.account_code) accounts
  from journal_entries e join journal_lines l on l.entry_id = e.id where e.source_type = $1 ${extra}`, [sourceType]);

beforeAll(async () => { app = await startApp(); });
afterAll(async () => { app.server.close(); });

test('Saldo awal kas & bank: pratinjau, impor, aman diulang', async () => {
  const acc = await login('acc@masri-m.local');
  const t = await fetch(`${api()}/accounting/migration/opening/cash/template.csv`, { headers: { cookie: acc.cookie } });
  check(t.status === 200 && (await t.text()).replace(/^﻿/, '').startsWith('kode_cabang;jenis'), 'templat kas & bank');
  const ao = await login('ao.pyk@masri-m.local');
  check((await ao.post('/accounting/migration/opening/cash', { csv: 'a;b\n1;2', cutoverDate: today })).s === 403, 'hanya Bookkeeping');

  const file = csv('kode_cabang;jenis;nama_bank;no_rekening;saldo;keterangan', 'HO;bank;BSI;7001-999-888;125.400.000;Operasional', 'PYK01;kas;;;3.250.000;Brankas', 'PYK01;tabungan;;;1000;');
  let r = await acc.post('/accounting/migration/opening/cash', { csv: file, cutoverDate: today });
  check(r.s === 200 && r.summary.ok === 2 && r.summary.errors === 1 && r.rows[2].errors[0].includes('kas'), `pratinjau kas: ${JSON.stringify(r.summary)}`);
  check(r.rows[0].warnings.some((w: string) => /Rekonsiliasi Bank/.test(w)), 'rekening belum terdaftar diberi peringatan');
  r = await acc.post('/accounting/migration/opening/cash', { csv: file, cutoverDate: today, commit: true });
  check(r.s === 400, 'komit ditolak selama ada baris salah');
  const ok = csv('kode_cabang;jenis;nama_bank;no_rekening;saldo;keterangan', 'HO;bank;BSI;7001-999-888;125.400.000;Operasional', 'PYK01;kas;;;3.250.000;Brankas');
  r = await acc.post('/accounting/migration/opening/cash', { csv: ok, cutoverDate: today, commit: true });
  check(r.s === 201 && r.imported.length === 2, `impor kas: ${r.error ?? ''}`);
  const j = await jl('opening_cash');
  check(j.n === 2 && j.dr === 128_650_000 && j.opening === 128_650_000 && j.accounts === '1101,1102,3901', `jurnal kas/bank: ${JSON.stringify(j)}`);
  r = await acc.post('/accounting/migration/opening/cash', { csv: ok, cutoverDate: today, commit: true });
  check(r.s === 201 && r.imported.length === 0 && r.summary.exists === 2, 'impor ulang dilewati');
});

test('Saldo awal stok: penerimaan SA-, harga pokok, jurnal ke 3901 (bukan hutang), tidak bisa difakturkan', async () => {
  const acc = await login('acc@masri-m.local');
  const before = await q1(`select on_hand from stock_levels l join branches b on b.id=l.branch_id join products p on p.id=l.product_id where b.code='PYK01' and p.sku='KLK-LG-2P300'`);
  const file = csv('kode_cabang;sku;jumlah;harga_pokok;keterangan', 'PYK01;KLK-LG-2P300;3;5.000.000;opname', 'HO;TV-SAM-55CU;2;7.100.000;', 'HO;TIDAK-ADA;1;100;', 'HO;TV-SAM-55CU;1;100;');
  let r = await acc.post('/accounting/migration/opening/stock', { csv: file, cutoverDate: today });
  check(r.summary.ok === 2 && r.summary.errors === 2, `pratinjau stok: ${JSON.stringify(r.rows.map((x: any) => x.errors))}`);
  check(r.rows[2].errors[0].includes('tidak ada di katalog') && r.rows[3].errors[0].includes('ganda'), 'SKU tak dikenal & ganda ditolak');
  check(r.rows[1].warnings.some((w: string) => /MENAMBAH/.test(w)), 'stok yang sudah ada diberi peringatan');
  r = await acc.post('/accounting/migration/opening/stock', { csv: csv('kode_cabang;sku;jumlah;harga_pokok;keterangan', 'PYK01;KLK-LG-2P300;3;5.000.000;opname', 'HO;TV-SAM-55CU;2;7.100.000;'), cutoverDate: today, commit: true });
  check(r.s === 201 && r.imported.length === 2, `impor stok: ${r.error ?? ''}`);
  const after = await q1(`select on_hand from stock_levels l join branches b on b.id=l.branch_id join products p on p.id=l.product_id where b.code='PYK01' and p.sku='KLK-LG-2P300'`);
  check(after.on_hand === (before?.on_hand ?? 0) + 3, 'stok cabang bertambah');
  const gr = await q1(`select g.id, g.gr_no, g.supplier_name, i.unit_cost from goods_receipts g join goods_receipt_items i on i.receipt_id=g.id join branches b on b.id=g.branch_id where b.code='PYK01' and g.gr_no like 'SA-%'`);
  check(gr && Number(gr.unit_cost) === 5_000_000 && gr.supplier_name === 'Saldo awal migrasi', 'dokumen SA- dengan harga pokok (dasar HPP rata-rata)');
  await syncJournals();
  const j = await jl('stock', `and e.meta->>'opening' = 'true'`);
  check(j.n === 2 && j.dr === 29_200_000 && j.opening === 29_200_000 && j.accounts === '1301,3901', `jurnal stok: Dr 1301 Cr 3901 (${JSON.stringify(j)})`);
  check((await q1(`select count(*)::int n from posting_errors`)).n === 0, 'tidak ada kesalahan posting');
  const un = await acc.get('/payables/uninvoiced?country=ID');
  check(!un.receipts.some((x: any) => x.grNo.startsWith('SA-')), 'saldo awal stok tidak muncul di daftar penerimaan belum difakturkan');
  const sup = await q1(`select id from suppliers where code='SUP-ELN'`);
  await expect(createInvoice(await user('acc@masri-m.local'), { supplierId: sup.id, receiptId: gr.id, supplierInvoiceNo: 'X-1', invoiceDate: today, tax: 0 })).rejects.toThrow(/saldo awal/);
});

test('Saldo awal hutang pemasok: faktur AP terbuka, pemasok baru otomatis, dibayar seperti biasa', async () => {
  const acc = await login('acc@masri-m.local');
  const head = 'kode_pemasok;nama_pemasok;kode_cabang;no_faktur;tanggal_faktur;jatuh_tempo;sisa_hutang;nilai_faktur;keterangan';
  const rows = ['SUP-ELN;;HO;LAMA/ELN/0912;28/11/2025;28/12/2025;18.600.000;24.600.000;Sudah dicicil', 'SUP-BARU;CV Contoh Elektronik;HO;F-00451;05/12/2025;;4.750.000;;', 'SUP-BARU;;HO;F-00452;06/12/2025;;1.250.000;;'];
  let r = await acc.post('/accounting/migration/opening/payable', { csv: csv(head, ...rows, 'SUP-ENTAH;;HO;Z-1;01/12/2025;;100;;', 'SUP-ELN;;HO;Z-2;01/12/2025;;900;500;'), cutoverDate: today });
  check(r.summary.ok === 3 && r.summary.errors === 2, `pratinjau hutang: ${JSON.stringify(r.rows.map((x: any) => x.errors))}`);
  check(r.rows[1].warnings.some((w: string) => /Pemasok baru/.test(w)) && r.rows[2].status === 'ok', 'pemasok baru dikenali juga di baris berikutnya tanpa nama');
  r = await acc.post('/accounting/migration/opening/payable', { csv: csv(head, ...rows), cutoverDate: today, commit: true });
  check(r.s === 201 && r.imported.length === 3, `impor hutang: ${r.error ?? ''}`);
  const sup = await q1(`select id, name, is_active from suppliers where code='SUP-BARU'`);
  check(sup?.name === 'CV Contoh Elektronik' && sup.is_active, 'pemasok baru dibuat & aktif');
  const inv = await q1(`select i.id, i.status, i.total, i.due_date, i.receipt_id from supplier_invoices i where i.supplier_invoice_no='LAMA/ELN/0912'`);
  check(inv.status === 'open' && Number(inv.total) === 18_600_000 && inv.due_date === '2025-12-28' && !inv.receipt_id, 'faktur terbuka senilai sisa hutang');
  const inv2 = await q1(`select due_date from supplier_invoices where supplier_invoice_no='F-00451'`);
  check(inv2.due_date === '2026-01-04', 'jatuh tempo kosong = tanggal faktur + termin (30 hari)');
  const j = await jl('ap_invoice', `and e.meta->>'opening' = 'true'`);
  check(j.n === 3 && j.cr === 24_600_000 && j.opening_dr === 24_600_000 && j.accounts === '2101,3901', `jurnal hutang: Dr 3901 Cr 2101 (${JSON.stringify(j)})`);

  let pay = await acc.post('/payment-orders', { items: [{ invoiceId: inv.id, amount: 18_600_000 }], method: 'transfer', note: 'Pelunasan hutang saldo awal' });
  check(pay.s === 201 && pay.paymentOrder.status === 'submitted', `SPB 18,6 jt menunggu BM ${pay.error ?? ''}`);
  const bm = await login('bm@masri-m.local');
  check((await bm.post(`/approvals/spb/${pay.paymentOrder.id}`, { decision: 'approve' })).status === 'approved', 'BM menyetujui SPB');
  pay = await acc.post(`/payment-orders/${pay.paymentOrder.id}/pay`, { bankRef: 'TRF-LAMA-1' });
  check(pay.s === 200, `pembayaran faktur saldo awal: ${pay.error ?? ''}`);
  await syncJournals();
  const ap = await q1(`select coalesce(sum(credit-debit),0)::float v from journal_lines where account_code='2101' and sub_type='supplier' and sub_id=(select supplier_id from supplier_invoices where id=$1)
    and entry_id in (select id from journal_entries where (source_type='ap_invoice' and source_id=$1::text) or (source_type='ap_payment' and source_id in (select id::text from supplier_payments where invoice_id=$1::uuid)))`, [inv.id]);
  check(Math.abs(ap.v) < 0.01 && (await q1(`select status from supplier_invoices where id=$1`, [inv.id])).status === 'paid', 'hutang lunas, saldo hutang faktur ini nol');
  r = await acc.post('/accounting/migration/opening/payable', { csv: csv(head, ...rows), cutoverDate: today, commit: true });
  check(r.imported.length === 0 && r.summary.exists === 3, 'impor ulang dilewati');
});

test('Saldo awal piutang lain-lain & klaim pemasok; ringkasan akun 3901', async () => {
  const acc = await login('acc@masri-m.local');
  const head = 'kode_cabang;jenis;kode_pemasok;pihak;no_dokumen;tanggal;saldo;keterangan';
  let r = await acc.post('/accounting/migration/opening/receivable', { csv: csv(head, 'PYK01;lain;;Andi (karyawan);KB-2025-031;01/10/2025;1.500.000;Pinjaman', 'HO;klaim_pemasok;SUP-ELN;PT Elektronik Nusantara;RTR-007;20/11/2025;2.300.000;', 'HO;murabahah;;Nasabah;AKD-1;;100;'), cutoverDate: today });
  check(r.summary.ok === 2 && r.rows[2].errors[0].includes('Migrasi Kontrak'), 'piutang Murabahah diarahkan ke Migrasi Kontrak');
  r = await acc.post('/accounting/migration/opening/receivable', { csv: csv(head, 'PYK01;lain;;Andi (karyawan);KB-2025-031;01/10/2025;1.500.000;Pinjaman', 'HO;klaim_pemasok;SUP-ELN;PT Elektronik Nusantara;RTR-007;20/11/2025;2.300.000;'), cutoverDate: today, commit: true });
  check(r.s === 201 && r.imported.length === 2, `impor piutang: ${r.error ?? ''}`);
  const j = await jl('opening_ar');
  check(j.n === 2 && j.dr === 3_800_000 && j.accounts === '1203,1209,3901', `jurnal piutang: ${JSON.stringify(j)}`);

  const s = await acc.get('/accounting/migration/opening/status?country=ID');
  const part = (t: string) => s.parts.find((p: any) => p.sourceType === t)?.amount;
  check(part('opening_cash') === 128_650_000 && part('stock') === 29_200_000 && part('ap_invoice') === -24_600_000 && part('opening_ar') === 3_800_000, `ringkasan 3901: ${JSON.stringify(s.parts)}`);
  check(Math.abs(s.balance - s.parts.reduce((t: number, p: any) => t + p.amount, 0)) < 0.01, 'saldo 3901 = jumlah semua saldo awal');
  const tb = await acc.get(`/accounting/trial-balance?country=ID&to=${today}`);
  check(tb.s !== 200 || tb.balanced !== false, 'neraca saldo tetap seimbang');
});
