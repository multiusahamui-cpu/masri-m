/**
 * Migrasi kontrak Murabahah yang SEDANG BERJALAN dari sistem manual (Excel / buku) ke Masri-M.
 *
 * Satu baris CSV = satu akad. Setiap akad yang diimpor:
 *   - nasabah dicocokkan (NIK, lalu No. HP) atau dibuat baru;
 *   - pembiayaan berstatus `active` (channel `migration`) — barang sudah diserahkan di sistem lama, TANPA mutasi stok;
 *   - jadwal angsuran lengkap dibuat ulang; angsuran yang sudah dibayar (total_dibayar) dialokasikan dari yang tertua;
 *   - tunggakan per tanggal saldo diberi catatan ta'zir "dibebaskan" (sudah ditangani di sistem lama) agar tidak
 *     dikenakan ta'zir otomatis ulang; angsuran yang jatuh tempo SETELAH tanggal saldo diproses normal;
 *   - satu jurnal saldo awal (sumber `migration`, event `murabahah`):
 *       Dr 1201 Piutang Murabahah          sisa angsuran
 *       Cr 1202 Margin Ditangguhkan        sisa margin (proporsional: sisa angsuran × margin / total angsuran)
 *       Cr 3901 Saldo Awal Migrasi         selisihnya (nilai bersih piutang di buku lama)
 *     Jurnal ini membawa `meta.ratio` sehingga angsuran berikutnya di kasir otomatis mengakui margin seperti akad biasa.
 *
 * Aman diulang: akad yang nomor kontraknya sudah ada dilewati. Komit hanya bila SEMUA baris valid (semua-atau-tidak-sama-sekali).
 */
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { branches, creditApplications, creditEvents, customers, installments, productCategories, products, tazirCharges, users } from '../db/schema.js';
import { ACC, ensureCoa, writeEntry } from './accounting.js';
import { parseAmount, parseCsv, parseDate } from './bankrec.js';
import { HttpError } from './http.js';
import { CURRENCY, e164, localDate, phoneMatch, validPhoneFor } from './region.js';
import type { Tx } from './stock.js';

export const MIGRATION_SKU = 'MIGRASI-BARANG';
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Kolom templat (urutan & penjelasan juga dipakai untuk unduhan templat). */
export const CONTRACT_COLUMNS: [key: string, required: boolean, help: string][] = [
  ['no_kontrak', true, 'Nomor akad di sistem lama (maks. 24 karakter, unik) — tetap dipakai di Masri-M'],
  ['kode_cabang', true, 'Kode cabang Masri-M yang melayani, mis. PYK01'],
  ['nama_nasabah', true, 'Nama lengkap sesuai KTP'],
  ['no_hp', true, 'No. HP/WhatsApp aktif — dipakai nasabah untuk login Akun Saya'],
  ['nik', false, 'NIK KTP 16 digit (sangat disarankan, untuk mencocokkan nasabah)'],
  ['alamat', false, 'Alamat sesuai KTP'],
  ['kota', false, 'Kota / kabupaten'],
  ['email', false, 'Email nasabah'],
  ['sku_produk', false, 'SKU produk di katalog Masri-M; kosongkan bila barang tidak ada di katalog'],
  ['nama_barang', true, 'Nama barang sesuai akad, mis. Kulkas Sharp 2 pintu SJ-195'],
  ['jumlah', false, 'Jumlah unit (default 1)'],
  ['tanggal_akad', true, 'Tanggal akad ditandatangani (DD/MM/YYYY atau YYYY-MM-DD)'],
  ['harga_tunai', true, 'Harga tunai barang saat akad (harga perolehan pokok pembiayaan + uang muka)'],
  ['uang_muka', true, 'Uang muka yang dibayar saat akad (0 bila tanpa uang muka)'],
  ['tenor', true, 'Jumlah bulan angsuran'],
  ['angsuran', true, 'Angsuran per bulan'],
  ['total_angsuran', false, 'Total yang dicicil (harga jual setelah uang muka). Kosong = angsuran × tenor'],
  ['jatuh_tempo_pertama', true, 'Tanggal jatuh tempo angsuran ke-1; berikutnya tiap bulan pada tanggal yang sama'],
  ['total_dibayar', true, 'Total angsuran yang SUDAH dibayar s.d. tanggal saldo (tanpa uang muka & ta\'zir)'],
  ['tanggal_bayar_terakhir', false, 'Tanggal pembayaran angsuran terakhir'],
  ['email_ao', false, 'Email akun AO Masri-M yang menangani penagihan'],
  ['catatan', false, 'Catatan bebas (disimpan di riwayat akad)'],
];

