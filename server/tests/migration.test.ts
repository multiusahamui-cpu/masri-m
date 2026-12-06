import { afterAll, beforeAll, expect, test } from 'vitest';
import { addMonthsYmd } from '../src/lib/migration.js';
import { recordInstallmentPayment, settlementQuote } from '../src/lib/payments.js';
import { syncJournals } from '../src/lib/accounting.js';
import { api, ensureShift, login, pool, q1, startApp, user } from './helpers.js';

/** Migrasi kontrak cicilan berjalan dari sistem manual (CSV) -> pembiayaan aktif + jurnal saldo awal. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const firstOfMonth = (offset: number) => addMonthsYmd(`${today.slice(0, 7)}-01`, offset);
const dmy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

const HEAD = 'no_kontrak;kode_cabang;nama_nasabah;no_hp;nik;alamat;kota;email;sku_produk;nama_barang;jumlah;tanggal_akad;harga_tunai;uang_muka;tenor;angsuran;total_angsuran;jatuh_tempo_pertama;total_dibayar;tanggal_bayar_terakhir;email_ao;catatan';
// A: 12 bln × 336.000 (total 4.032.000, pokok 3.360.000, margin 672.000 = 1/6 dari total), 5 kali sudah dibayar
const A = `LAMA-0001;PYK01;Rahmi Migrasi;0812 6600 9901;1376014505880099;Jl. Uji Migrasi 1;Payakumbuh;;;Kulkas Sharp 2 pintu;1;${dmy(firstOfMonth(-8))};4.200.000;840.000;12;336.000;;${dmy(firstOfMonth(-7))};1.680.000;${dmy(firstOfMonth(-3))};ao.pyk@masri-m.local;Data buku besar 2025`;
// B: nasabah sama (No. HP), angsuran terakhir lebih kecil (total diisi)
const B = `LAMA-0002;pyk01;Rahmi Migrasi;+6281266009901;;;;;;"Sofa 3 dudukan; kayu jati";1;${today};3.150.000;450.000;18;183.000;3.290.000;${addMonthsYmd(today, 1)};0;;;`;
const BAD = `LAMA-0003;XXX01;Nasabah Salah;0812 6600 9902;;;;;;Kipas angin;1;${dmy(firstOfMonth(-2))};1.000.000;0;10;100.000;2.000.000;${dmy(firstOfMonth(-1))};0;;;`;
const LUNAS = `LAMA-0004;PYK01;Nasabah Lunas;0812 6600 9903;;;;;;TV 32 inci;1;${dmy(firstOfMonth(-13))};2.000.000;200.000;12;180.000;;${dmy(firstOfMonth(-12))};2.160.000;;;`;

beforeAll(async () => { app = await startApp(); });
afterAll(async () => { app.server.close(); });

test('Migrasi kontrak: templat, pratinjau tanpa menyimpan, ditolak bila ada baris salah', async () => {
  const acc = await login('acc@masri-m.local');
  const t = await fetch(`${api()}/accounting/migration/contracts/template.csv`, { headers: { cookie: acc.cookie } });
  const tpl = await t.text();
  check(t.status === 200 && tpl.includes('no_kontrak;kode_cabang') && tpl.includes('total_dibayar'), 'templat CSV tersedia untuk Bookkeeping');
  const ao = await login('ao.pyk@masri-m.local');
  check((await ao.post('/accounting/migration/contracts', { csv: `${HEAD}\n${A}`, cutoverDate: today })).s === 403, 'AO tidak boleh migrasi');

  const csv = [HEAD, A, B, BAD, LUNAS].join('\r\n');
  const r = await acc.post('/accounting/migration/contracts', { csv, cutoverDate: today });
  check(r.s === 200 && !r.committed, `pratinjau: ${r.error ?? ''}`);
  const [a, b, bad, lunas] = r.rows;
  check(a.status === 'ok' && a.outstanding === 2_352_000 && a.deferredMargin === 392_000 && a.paidCount === 5 && a.overdueCount >= 1, `baris A: ${JSON.stringify(a)}`);
  check(a.warnings.some((w: string) => /menunggak/.test(w)), 'tunggakan diberi peringatan');
  check(b.status === 'ok' && b.monthly === 183_000 && b.total === 3_290_000 && b.item === 'Sofa 3 dudukan; kayu jati', 'baris B: kolom berpetik & pemisah ; di dalam teks');
  check(bad.status === 'error' && bad.errors.some((e: string) => /XXX01/.test(e)) && bad.errors.some((e: string) => /melebihi angsuran × tenor/.test(e)), `baris salah dijelaskan: ${bad.errors}`);
  check(lunas.status === 'paid_off', 'akad yang sudah lunas dilewati');
  check(r.summary.errors === 1 && r.summary.newCustomers === 1, `ringkasan: ${JSON.stringify(r.summary)}`);
  check((await q1(`select count(*)::int n from credit_applications where channel='migration'`)).n === 0, 'pratinjau tidak menyimpan apa pun');

  const c = await acc.post('/accounting/migration/contracts', { csv, cutoverDate: today, commit: true });
  check(c.s === 400 && /bermasalah/.test(c.error), 'impor ditolak selama ada baris salah');
  check((await q1(`select count(*)::int n from credit_applications where channel='migration'`)).n === 0, 'tidak ada yang tersimpan sebagian');
});

test('Migrasi kontrak: impor, jadwal & jurnal saldo awal, aman diulang', async () => {
  const acc = await login('acc@masri-m.local');
  const csv = [HEAD, A, B, LUNAS].join('\n');
  const r = await acc.post('/accounting/migration/contracts', { csv, cutoverDate: today, commit: true });
  check(r.s === 201 && r.committed && r.imported.length === 2, `impor: ${r.error ?? JSON.stringify(r.summary)}`);
  check(r.imported[0].appNo.startsWith('MIG-') && r.imported[0].customerNo === r.imported[1].customerNo, 'dua akad satu nasabah (dicocokkan No. HP)');

  const a = await q1(`select a.*, c.phone, c.nik, c.customer_no, u.email ao from credit_applications a join customers c on c.id=a.customer_id left join users u on u.id=a.ao_id where a.contract_no='LAMA-0001'`);
  check(a.status === 'active' && a.channel === 'migration' && a.phone === '+6281266009901' && a.nik === '1376014505880099' && a.ao === 'ao.pyk@masri-m.local', 'akad aktif, nasabah & AO tercatat');
  check(Number(a.sale_price) === 4_032_000 && Number(a.margin_amount) === 672_000 && Number(a.financed) === 3_360_000 && a.tenor === 12, 'syarat akad dari file');
  check(a.purpose === 'Barang: Kulkas Sharp 2 pintu', 'nama barang lama tercatat');
  const sched = await pool.query(`select seq, status, paid_amount, due_date from installments where application_id=$1 order by seq`, [a.id]);
  check(sched.rows.length === 12 && sched.rows.slice(0, 5).every((x) => x.status === 'paid') && sched.rows[5].status === 'scheduled', 'jadwal 12 angsuran, 5 lunas');
  check(sched.rows[0].due_date === firstOfMonth(-7) && sched.rows[11].due_date === firstOfMonth(4), 'jatuh tempo bulanan dari jatuh tempo pertama');
  const overdue = sched.rows.filter((x) => x.status !== 'paid' && x.due_date < today).length;
  const tz = await q1(`select count(*)::int n, count(*) filter (where status='waived')::int w from tazir_charges where application_id=$1`, [a.id]);
  check(overdue >= 1 && tz.n === overdue && tz.w === overdue, "tunggakan lama tidak dikenakan ta'zir otomatis ulang");
  const b = await q1(`select a.id, (select amount from installments where application_id=a.id and seq=18) last from credit_applications a where contract_no='LAMA-0002'`);
  check(Number(b.last) === 179_000, 'angsuran terakhir = sisa total');
  check(!(await q1(`select 1 x from credit_applications where contract_no='LAMA-0004'`)), 'akad lunas tidak diimpor');
  check((await q1(`select count(*)::int n from stock_movements where ref_id=$1`, [a.id])).n === 0, 'tanpa mutasi stok (barang sudah di tangan nasabah)');

  const je = await q1(`select e.id, e.event, e.meta, sum(l.debit)::float dr, sum(l.credit)::float cr,
      sum(l.debit) filter (where l.account_code='1201')::float ar, sum(l.credit) filter (where l.account_code='1202')::float def, sum(l.credit) filter (where l.account_code='3901')::float opening
    from journal_entries e join journal_lines l on l.entry_id=e.id where e.source_type='migration' and e.source_id=$1 group by e.id`, [a.id]);
  check(je && je.event === 'murabahah' && je.dr === je.cr && je.ar === 2_352_000 && je.def === 392_000 && je.opening === 1_960_000, `jurnal saldo awal: ${JSON.stringify(je)}`);

  const again = await acc.post('/accounting/migration/contracts', { csv, cutoverDate: today, commit: true });
  check(again.s === 201 && again.imported.length === 0 && again.summary.exists === 2, 'impor ulang melewati akad yang sudah ada');
  check((await q1(`select count(*)::int n from audit_logs where action='migration.contracts_import'`)).n === 2, 'impor tercatat di audit log');
});

test('Akad hasil migrasi: angsuran di kasir mengakui margin, rekonsiliasi cocok, pelunasan dipercepat', async () => {
  const a = await q1(`select id from credit_applications where contract_no='LAMA-0001'`);
  await ensureShift('ksr.pyk@masri-m.local');
  const pay = await recordInstallmentPayment(await user('ksr.pyk@masri-m.local'), a.id, { amount: 336_000, method: 'cash' });
  await syncJournals();
  const j = await q1(`select sum(l.credit) filter (where l.account_code='4201')::float margin, sum(l.credit) filter (where l.account_code='1201')::float ar
    from journal_entries e join journal_lines l on l.entry_id=e.id where e.source_type='payment' and e.source_id=$1`, [pay.id]);
  check(j.margin === 56_000 && j.ar === 336_000, `margin diakui proporsional (1/6): ${JSON.stringify(j)}`);
  check(!(await q1(`select 1 x from posting_errors where source_id=$1`, [pay.id])), 'tanpa kesalahan posting');

  const acc = await login('acc@masri-m.local');
  const rec = await acc.get('/accounting/reconciliation?country=ID');
  const mine = rec.items.filter((i: any) => i.contractNo.startsWith('LAMA-'));
  check(mine.length === 2 && mine.every((i: any) => !i.issue), `rekonsiliasi piutang cocok: ${JSON.stringify(mine)}`);
  const lama1 = mine.find((i: any) => i.contractNo === 'LAMA-0001');
  check(lama1.glReceivable === 2_016_000 && lama1.opsOutstanding === 2_016_000, 'piutang GL = sisa angsuran setelah bayar');

  const q = await settlementQuote(a.id);
  check(q.outstanding === 2_016_000 && q.payable <= q.outstanding, 'kutipan pelunasan dipercepat tersedia');
  const s = await recordInstallmentPayment(await user('ksr.pyk@masri-m.local'), a.id, { method: 'cash', settlement: true });
  await syncJournals();
  const after = await q1(`select status from credit_applications where id=$1`, [a.id]);
  const bal = await q1(`select coalesce(sum(debit-credit),0)::float ar from journal_lines where sub_type='credit' and sub_id=$1 and account_code in ('1201','1202')`, [a.id]);
  check(s && after.status === 'paid_off' && Math.abs(bal.ar) < 0.01, `lunas: piutang & margin ditangguhkan nol (${bal.ar})`);
});
