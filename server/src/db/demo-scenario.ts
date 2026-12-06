/**
 * Skenario demo operasional untuk STAGING — "sebulan berjalan" di Cabang Payakumbuh, dijalankan lewat
 * fungsi layanan yang SAMA dengan yang dipanggil API (aturan bisnis, stok, kas & jurnal otomatis ikut berjalan).
 *
 *   Server: docker compose exec -T api node dist/db/demo-scenario.js
 *
 * - Memakai akun uji staging yang SUDAH ADA (*.uji@masri-m.local) — tidak membuat akun/password baru.
 * - Memakai katalog asli (data/katalog-awal-2026-12.ts); beberapa mitra dijadikan pemasok aktif.
 * - Nasabah fiktif bernomor +62 811-0000-xxxx: pesan ke nomor ini SELALU ditahan (lib/demo.ts), walau Fonnte aktif.
 * - Hanya berjalan di lingkungan demo (DEMO_SHOW_OTP / ENABLE_DEV_SIMULATION) dan hanya sekali (berhenti bila sudah ada transaksi).
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, pool } from './client.js';
import { banners, branches, creditApplications, orders, productPrices, products, promoCodes, shipments, suppliers, users } from './schema.js';
import { loadAuthUser, type AuthUser } from '../middleware/auth.js';
import { DEMO_PHONE_PREFIX, demoCodesAllowed } from '../lib/demo.js';
import { approveTransfer, createTransfer, receiveGoods, receiveTransfer, shipTransfer } from '../lib/stock.js';
import { deliver, dispatch, preparePickup, scheduleInternal } from '../lib/shipping.js';
import { checkout, payOrderAtCashier } from '../lib/orders.js';
import { confirmPayment, recordInstallmentPayment } from '../lib/payments.js';
import { createExpense, decideExpense, openShift, openShiftOf, payExpense } from '../lib/finance.js';
import { assignAo, branchReview, hqDecide, payDownPaymentAtCashier, recommend, saveKyc, saveSurvey, signContract, submitApplication } from '../lib/credit.js';
import { createInvoice, payInvoice } from '../lib/payables.js';
import { branchDone, commentTicket, createTicket, escalateTicket, resolveTicket, startTicket } from '../lib/helpdesk.js';
import { createManualJournal, syncJournals, wibDate } from '../lib/accounting.js';

const log = (s: string) => console.log(`• ${s}`);

if (!demoCodesAllowed()) {
  console.error('Skenario demo hanya untuk lingkungan demo/staging (DEMO_SHOW_OTP=true + ALLOW_INSECURE_PRODUCTION=true, atau dev lokal).');
  process.exit(1);
}
const [{ n: done }] = await db.select({ n: sql<number>`(select count(*) from credit_applications) + (select count(*) from orders)` }).from(sql`(select 1) x`);
if (Number(done) > 0) { console.log('Sudah ada transaksi — skenario demo dilewati (hanya dijalankan sekali).'); await pool.end(); process.exit(0); }

// ---------------------------------------------------------------- Pelaku (akun uji staging)
async function staff(email: string): Promise<AuthUser> {
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (!u) throw new Error(`Akun ${email} tidak ada`);
  return (await loadAuthUser(u.id))!;
}
const [cab] = await db.select().from(branches).where(eq(branches.code, 'UJI01')).limit(1);
if (!cab) throw new Error('Cabang UJI01 tidak ada');
// Cabang uji menjadi Cabang Payakumbuh (fokus bisnis Masri-M); kode & akun tidak berubah
await db.update(branches).set({ name: 'Cabang Payakumbuh', city: 'Payakumbuh', address: 'Jl. Sudirman No. 45, Payakumbuh', postalCode: '26211' }).where(eq(branches.id, cab.id));
// Driver uji bertugas di cabang (armada internal hanya oleh driver kantor pengirim / tujuan)
await db.update(users).set({ branchId: cab.id, fullName: 'Rudi (Driver Payakumbuh)' }).where(eq(users.email, 'driver.uji@masri-m.local'));
log('Cabang UJI01 → "Cabang Payakumbuh"; driver uji ditugaskan di cabang');

const gudang = await staff('gudang.uji@masri-m.local'), adminCab = await staff('admincabang.uji@masri-m.local');
const mc = await staff('mc.uji@masri-m.local'), ao = await staff('ao.uji@masri-m.local'), bm = await staff('bm.uji@masri-m.local');
const kasir = await staff('kasir.uji@masri-m.local'), driver = await staff('driver.uji@masri-m.local');
const finance = await staff('finance.uji@masri-m.local'), helpdesk = await staff('helpdesk.uji@masri-m.local'), mkt = await staff('marketing.uji@masri-m.local');

// ---------------------------------------------------------------- Produk & harga
const prodRows = await db.select({ id: products.id, sku: products.sku, price: productPrices.cashPrice }).from(products)
  .innerJoin(productPrices, and(eq(productPrices.productId, products.id), eq(productPrices.countryCode, 'ID')));
const P = Object.fromEntries(prodRows.map((r) => [r.sku, r]));
const pid = (sku: string) => { if (!P[sku]) throw new Error(`Produk ${sku} tidak ada / belum berharga`); return P[sku].id; };
const lines = (m: Record<string, number>) => Object.entries(m).map(([sku, qty]) => ({ productId: pid(sku), qty }));
const withCost = (m: Record<string, number>) => lines(m).map((l) => ({ ...l, unitCost: Math.round(Number(prodRows.find((r) => r.id === l.productId)!.price) * 0.85 / 1000) * 1000 }));

// ---------------------------------------------------------------- 1. Pemasok aktif + penerimaan barang di Gudang Pusat
const SUP: [code: string, terms: number][] = [['W-HN-PDG', 30], ['R-LGAD-TKP', 14], ['R-ERABLUE', 14], ['R-RUPARUPA', 0], ['R-INFSEL-BKT', 30]];
await db.update(suppliers).set({ isActive: true, partnerStatus: 'active' }).where(inArray(suppliers.code, SUP.map((s) => s[0])));
for (const [code, terms] of SUP) await db.update(suppliers).set({ paymentTermsDays: terms }).where(eq(suppliers.code, code));
const sup = Object.fromEntries((await db.select().from(suppliers).where(inArray(suppliers.code, SUP.map((s) => s[0])))).map((s) => [s.code, s]));

const RECEIPTS: [code: string, ref: string, items: Record<string, number>][] = [
  ['W-HN-PDG', 'SJ-HN-1205-031', { 'SAM-WW70T504DTT': 3, 'SHP-LC40SA5100I': 4, 'AQU-AQRDTM268CB': 4, 'AQU-AQW800F': 4, 'PLT-PWM9076G': 6, 'CSM-CRJ3306': 10, 'CSM-16XDC': 15 }],
  ['R-LGAD-TKP', 'INV-LGAD-88412', { 'LG-FB1209S5M': 2, 'LG-FB1208S6W': 3, 'LG-FB1207S6W': 3, 'LG-MS2336GIB': 5 }],
  ['R-ERABLUE', 'ERB-PO-2026-1205', { 'MYK-MCM508': 15, 'MYK-KAW1689RC': 10, 'MYK-WD290PHC': 8, 'MDA-MT100W80': 4 }],
  ['R-RUPARUPA', 'RR-B2B-551902', { 'PHL-HD1172': 12, 'PHL-HR2115': 6 }],
  ['R-INFSEL-BKT', 'INF-BKT-SO-7781', { 'INF-NEOARYANA2S': 3, 'RLK-ESS160': 4, 'SLM-WHITNEY160': 3, 'INF-WILMER2P': 2, 'SLM-LAMIRA4': 2, 'INF-SPENCER-TV': 4, 'INF-TARO-BIRU': 6 }],
];
const grIds: Record<string, string> = {};
for (const [code, ref, items] of RECEIPTS) {
  const gr = await receiveGoods(gudang, { supplierId: sup[code].id, supplierRef: ref, note: 'Stok awal demo', items: withCost(items) });
  grIds[code] = (gr as { receipt?: { id: string }; id?: string }).receipt?.id ?? (gr as { id: string }).id;
}
log(`Gudang Pusat: ${RECEIPTS.length} penerimaan barang dari 5 pemasok (Samsung AC & LG TV 32" sengaja kosong = inden)`);

// ---------------------------------------------------------------- 2. Transfer stok Pusat → Cabang Payakumbuh
const T1 = { 'CSM-CRJ3306': 4, 'MYK-MCM508': 5, 'PHL-HD1172': 4, 'PHL-HR2115': 2, 'CSM-16XDC': 5, 'MYK-KAW1689RC': 3, 'SHP-LC40SA5100I': 2,
  'RLK-ESS160': 2, 'INF-SPENCER-TV': 2, 'SAM-WW70T504DTT': 1, 'PLT-PWM9076G': 2, 'AQU-AQRDTM268CB': 1 };
const t1 = await createTransfer(gudang, { toBranchId: cab.id, note: 'Buffer awal Cabang Payakumbuh', items: lines(T1) });
await shipTransfer(gudang, t1.id, { shipmentRef: 'TRUK BA 8123 PK', items: lines(T1) });
await receiveTransfer(adminCab, t1.id, { note: 'Diterima lengkap, kondisi baik', items: lines(T1) });
const T2 = { 'INF-NEOARYANA2S': 1, 'SLM-LAMIRA4': 1, 'MYK-WD290PHC': 3 };
const t2 = await createTransfer(gudang, { toBranchId: cab.id, note: 'Pajangan furnitur & dispenser', items: lines(T2) });
await shipTransfer(gudang, t2.id, { shipmentRef: 'TRUK BA 8123 PK', items: lines(T2) });
const t3 = await createTransfer(adminCab, { note: 'Permintaan nasabah: mesin cuci LG 8 kg & AQUA', items: lines({ 'LG-FB1208S6W': 1, 'AQU-AQW800F': 2 }) });
void t3;
log('Transfer: 1 diterima cabang, 1 dalam perjalanan, 1 permintaan menunggu persetujuan Manager Cabang');

// ---------------------------------------------------------------- 3. Kasir buka shift
if (!(await openShiftOf(kasir.id))) await openShift(kasir, 500_000);

// ---------------------------------------------------------------- 4. Pembiayaan Murabahah (berbagai tahap)
const phone = (n: number) => `+${DEMO_PHONE_PREFIX}${String(n).padStart(4, '0')}`;
const PEOPLE = [
  { n: 1, name: 'Nur Aisyah', nik: '1376014507900001', occ: 'Guru SD', emp: 'SDN 03 Payakumbuh', inc: 5_500_000, sku: 'SHP-LC40SA5100I', tenor: 12, dp: 20, stage: 'active', pay: true },
  { n: 2, name: 'Zulkifli Rahman', nik: '1376011203850002', occ: 'Pedagang', emp: 'Toko Kelontong Rahman', inc: 8_000_000, sku: 'RLK-ESS160', tenor: 6, dp: 20, stage: 'active' },
  { n: 3, name: 'Hendri Gusman', nik: '1376010908880003', occ: 'Karyawan BUMN', emp: 'PLN UP3 Payakumbuh', inc: 9_500_000, sku: 'SAM-WW70T504DTT', tenor: 12, dp: 15, stage: 'contracted' },
  { n: 4, name: 'Yulia Safitri', nik: '1376015506920004', occ: 'Bidan', emp: 'Puskesmas Ibuh', inc: 6_500_000, sku: 'AQU-AQRDTM268CB', tenor: 12, dp: 10, stage: 'approved' },
  { n: 5, name: 'Andi Saputra', nik: '1376012210870005', occ: 'Wiraswasta', emp: 'Bengkel Andi Motor', inc: 12_000_000, sku: 'LG-FB1209S5M', tenor: 12, dp: 20, stage: 'hq_review' },
  { n: 6, name: 'Dewi Kurnia', nik: '1376016301950006', occ: 'Perawat', emp: 'RSUD Adnaan WD', inc: 5_000_000, sku: 'INF-NEOARYANA2S', tenor: 12, dp: 10, stage: 'branch_review' },
  { n: 7, name: 'Fauzan Hakim', nik: '1376010505930007', occ: 'Petani gambir', emp: '', inc: 4_500_000, sku: 'MDA-MT100W80', tenor: 6, dp: 10, stage: 'assigned' },
  { n: 8, name: 'Rina Oktaviani', nik: '1376014810960008', occ: 'Penjahit', emp: 'Usaha jahit rumahan', inc: 3_500_000, sku: 'PLT-PWM9076G', tenor: 12, dp: 10, stage: 'submitted' },
  { n: 9, name: 'Riko Pratama', nik: '1376011707990009', occ: 'Ojek daring', emp: '', inc: 3_000_000, sku: 'SAM-AR13TYEAEW', tenor: 24, dp: 10, stage: 'rejected' },
] as const;
const ORDER = ['submitted', 'assigned', 'branch_review', 'hq_review', 'approved', 'contracted', 'active', 'rejected'];
const allOk = Object.fromEntries(['ktp', 'selfie', 'kk', 'income_proof', 'address_proof'].map((k) => [k, { ok: true }]));
for (const p of PEOPLE) {
  const { application } = await submitApplication(null, {
    customer: { fullName: p.name, phone: phone(p.n), email: null, nik: p.nik, birthDate: '1990-05-12', city: 'Payakumbuh', address: `Jl. Contoh No. ${p.n}, Payakumbuh`,
      occupation: p.occ, employer: p.emp || null, monthlyIncome: p.inc, maritalStatus: 'married', dependents: 2 },
    branchId: cab.id, productId: pid(p.sku), qty: 1, tenor: p.tenor, dpPct: p.dp, purpose: 'Kebutuhan rumah tangga',
  });
  const id = application.id;
  if (ORDER.indexOf(p.stage) < 1) continue;
  await assignAo(mc, id, ao.id);
  if (p.stage === 'assigned') { await saveKyc(ao, id, { ...allOk, income_proof: { ok: false, note: 'Surat keterangan penghasilan dari wali nagari belum diserahkan' } }); continue; }
  await saveKyc(ao, id, allOk);
  const bad = p.stage === 'rejected';
  await saveSurvey(ao, id, { visitedAt: new Date().toISOString(), addressVerified: true, residenceStatus: bad ? 'rent' : 'own', lengthOfStayYears: bad ? 1 : 7, incomeVerified: !bad,
    verifiedIncome: p.inc, otherObligations: bad ? 1_200_000 : 400_000, characterScore: bad ? 2 : 4, photos: [], notes: bad ? 'Penghasilan harian tidak tetap, kontrak rumah 1 tahun.' : 'Rumah milik sendiri, lingkungan baik, dikenal tetangga & ketua RT.' });
  await recommend(ao, id, bad
    ? { recommendation: 'reject', tenor: p.tenor, dpPct: p.dp, notes: 'Rasio angsuran terhadap penghasilan terlalu tinggi.' }
    : { recommendation: 'approve', tenor: p.tenor, dpPct: p.dp, notes: 'Kapasitas bayar & karakter baik, survei sesuai.' });
  if (p.stage === 'branch_review') continue;
  if (bad) { await branchReview(mc, id, 'reject', 'Sependapat dengan AO.'); continue; }
  await branchReview(mc, id, 'forward', 'Layak, mohon persetujuan Pusat.');
  if (p.stage === 'hq_review') continue;
  await hqDecide(bm, id, { decision: 'approve', notes: 'Disetujui sesuai rekomendasi cabang.' });
  if (p.stage === 'approved') continue;
  await signContract(ao, id, { dpChannel: 'cashier', delivery: { mode: 'pickup', address: '', city: 'Payakumbuh' } });
  await payDownPaymentAtCashier(kasir, id, { method: 'cash' });
  if (p.stage === 'contracted') continue;
  const [sh] = await db.select().from(shipments).where(eq(shipments.sourceId, id)).limit(1);
  const ready = await preparePickup(adminCab, sh.id);
  await deliver(adminCab, sh.id, { podName: p.name, podNote: 'Diambil sendiri di cabang, KTP dicocokkan.', pickupCode: ready.pickupCode });
  if ('pay' in p && p.pay) {
    const [a] = await db.select().from(creditApplications).where(eq(creditApplications.id, id)).limit(1);
    await recordInstallmentPayment(kasir, id, { amount: a.monthly!, method: 'cash', note: 'Angsuran ke-1' });
  }
}
log(`Pembiayaan: ${PEOPLE.length} pengajuan (baru → ditolak → aktif), uang muka & angsuran diterima Kasir`);

// ---------------------------------------------------------------- 5. Order tunai: kasir, armada internal + driver, ambil sendiri
const addr = 'Jl. Tan Malaka No. 12, Payakumbuh';
const o1 = await checkout({ customer: { fullName: 'Siti Rahmah', phone: phone(11) }, branchId: cab.id, items: lines({ 'MYK-MCM508': 1, 'PHL-HD1172': 1 }),
  delivery: { mode: 'pickup', address: '', city: 'Payakumbuh' }, paymentMethod: 'cashier' });
await payOrderAtCashier(kasir, o1.order.id, { method: 'cash' });
const [s1] = await db.select().from(shipments).where(eq(shipments.sourceId, o1.order.id)).limit(1);
const r1 = await preparePickup(adminCab, s1.id);
await deliver(adminCab, s1.id, { podName: 'Siti Rahmah', podNote: 'Diambil sendiri', pickupCode: r1.pickupCode });

const o2 = await checkout({ customer: { fullName: 'Bambang Sutrisno', phone: phone(12) }, branchId: cab.id, items: lines({ 'PLT-PWM9076G': 1 }),
  delivery: { mode: 'internal', address: addr, city: 'Payakumbuh' }, paymentMethod: 'va' });
await confirmPayment(o2.payment!.paymentNo, null, 'DEMO-VA');
const [s2] = await db.select().from(shipments).where(eq(shipments.sourceId, o2.order.id)).limit(1);
await scheduleInternal(adminCab, s2.id, { driverId: driver.id, date: wibDate(), slot: 'pagi', vehicleRef: 'BA 9123 PK' });
await dispatch(driver, s2.id);
await deliver(driver, s2.id, { podName: 'Bambang Sutrisno', podNote: 'Diterima di rumah, barang dicek bersama.' });

const o3 = await checkout({ customer: { fullName: 'Lisa Marlina', phone: phone(13) }, branchId: cab.id, items: lines({ 'INF-SPENCER-TV': 1, 'CSM-16XDC': 1 }),
  delivery: { mode: 'internal', address: 'Jl. Ahmad Yani No. 7, Payakumbuh', city: 'Payakumbuh' }, paymentMethod: 'va' });
await confirmPayment(o3.payment!.paymentNo, null, 'DEMO-VA');
const [s3] = await db.select().from(shipments).where(eq(shipments.sourceId, o3.order.id)).limit(1);
const besok = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
await scheduleInternal(adminCab, s3.id, { driverId: driver.id, date: besok, slot: 'siang', vehicleRef: 'BA 9123 PK' });

await checkout({ customer: { fullName: 'Edi Kurniawan', phone: phone(14) }, branchId: cab.id, items: lines({ 'PHL-HR2115': 1 }),
  delivery: { mode: 'pickup', address: '', city: 'Payakumbuh' }, paymentMethod: 'cashier' });
log('Order tunai: 4 (diambil sendiri, diantar driver dgn bukti terima, terjadwal besok, menunggu bayar di kasir)');

// ---------------------------------------------------------------- 6. Biaya operasional cabang
const today = wibDate();
if (!(await openShiftOf(adminCab.id))) await openShift(adminCab, 1_000_000);
const e1 = await createExpense(adminCab, { category: 'transport', description: 'BBM armada antar barang minggu ini', vendor: 'SPBU Ibuh', amount: 350_000, expenseDate: today, method: 'cash', receiptRef: 'NOTA-0457' });
await decideExpense(mc, e1.expense.id, 'approve', null);
await payExpense(adminCab, e1.expense.id, null);
await createExpense(adminCab, { category: 'utilities', description: 'Listrik & internet toko Desember', vendor: 'PLN / IndiHome', amount: 1_250_000, expenseDate: today, method: 'transfer' });
const e3 = await createExpense(adminCab, { category: 'casual_labor', description: 'Bongkar muat kiriman truk dari Pusat', vendor: 'Tenaga harian (3 orang)', amount: 300_000, expenseDate: today, method: 'cash' });
await decideExpense(mc, e3.expense.id, 'approve', 'Sesuai kiriman TRUK BA 8123 PK');
log('Biaya cabang: 3 (dibayar, menunggu Manager Cabang, disetujui belum dibayar)');

// ---------------------------------------------------------------- 7. Helpdesk
const cust = async (n: number) => (await db.execute<{ id: string }>(sql`select id from customers where phone like ${'%' + phone(n).slice(-8)}`)).rows[0]?.id ?? null;
let t = await createTicket(helpdesk, { subject: 'Jadwal antar rak TV & kipas', description: 'Nasabah minta diantar sore hari karena pagi bekerja.', category: 'delivery', priority: 'normal', channel: 'whatsapp', customerId: await cust(13), branchId: cab.id, orderRef: o3.order.orderNo });
t = await startTicket(helpdesk, t); t = await escalateTicket(helpdesk, t, cab.id, 'Mohon sesuaikan slot pengantaran ke sore.');
await commentTicket(adminCab, t, 'Sudah dikonfirmasi ke nasabah, diantar besok siang menjelang sore.');
let t2h = await createTicket(helpdesk, { subject: 'Cara bayar angsuran lewat dompet', description: 'Nasabah menanyakan cara bayar angsuran dari dompet Masri-M.', category: 'payment', priority: 'low', channel: 'phone', customerId: await cust(1), branchId: cab.id });
t2h = await startTicket(helpdesk, t2h); await resolveTicket(helpdesk, t2h, 'Dijelaskan langkah isi saldo & bayar angsuran dengan PIN transaksi.');
let t3h = await createTicket(helpdesk, { subject: 'Status pengajuan pembiayaan', description: 'Nasabah menanyakan pengajuan sofa yang sedang ditinjau.', category: 'credit', priority: 'normal', channel: 'web', customerId: await cust(6), branchId: cab.id });
t3h = await startTicket(helpdesk, t3h); t3h = await escalateTicket(helpdesk, t3h, cab.id, 'Mohon kabari nasabah perkiraan keputusan.');
await branchDone(adminCab, t3h, 'Nasabah dikabari: menunggu keputusan Manager Cabang, estimasi 2 hari kerja.');
log('Helpdesk: 3 tiket (dieskalasi ke cabang, selesai, menunggu konfirmasi)');

// ---------------------------------------------------------------- 8. Hutang pemasok & akuntansi
const due = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);
const invs: Record<string, { id: string; total?: number; amount?: number }> = {};
for (const [code, ref] of RECEIPTS.map((r) => [r[0], r[1]] as const)) {
  const r = await createInvoice(finance, { supplierId: sup[code].id, receiptId: grIds[code], supplierInvoiceNo: `F-${ref}`, invoiceDate: today, dueDate: due(SUP.find((s) => s[0] === code)![1] || 1), tax: 0 });
  invs[code] = (r as { invoice?: { id: string; total: number } }).invoice ?? (r as { id: string; total: number });
}
const ruparupa = invs['R-RUPARUPA'] as { id: string; total: number };
await payInvoice(finance, ruparupa.id, { amount: Number(ruparupa.total), method: 'transfer', bankRef: 'BSI-TRF-120501' });
await syncJournals();
await createManualJournal(finance, { date: today, memo: 'Setoran modal awal pemegang saham', lines: [
  { accountCode: '1102', branchId: (await db.select().from(branches).where(eq(branches.type, 'head_office')).limit(1))[0].id, debit: 1_000_000_000, credit: 0 },
  { accountCode: '3101', branchId: (await db.select().from(branches).where(eq(branches.type, 'head_office')).limit(1))[0].id, debit: 0, credit: 1_000_000_000 }] });
const hoId = (await db.select().from(branches).where(eq(branches.type, 'head_office')).limit(1))[0].id;
await createManualJournal(finance, { date: today, memo: 'Dropping kas operasional Cabang Payakumbuh', lines: [
  { accountCode: '1101', branchId: cab.id, debit: 5_000_000, credit: 0 }, { accountCode: '1102', branchId: hoId, debit: 0, credit: 5_000_000 }] });
await syncJournals();
log('Hutang pemasok: 5 faktur (1 lunas); jurnal otomatis + modal awal & dropping kas cabang');

// ---------------------------------------------------------------- 9. Marketing: kode promo & banner beranda
const start = new Date(Date.now() - 86400_000), end = new Date(Date.now() + 45 * 86400_000);
await db.insert(promoCodes).values([
  { code: 'HEMAT10', countryCode: 'ID', name: 'Hemat 10% belanja tunai', description: 'Potongan 10% maks. Rp300.000 untuk belanja tunai min. Rp1.000.000', type: 'percent', value: 10, maxDiscount: 300_000, minPurchase: 1_000_000, appliesTo: 'cash', quota: 100, perCustomer: 1, startsAt: start, endsAt: end, createdBy: mkt.id },
  { code: 'CICIL250', countryCode: 'ID', name: 'Potongan Rp250.000 pembiayaan', description: 'Potongan harga barang Rp250.000 untuk cicilan min. Rp3.000.000', type: 'amount', value: 250_000, minPurchase: 3_000_000, appliesTo: 'credit', quota: 50, perCustomer: 1, startsAt: start, endsAt: end, createdBy: mkt.id },
]).onConflictDoNothing();
const [{ nb }] = await db.select({ nb: sql<number>`count(*)::int` }).from(banners);
if (nb === 0) await db.insert(banners).values([
  { countryCode: 'ID', title: { id: 'Hemat 10% belanja tunai', ms: 'Jimat 10% belian tunai', en: 'Save 10% on cash purchases' }, subtitle: { id: 'Kipas, rice cooker, setrika & lainnya — pakai kode HEMAT10 saat checkout.', ms: 'Guna kod HEMAT10 semasa checkout.', en: 'Use code HEMAT10 at checkout.' }, theme: 'emerald', linkType: 'promo', linkValue: 'HEMAT10', sortOrder: 0, startsAt: start, endsAt: end, createdBy: mkt.id },
  { countryCode: 'ID', title: { id: 'Cicilan syariah tanpa bunga', ms: 'Ansuran patuh syariah tanpa faedah', en: 'Sharia installments, no interest' }, subtitle: { id: 'Akad Murabahah, margin tetap sejak awal. Potongan Rp250.000 dengan kode CICIL250.', ms: 'Akad murabahah, margin tetap.', en: 'Murabahah contract, fixed margin.' }, theme: 'gold', linkType: 'promo', linkValue: 'CICIL250', sortOrder: 1, startsAt: start, endsAt: end, createdBy: mkt.id },
]);
log('Marketing: kode promo HEMAT10 & CICIL250 + 2 banner beranda');

const [{ no }] = await db.select({ no: sql<number>`count(*)::int` }).from(orders);
console.log(`\nSkenario demo selesai: ${no} order, ${PEOPLE.length} pengajuan pembiayaan. Nasabah demo: ${phone(1)} … ${phone(14)} (kode OTP tampil di layar, tidak dikirim).`);
await pool.end();