export interface PreviewRow {
  line: number; contractNo: string; customer: string; phone: string; branchCode: string; item: string;
  status: 'ok' | 'error' | 'exists' | 'paid_off';
  errors: string[]; warnings: string[];
  customerMatch: string | null;   // nomor nasabah yang sudah ada, null = nasabah baru
  currency: string; cashPrice: number; downPayment: number; total: number; margin: number; tenor: number; monthly: number;
  paid: number; outstanding: number; deferredMargin: number; paidCount: number; overdueCount: number; overdueAmount: number; nextDue: string | null;
}
export interface Preview { cutoverDate: string; rows: PreviewRow[]; summary: { total: number; ok: number; errors: number; exists: number; paidOff: number; outstanding: Record<string, number>; deferredMargin: Record<string, number>; newCustomers: number } }

interface Parsed {
  p: PreviewRow;
  branch?: typeof branches.$inferSelect; productId?: string | null; aoId?: string | null; customerId?: string | null;
  phoneE: string; nik: string | null; address: string; city: string; email: string | null; qty: number;
  contractDate: string; firstDue: string; lastPaid: string | null; note: string; schedule: { seq: number; dueDate: string; amount: number; paid: number }[];
}

/** Tambah bulan pada tanggal YYYY-MM-DD; tanggal 29–31 menyesuaikan akhir bulan. */
export function addMonthsYmd(ymd: string, m: number) {
  const [y, mo, d] = ymd.split('-').map(Number);
  const first = new Date(Date.UTC(y, mo - 1 + m, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}
const atLocalNoon = (ymd: string, country: string) => new Date(`${ymd}T12:00:00${country === 'ID' ? '+07:00' : '+08:00'}`);

function headerIndex(header: string[]) {
  const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const idx: Record<string, number> = {};
  header.forEach((h, i) => { const k = norm(h); if (CONTRACT_COLUMNS.some(([c]) => c === k)) idx[k] = i; });
  return idx;
}

/** Baca & periksa seluruh file tanpa mengubah data. */
async function parseAndCheck(text: string, cutoverDate: string, tx: Tx | typeof db = db): Promise<Parsed[]> {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new HttpError(400, 'File kosong — baris pertama judul kolom, baris berikutnya satu akad per baris');
  const idx = headerIndex(rows[0]);
  const missing = CONTRACT_COLUMNS.filter(([k, req]) => req && idx[k] == null).map(([k]) => k);
  if (missing.length) throw new HttpError(400, `Kolom wajib tidak ada: ${missing.join(', ')}. Gunakan templat dari menu Migrasi Kontrak.`);

  const branchList = await tx.select().from(branches);
  const seen = new Set<string>();
  const out: Parsed[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cell = (k: string) => (idx[k] == null ? '' : (rows[r][idx[k]] ?? '').trim());
    const errors: string[] = [], warnings: string[] = [];
    const num = (k: string, label: string, required = true) => {
      const raw = cell(k);
      if (!raw) { if (required) errors.push(`${label} wajib diisi`); return null; }
      const v = parseAmount(raw, undefined);
      if (!v || v.value < 0) { errors.push(`${label} "${raw}" bukan angka yang valid`); return null; }
      return v.value;
    };
    const date = (k: string, label: string, required = true) => {
      const raw = cell(k);
      if (!raw) { if (required) errors.push(`${label} wajib diisi`); return null; }
      const d = parseDate(raw, 'dmy');
      if (!d) errors.push(`${label} "${raw}" bukan tanggal yang valid (DD/MM/YYYY)`);
      return d;
    };

    const contractNo = cell('no_kontrak');
    if (!contractNo) errors.push('No. kontrak wajib diisi');
    else if (contractNo.length > 24 || !/^[A-Za-z0-9][A-Za-z0-9\-/._]*$/.test(contractNo)) errors.push('No. kontrak maks. 24 karakter: huruf, angka, - / . _');
    else if (seen.has(contractNo.toUpperCase())) errors.push('No. kontrak ganda di file ini');
    seen.add(contractNo.toUpperCase());

    const branch = branchList.find((b) => b.code.toUpperCase() === cell('kode_cabang').toUpperCase());
    if (!branch) errors.push(`Kode cabang "${cell('kode_cabang')}" tidak ditemukan`);
    else if (branch.type !== 'branch' || !branch.isActive) errors.push(`${branch.code} bukan cabang aktif`);
    const country = branch?.countryCode ?? 'ID';
    const currency = CURRENCY[country] ?? 'IDR';

    const fullName = cell('nama_nasabah');
    if (!fullName) errors.push('Nama nasabah wajib diisi');
    const phoneE = e164(cell('no_hp'), country);
    if (!cell('no_hp')) errors.push('No. HP wajib diisi (identitas login nasabah)');
    else if (!validPhoneFor(phoneE, country)) errors.push(`No. HP "${cell('no_hp')}" tidak valid untuk negara cabang`);
    const nik = cell('nik').replace(/\s/g, '') || null;
    if (nik && !/^[A-Za-z0-9-]{6,32}$/.test(nik)) errors.push('NIK tidak valid');
    else if (nik && country === 'ID' && !/^\d{16}$/.test(nik)) warnings.push('NIK bukan 16 digit — periksa kembali');
    if (!nik) warnings.push('NIK kosong — nasabah dicocokkan hanya dengan No. HP');
    const email = cell('email') || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Email tidak valid');

    const item = cell('nama_barang');
    if (!item) errors.push('Nama barang wajib diisi');
    const qtyRaw = cell('jumlah');
    const qty = qtyRaw ? Number(qtyRaw) : 1;
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) errors.push('Jumlah unit harus bilangan bulat 1–100');

    let productId: string | null = null;
    const sku = cell('sku_produk');
    if (sku) {
      const [p] = await tx.select({ id: products.id }).from(products).where(eq(products.sku, sku)).limit(1);
      if (!p) errors.push(`SKU "${sku}" tidak ada di katalog — kosongkan bila barang tidak ada di katalog`);
      productId = p?.id ?? null;
    }

    const contractDate = date('tanggal_akad', 'Tanggal akad');
    const firstDue = date('jatuh_tempo_pertama', 'Jatuh tempo pertama');
    const lastPaid = date('tanggal_bayar_terakhir', 'Tanggal bayar terakhir', false);
    const cashPrice = num('harga_tunai', 'Harga tunai');
    const dp = num('uang_muka', 'Uang muka');
    const monthly = num('angsuran', 'Angsuran');
    const paid = num('total_dibayar', 'Total dibayar');
    const tenorRaw = cell('tenor');
    const tenor = Number(tenorRaw);
    if (!tenorRaw) errors.push('Tenor wajib diisi');
    else if (!Number.isInteger(tenor) || tenor < 1 || tenor > 120) errors.push('Tenor harus bilangan bulat 1–120 bulan');
    let total = num('total_angsuran', 'Total angsuran', false);
    if (total == null && monthly != null && Number.isInteger(tenor)) total = r2(monthly * tenor);

    if (contractDate && contractDate > cutoverDate) errors.push(`Tanggal akad setelah tanggal saldo ${cutoverDate}`);
    if (contractDate && firstDue && firstDue <= contractDate) errors.push('Jatuh tempo pertama harus setelah tanggal akad');
    if (lastPaid && lastPaid > cutoverDate) errors.push(`Tanggal bayar terakhir setelah tanggal saldo ${cutoverDate}`);
    if (cashPrice != null && cashPrice <= 0) errors.push('Harga tunai harus lebih dari 0');
    if (cashPrice != null && dp != null && dp >= cashPrice) errors.push('Uang muka harus lebih kecil dari harga tunai');
    if (monthly != null && monthly <= 0) errors.push('Angsuran harus lebih dari 0');

    let margin = 0;
    const schedule: Parsed['schedule'] = [];
    if (total != null && monthly != null && monthly > 0 && Number.isInteger(tenor) && tenor >= 1 && tenor <= 120) {
      if (total - monthly * tenor > 0.009) errors.push(`Total angsuran ${total} melebihi angsuran × tenor (${r2(monthly * tenor)})`);
      else if (total - monthly * (tenor - 1) < 0.009) errors.push(`Total angsuran ${total} terlalu kecil untuk ${tenor} kali angsuran ${monthly}`);
      if (cashPrice != null && dp != null) {
        margin = r2(total - (cashPrice - dp));
        if (margin < 0) errors.push(`Total angsuran lebih kecil dari pokok pembiayaan (harga tunai − uang muka = ${r2(cashPrice - dp)}) — periksa angka`);
        else if (cashPrice - dp > 0 && margin / (cashPrice - dp) > 2) warnings.push(`Margin ${Math.round((margin / (cashPrice - dp)) * 100)}% dari pokok — periksa kembali`);
      }
      if (firstDue) {
        let left = paid ?? 0;
        for (let i = 0; i < tenor; i++) {
          const amount = i === tenor - 1 ? r2(total - monthly * (tenor - 1)) : monthly;
          const pay = r2(Math.min(amount, Math.max(0, left)));
          left = r2(left - pay);
          schedule.push({ seq: i + 1, dueDate: addMonthsYmd(firstDue, i), amount, paid: pay });
        }
      }
    }
    if (paid != null && total != null && paid - total > 0.009) errors.push(`Total dibayar ${paid} melebihi total angsuran ${total}`);
    if (paid != null && paid > 0 && !lastPaid) warnings.push('Tanggal bayar terakhir kosong — dicatat pada tanggal saldo');

    // Nasabah: NIK dulu, lalu No. HP (sama seperti pengajuan di cabang)
    let customerId: string | null = null, customerMatch: string | null = null;
    if (branch && phoneE && validPhoneFor(phoneE, country)) {
      let [c] = nik ? await tx.select().from(customers).where(eq(customers.nik, nik)).limit(1) : [];
      const [byPhone] = await tx.select().from(customers).where(phoneMatch(customers.phone, phoneE, country)).limit(1);
      if (c && byPhone && c.id !== byPhone.id) errors.push(`NIK milik ${c.customerNo} tetapi No. HP milik ${byPhone.customerNo} — rapikan data nasabah dulu`);
      else if (!c && byPhone && nik && byPhone.nik && byPhone.nik !== nik) errors.push(`No. HP sudah dipakai nasabah ${byPhone.customerNo} dengan NIK berbeda`);
      c = c ?? byPhone;
      if (c) {
        customerId = c.id; customerMatch = c.customerNo;
        if (c.phone && c.phone.replace(/\D/g, '') !== phoneE) warnings.push(`No. HP di file berbeda dengan data ${c.customerNo} — No. HP di sistem tetap dipakai`);
        if (c.fullName.trim().toLowerCase() !== fullName.toLowerCase()) warnings.push(`Nama di sistem "${c.fullName}" — data nasabah tidak diubah`);
      }
    }

    let aoId: string | null = null;
    const aoEmail = cell('email_ao').toLowerCase();
    if (aoEmail) {
      const [ao] = await tx.select({ id: users.id, branchId: users.branchId, role: users.roleCode, status: users.status }).from(users).where(eq(users.email, aoEmail)).limit(1);
      if (!ao || ao.role !== 'ao' || ao.status !== 'active') errors.push(`AO "${aoEmail}" tidak ditemukan / bukan AO aktif`);
      else if (branch && ao.branchId !== branch.id) errors.push(`AO "${aoEmail}" bukan staf cabang ${branch.code}`);
      else aoId = ao.id;
    }

    let status: PreviewRow['status'] = errors.length ? 'error' : 'ok';
    if (contractNo) {
      const [ex] = await tx.select({ id: creditApplications.id }).from(creditApplications).where(sql`upper(${creditApplications.contractNo}) = ${contractNo.toUpperCase()}`).limit(1);
      if (ex) { status = 'exists'; errors.length = 0; }
    }
    if (status === 'ok' && paid != null && total != null && total - paid < 0.009) status = 'paid_off';

    const outstanding = total != null && paid != null ? r2(Math.max(0, total - paid)) : 0;
    const unpaid = schedule.filter((s) => s.amount - s.paid > 0.009);
    const overdue = unpaid.filter((s) => s.dueDate < cutoverDate);
    const deferredMargin = total ? r2(outstanding * margin / total) : 0;
    if (overdue.length && status === 'ok') warnings.push(`${overdue.length} angsuran menunggak per ${cutoverDate} — ta'zir lama tidak dikenakan ulang`);
    out.push({
      p: {
        line: r + 1, contractNo, customer: fullName, phone: phoneE ? `+${phoneE}` : '', branchCode: branch?.code ?? cell('kode_cabang'), item, status, errors, warnings, customerMatch,
        currency, cashPrice: cashPrice ?? 0, downPayment: dp ?? 0, total: total ?? 0, margin, tenor: Number.isInteger(tenor) ? tenor : 0, monthly: monthly ?? 0,
        paid: paid ?? 0, outstanding, deferredMargin, paidCount: schedule.filter((s) => s.amount - s.paid <= 0.009).length,
        overdueCount: overdue.length, overdueAmount: r2(overdue.reduce((s, x) => s + x.amount - x.paid, 0)), nextDue: unpaid[0]?.dueDate ?? null,
      },
      branch, productId, aoId, customerId, phoneE, nik, address: cell('alamat'), city: cell('kota'), email, qty,
      contractDate: contractDate ?? '', firstDue: firstDue ?? '', lastPaid, note: cell('catatan'), schedule,
    });
  }
  return out;
}

function summarize(cutoverDate: string, parsed: Parsed[]): Preview {
  const rows = parsed.map((x) => x.p);
  const sumBy = (f: (r: PreviewRow) => number) => rows.filter((r) => r.status === 'ok').reduce<Record<string, number>>((m, r) => ({ ...m, [r.currency]: r2((m[r.currency] ?? 0) + f(r)) }), {});
  const newPhones = new Set(rows.filter((r) => r.status === 'ok' && !r.customerMatch).map((r) => r.phone));
  return {
    cutoverDate, rows,
    summary: {
      total: rows.length, ok: rows.filter((r) => r.status === 'ok').length, errors: rows.filter((r) => r.status === 'error').length,
      exists: rows.filter((r) => r.status === 'exists').length, paidOff: rows.filter((r) => r.status === 'paid_off').length,
      outstanding: sumBy((r) => r.outstanding), deferredMargin: sumBy((r) => r.deferredMargin), newCustomers: newPhones.size,
    },
  };
}

/** Produk penampung untuk barang yang tidak ada di katalog (tidak tampil di toko). */
async function migrationProduct(tx: Tx) {
  const [ex] = await tx.select({ id: products.id }).from(products).where(eq(products.sku, MIGRATION_SKU)).limit(1);
  if (ex) return ex.id;
  let [cat] = await tx.select({ id: productCategories.id }).from(productCategories).where(eq(productCategories.code, 'MIGRASI')).limit(1);
  if (!cat) [cat] = await tx.insert(productCategories).values({ code: 'MIGRASI', name: 'Barang Kontrak Migrasi', group: 'electronics', sortOrder: 999, isActive: false }).returning({ id: productCategories.id });
  const [p] = await tx.insert(products).values({
    sku: MIGRATION_SKU, name: 'Barang kontrak lama (lihat nama barang di akad)', categoryId: cat.id, status: 'inactive',
    description: 'Produk penampung untuk akad yang dimigrasi dari sistem manual. Nama barang sebenarnya tercatat di keterangan akad.',
  }).returning({ id: products.id });
  return p.id;
}

export interface MigrationActor { id: string; fullName: string; roleCode: string }

/**
 * Pratinjau (commit=false) atau impor (commit=true). Komit ditolak bila masih ada baris bermasalah.
 * cutoverDate = tanggal saldo awal (umumnya sehari sebelum go-live); default hari ini.
 */
export async function importContracts(text: string, opts: { cutoverDate?: string; commit: boolean; actor: MigrationActor | null }) {
  const cutoverDate = opts.cutoverDate ?? localDate('ID');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoverDate)) throw new HttpError(400, 'Tanggal saldo harus YYYY-MM-DD');
  if (!opts.commit) return { ...summarize(cutoverDate, await parseAndCheck(text, cutoverDate)), committed: false, imported: [] as { contractNo: string; appNo: string; customerNo: string; journalNo: string | null }[] };

  await ensureCoa();
  return db.transaction(async (tx) => {
    // Satu impor pada satu waktu (mencegah akad ganda bila tombol ditekan dua kali)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('migration:contracts'))`);
    const parsed = await parseAndCheck(text, cutoverDate, tx);
    const preview = summarize(cutoverDate, parsed);
    if (preview.summary.errors) throw new HttpError(400, `${preview.summary.errors} baris masih bermasalah — perbaiki file lalu periksa ulang. Tidak ada data yang disimpan.`);
    const imported: { contractNo: string; appNo: string; customerNo: string; journalNo: string | null }[] = [];
    let fallbackProduct: string | null = null;
    for (const x of parsed) {
      if (x.p.status !== 'ok') continue;
      const b = x.branch!;
      const country = b.countryCode;
      // Nasabah: pakai yang ada (cocok NIK / No. HP — termasuk yang baru dibuat oleh baris sebelumnya di file ini)
      let [cust] = x.nik ? await tx.select().from(customers).where(eq(customers.nik, x.nik)).limit(1) : [];
      if (!cust) [cust] = await tx.select().from(customers).where(phoneMatch(customers.phone, x.phoneE, country)).limit(1);
      if (!cust) {
        const { rows: [{ seq }] } = await tx.execute<{ seq: string }>(sql`select nextval('customer_no_seq')::text as seq`);
        [cust] = await tx.insert(customers).values({
          customerNo: `C${b.code}-${seq.padStart(6, '0')}`, fullName: x.p.customer, phone: `+${x.phoneE}`, email: x.email, nik: x.nik,
          address: x.address, city: x.city, branchId: b.id, kycStatus: 'submitted', createdAt: atLocalNoon(x.contractDate, country),
        }).returning();
      } else if (!cust.nik && x.nik) {
        [cust] = await tx.update(customers).set({ nik: x.nik }).where(eq(customers.id, cust.id)).returning();
      }

      const productId = x.productId ?? (fallbackProduct ??= await migrationProduct(tx));
      const { rows: [{ seq }] } = await tx.execute<{ seq: string }>(sql`select nextval('credit_doc_seq')::text as seq`);
      const ym = cutoverDate.slice(2, 4) + cutoverDate.slice(5, 7);
      const appNo = `MIG-${ym}-${seq.padStart(5, '0')}`;
      const p = x.p;
      const financed = r2(p.cashPrice - p.downPayment);
      const dpPct = r2((p.downPayment / p.cashPrice) * 100);
      const signed = atLocalNoon(x.contractDate, country);
      const [a] = await tx.insert(creditApplications).values({
        appNo, status: 'active', channel: 'migration', customerId: cust.id, branchId: b.id, productId, qty: x.qty, currency: p.currency,
        cashPrice: p.cashPrice, listPrice: p.cashPrice, requestedTenor: p.tenor, requestedDpPct: dpPct, purpose: `Barang: ${p.item}`,
        aoId: x.aoId, assignedAt: x.aoId ? new Date() : null,
        tenor: p.tenor, dpPct, downPayment: p.downPayment, financed, marginPct: financed > 0 ? r2((p.margin / financed) * 100) : 0, marginAmount: p.margin,
        salePrice: p.total, monthly: p.monthly, fulfillBranchId: b.id,
        contractNo: p.contractNo, contractSignedAt: signed, dpPaidAmount: p.downPayment, dpPaidAt: signed, dpMethod: 'migration', shippingFee: 0,
        handoverAt: signed, handoverMethod: 'migration', handoverNote: `Barang diserahkan di sistem lama: ${p.item}`,
        decidedAt: signed, createdAt: signed,
      }).returning();

      const paidAt = atLocalNoon(x.lastPaid ?? cutoverDate, country);
      const inst = await tx.insert(installments).values(x.schedule.map((s) => ({
        applicationId: a.id, seq: s.seq, dueDate: s.dueDate, amount: s.amount, paidAmount: s.paid,
        status: (s.paid >= s.amount - 0.009 ? 'paid' : s.paid > 0 ? 'partial' : 'scheduled') as 'paid' | 'partial' | 'scheduled',
        paidAt: s.paid > 0 ? paidAt : null,
      }))).returning({ id: installments.id, dueDate: installments.dueDate, status: installments.status });
      // Tunggakan sebelum tanggal saldo sudah ditangani di sistem lama -> tidak dikenakan ta'zir otomatis ulang
      const oldArrears = inst.filter((i) => i.status !== 'paid' && i.dueDate < cutoverDate);
      if (oldArrears.length) {
        await tx.insert(tazirCharges).values(oldArrears.map((i) => ({
          applicationId: a.id, installmentId: i.id, branchId: b.id, amount: 0, assessedOn: cutoverDate, status: 'waived',
          waivedBy: opts.actor?.id ?? null, waiveReason: `Tunggakan sebelum migrasi (${cutoverDate}) — ta'zir mengikuti catatan sistem lama`,
        })));
      }

      const meta = { creditId: a.id, migrated: true, ratio: p.total > 0 ? p.margin / p.total : 0, margin: p.deferredMargin, cost: r2(p.outstanding - p.deferredMargin), cutoverDate };
      const sub = { subType: 'credit', subId: a.id };
      const je = await writeEntry(tx, {
        date: cutoverDate, sourceType: 'migration', sourceId: a.id, event: 'murabahah', sourceNo: p.contractNo, createdBy: opts.actor?.id ?? null, meta,
        memo: `Saldo awal akad ${p.contractNo} (migrasi): sisa angsuran ${p.outstanding.toLocaleString('id-ID')}, margin ditangguhkan ${p.deferredMargin.toLocaleString('id-ID')}`,
        lines: [
          { account: ACC.AR_MURABAHAH, branchId: b.id, debit: p.outstanding, memo: 'Sisa angsuran', ...sub },
          { account: ACC.DEFERRED_MARGIN, branchId: b.id, credit: p.deferredMargin, memo: 'Sisa margin belum diakui', ...sub },
          { account: ACC.OPENING, branchId: b.id, credit: r2(p.outstanding - p.deferredMargin), memo: 'Nilai bersih piutang buku lama' },
        ],
      });

      await tx.insert(creditEvents).values({
        applicationId: a.id, type: 'migrated', actorId: opts.actor?.id ?? null, actorName: opts.actor?.fullName ?? 'Migrasi data', actorRole: opts.actor?.roleCode ?? 'system',
        toStatus: 'active', message: `Dimigrasi dari sistem manual per ${cutoverDate}: ${p.item}; akad ${x.contractDate}, ${p.paidCount}/${p.tenor} angsuran lunas, sisa ${p.outstanding.toLocaleString('id-ID')}${x.note ? `. Catatan: ${x.note}` : ''}`,
      });
      imported.push({ contractNo: p.contractNo, appNo, customerNo: cust.customerNo, journalNo: je?.entryNo ?? null });
    }
    return { ...preview, committed: true, imported };
  });
}

/** Templat CSV (pemisah titik koma — langsung terbuka rapi di Excel versi Indonesia). */
export function contractTemplateCsv() {
  const head = CONTRACT_COLUMNS.map(([k]) => k).join(';');
  const ex1 = ['AKD-2025-0142', 'PYK01', 'Siti Rahmawati', '081266001234', '1376014505880002', 'Jl. Soekarno-Hatta No. 12', 'Payakumbuh', '', '', 'Kulkas Sharp 2 pintu SJ-195', '1', '15/03/2025', '4.200.000', '840.000', '24', '182.000', '', '15/04/2025', '2.548.000', '15/05/2026', '', 'Contoh baris — hapus sebelum impor'];
  const ex2 = ['AKD-2025-0187', 'PYK01', 'Bambang Saputra', '081374005678', '', 'Jorong Koto Baru', 'Kab. Lima Puluh Kota', '', '', 'Sofa 3 dudukan', '1', '02/06/2025', '3.150.000', '450.000', '18', '183.000', '3.294.000', '02/07/2025', '1.830.000', '', '', 'Contoh baris — hapus sebelum impor'];
  return `﻿${[head, ex1.join(';'), ex2.join(';')].join('\r\n')}\r\n`;
}

/** Penjelasan kolom (untuk dokumentasi & tampilan). */
export const contractColumnHelp = () => CONTRACT_COLUMNS.map(([key, required, help]) => ({ key, required, help }));

