/**
 * Saldo awal dari sistem manual: kas & bank, stok, hutang pemasok, piutang lain-lain.
 * (Piutang Murabahah = kontrak berjalan -> lib/migration.ts.)
 *
 * Setiap saldo dicatat lewat dokumen yang sama dengan transaksi biasa agar proses lanjutannya berjalan normal:
 *   - Kas/bank      : jurnal `opening_cash`   Dr 1101/1102           Cr 3901
 *   - Stok          : penerimaan barang SA-…   Dr 1301 (per mutasi)   Cr 3901   -> harga pokok rata-rata, penjualan, transfer
 *   - Hutang pemasok: faktur pemasok AP-…      Dr 3901                Cr 2101   -> dibayar di menu Hutang Pemasok
 *   - Piutang lain  : jurnal `opening_ar`     Dr 1203 klaim pemasok / 1209 piutang lain-lain   Cr 3901
 * Lawan semua saldo = 3901 Saldo Awal Migrasi; setelah neraca pembuka cocok, Bookkeeping menolkannya ke Modal / Laba Ditahan.
 *
 * Pratinjau dulu (tidak menyimpan), komit semua-atau-tidak, aman diulang (saldo yang sudah diimpor dilewati).
 */
import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { bankAccounts, branches, goodsReceiptItems, goodsReceipts, journalEntries, productPrices, products, stockLevels, stockMovements, supplierInvoices, suppliers } from '../db/schema.js';
import { ACC, ensureCoa, writeEntry, type Line } from './accounting.js';
import { parseAmount, parseCsv, parseDate } from './bankrec.js';
import { HttpError } from './http.js';
import { apNo } from './payables.js';
import { CURRENCY, localDate } from './region.js';
import { applyMovement, nextDocNo, type Tx } from './stock.js';

export const OPENING_KINDS = ['cash', 'stock', 'payable', 'receivable'] as const;
export type OpeningKind = typeof OPENING_KINDS[number];
type Col = [key: string, required: boolean, help: string];

export const OPENING_COLUMNS: Record<OpeningKind, Col[]> = {
  cash: [
    ['kode_cabang', true, 'Kode kantor pemilik kas / rekening, mis. HO atau PYK01'],
    ['jenis', true, 'kas = uang tunai di brankas/laci kantor; bank = rekening bank'],
    ['nama_bank', false, 'Untuk jenis bank, mis. BSI'],
    ['no_rekening', false, 'Untuk jenis bank — dicocokkan dengan rekening di menu Rekonsiliasi Bank'],
    ['saldo', true, 'Saldo per tanggal saldo (sesuai hitung fisik kas / rekening koran)'],
    ['keterangan', false, 'Catatan'],
  ],
  stock: [
    ['kode_cabang', true, 'Lokasi stok: HO (Gudang Pusat) atau kode cabang'],
    ['sku', true, 'SKU produk di katalog Masri-M (produk draft boleh)'],
    ['jumlah', true, 'Jumlah unit hasil stock opname per tanggal saldo'],
    ['harga_pokok', true, 'Harga beli / harga pokok per unit (dasar HPP rata-rata)'],
    ['keterangan', false, 'Catatan'],
  ],
  payable: [
    ['kode_pemasok', true, 'Kode pemasok di Masri-M; bila belum ada, isi nama_pemasok agar dibuat otomatis'],
    ['nama_pemasok', false, 'Wajib bila kode pemasok belum terdaftar'],
    ['kode_cabang', true, 'Kantor yang berhutang (umumnya HO)'],
    ['no_faktur', true, 'Nomor faktur / nota dari pemasok'],
    ['tanggal_faktur', true, 'Tanggal faktur (DD/MM/YYYY)'],
    ['jatuh_tempo', false, 'Kosong = tanggal faktur + termin pemasok'],
    ['sisa_hutang', true, 'Sisa yang BELUM dibayar per tanggal saldo'],
    ['nilai_faktur', false, 'Nilai faktur asli (informasi)'],
    ['keterangan', false, 'Catatan'],
  ],
  receivable: [
    ['kode_cabang', true, 'Kantor pemilik piutang'],
    ['jenis', true, 'klaim_pemasok = klaim barang rusak/retur ke pemasok; lain = piutang karyawan, uang muka, titipan, dll.'],
    ['kode_pemasok', false, 'Wajib untuk klaim_pemasok'],
    ['pihak', true, 'Nama pihak yang berhutang kepada Masri-M'],
    ['no_dokumen', true, 'Nomor bukti / dokumen di sistem lama (unik per kantor)'],
    ['tanggal', false, 'Tanggal dokumen'],
    ['saldo', true, 'Sisa piutang per tanggal saldo'],
    ['keterangan', false, 'Catatan'],
  ],
};
export const OPENING_TITLE: Record<OpeningKind, string> = { cash: 'Kas & Bank', stock: 'Stok', payable: 'Hutang Pemasok', receivable: 'Piutang Lain-lain' };

const EXAMPLES: Record<OpeningKind, string[][]> = {
  cash: [['HO', 'bank', 'BSI', '7123456789', '125.400.000', 'Rekening operasional'], ['PYK01', 'kas', '', '', '3.250.000', 'Brankas cabang']],
  stock: [['HO', 'LG-32LR600BPSB', '6', '2.150.000', ''], ['PYK01', 'MYK-MCM508', '10', '215.000', 'Hasil opname 30/12']],
  payable: [['D-SKM-PDG', '', 'HO', 'INV/SKM/2025/0912', '28/11/2025', '28/12/2025', '18.600.000', '24.600.000', 'Sudah dicicil 6 jt'],
    ['P-BARU', 'CV Contoh Elektronik', 'HO', 'F-00451', '05/12/2025', '', '4.750.000', '', '']],
  receivable: [['PYK01', 'lain', '', 'Andi (karyawan)', 'KB-2025-031', '01/10/2025', '1.500.000', 'Pinjaman karyawan, potong gaji'],
    ['HO', 'klaim_pemasok', 'D-SKM-PDG', 'PT Sarana Kencana Mulya', 'RTR-2025-007', '20/11/2025', '2.300.000', 'TV pecah, diganti nota kredit']],
};

export interface OpeningRow {
  line: number; key: string; label: string; branchCode: string; currency: string; amount: number;
  status: 'ok' | 'error' | 'exists' | 'skip'; errors: string[]; warnings: string[];
}
export interface MigrationUser { id: string; fullName: string; roleCode: string }

interface Item { p: OpeningRow; apply?: (tx: Tx, ctx: Ctx) => Promise<string | null> }
interface Ctx {
  cutoverDate: string; actor: MigrationUser; branchList: (typeof branches.$inferSelect)[];
  seen: Set<string>; newSuppliers: Map<string, string>; stockReceipts: Map<string, { id: string; grNo: string }>;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const h = (...parts: string[]) => createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 32);
const noon = (ymd: string, country: string) => new Date(`${ymd}T12:00:00${country === 'ID' ? '+07:00' : '+08:00'}`);
const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

async function journalExists(tx: Tx | typeof db, sourceType: string, sourceId: string) {
  const [e] = await tx.select({ id: journalEntries.id }).from(journalEntries).where(and(eq(journalEntries.sourceType, sourceType), eq(journalEntries.sourceId, sourceId))).limit(1);
  return !!e;
}

/** Periksa satu baris: kembalikan pratinjau + fungsi simpan. */
async function checkRow(kind: OpeningKind, cell: (k: string) => string, line: number, ctx: Ctx, tx: Tx | typeof db): Promise<Item> {
  const errors: string[] = [], warnings: string[] = [];
  const amountOf = (k: string, label: string, allowNegative = false) => {
    const raw = cell(k);
    if (!raw) { errors.push(`${label} wajib diisi`); return 0; }
    const v = parseAmount(raw);
    if (!v) { errors.push(`${label} "${raw}" bukan angka yang valid`); return 0; }
    if (v.value < 0 && !allowNegative) { errors.push(`${label} tidak boleh negatif`); return 0; }
    return v.value;
  };
  const dateOf = (k: string, label: string, required: boolean) => {
    const raw = cell(k);
    if (!raw) { if (required) errors.push(`${label} wajib diisi`); return null; }
    const d = parseDate(raw, 'dmy');
    if (!d) errors.push(`${label} "${raw}" bukan tanggal yang valid (DD/MM/YYYY)`);
    else if (d > ctx.cutoverDate) errors.push(`${label} setelah tanggal saldo ${ctx.cutoverDate}`);
    return d;
  };
  const branch = ctx.branchList.find((b) => b.code.toUpperCase() === cell('kode_cabang').toUpperCase());
  if (!cell('kode_cabang')) errors.push('Kode cabang wajib diisi');
  else if (!branch) errors.push(`Kode kantor "${cell('kode_cabang')}" tidak ditemukan`);
  else if (!branch.isActive) errors.push(`Kantor ${branch.code} nonaktif`);
  const country = branch?.countryCode ?? 'ID';
  const currency = CURRENCY[country] ?? 'IDR';
  const base = { line, branchCode: branch?.code ?? cell('kode_cabang'), currency };
  const once = (key: string, what: string) => { if (ctx.seen.has(key)) errors.push(`${what} ganda di file ini`); ctx.seen.add(key); };
  const finish = (p: Omit<OpeningRow, 'status' | 'errors' | 'warnings' | keyof typeof base>, exists: boolean, apply: Item['apply']): Item => {
    const status: OpeningRow['status'] = exists ? 'exists' : errors.length ? 'error' : Math.abs(p.amount) < 0.005 ? 'skip' : 'ok';
    if (status === 'skip') warnings.push('Saldo 0 — dilewati');
    return { p: { ...base, ...p, status, errors: exists ? [] : errors, warnings }, apply: status === 'ok' ? apply : undefined };
  };

  // ------------------------------------------------------------------ kas & bank
  if (kind === 'cash') {
    const jenis = norm(cell('jenis'));
    if (!['kas', 'bank'].includes(jenis)) errors.push('Jenis harus "kas" atau "bank"');
    const account = jenis === 'bank' ? ACC.BANK : ACC.CASH;
    const bankName = cell('nama_bank'), accNo = cell('no_rekening').replace(/[\s.-]/g, '');
    if (jenis === 'bank' && !accNo) errors.push('No. rekening wajib untuk jenis bank');
    const amount = amountOf('saldo', 'Saldo', true);
    if (amount < 0) warnings.push(jenis === 'kas' ? 'Saldo kas negatif — periksa kembali' : 'Saldo bank negatif (cerukan) — periksa kembali');
    if (jenis === 'bank' && accNo && branch) {
      const [ba] = await tx.select().from(bankAccounts).where(eq(bankAccounts.accountNo, accNo)).limit(1);
      if (!ba) warnings.push('Rekening belum terdaftar di menu Rekonsiliasi Bank — daftarkan agar mutasi bisa dicocokkan');
      else if (ba.branchId !== branch.id) errors.push(`Rekening ${accNo} terdaftar untuk kantor lain`);
    }
    const sourceId = `cash:${h(branch?.id ?? '', account, accNo)}`;
    once(sourceId, jenis === 'bank' ? `Rekening ${accNo}` : `Kas ${base.branchCode}`);
    const exists = await journalExists(tx, 'opening_cash', sourceId);
    const label = jenis === 'bank' ? `Bank ${bankName} ${accNo}`.replace(/\s+/g, ' ') : 'Kas kantor';
    return finish({ key: jenis === 'bank' ? accNo : `KAS-${base.branchCode}`, label, amount }, exists, async (t, c) => {
      const e = await writeEntry(t, {
        date: c.cutoverDate, sourceType: 'opening_cash', sourceId, sourceNo: jenis === 'bank' ? accNo.slice(0, 32) : `KAS-${branch!.code}`, createdBy: c.actor.id,
        memo: `Saldo awal ${label} per ${c.cutoverDate}${cell('keterangan') ? ` — ${cell('keterangan')}` : ''}`,
        lines: [{ account, branchId: branch!.id, debit: amount, memo: label }, { account: ACC.OPENING, branchId: branch!.id, credit: amount, memo: 'Saldo awal migrasi' }],
      });
      return e?.entryNo ?? null;
    });
  }

  // ------------------------------------------------------------------ stok
  if (kind === 'stock') {
    const sku = cell('sku');
    const [prod] = sku ? await tx.select({ id: products.id, name: products.name, status: products.status }).from(products).where(eq(products.sku, sku)).limit(1) : [];
    if (!sku) errors.push('SKU wajib diisi');
    else if (!prod) errors.push(`SKU "${sku}" tidak ada di katalog — tambahkan produknya dulu (System Admin → Produk)`);
    const qtyRaw = cell('jumlah');
    const qty = Number(qtyRaw.replace(/\./g, ''));
    if (!qtyRaw) errors.push('Jumlah wajib diisi');
    else if (!Number.isInteger(qty) || qty < 0) errors.push('Jumlah harus bilangan bulat ≥ 0');
    const cost = amountOf('harga_pokok', 'Harga pokok');
    if (cost === 0 && !errors.length) errors.push('Harga pokok harus lebih dari 0');
    once(`stock:${branch?.id}:${prod?.id ?? sku}`, `SKU ${sku} di ${base.branchCode}`);
    let exists = false;
    if (prod && branch) {
      const [mv] = await tx.select({ id: stockMovements.id }).from(stockMovements)
        .where(and(eq(stockMovements.productId, prod.id), eq(stockMovements.branchId, branch.id), eq(stockMovements.refType, 'opening'))).limit(1);
      exists = !!mv;
      const [lvl] = await tx.select({ onHand: stockLevels.onHand }).from(stockLevels).where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, branch.id))).limit(1);
      if (!exists && lvl && lvl.onHand > 0) warnings.push(`Sudah ada stok ${lvl.onHand} unit di sistem — saldo awal MENAMBAH stok itu`);
      const [price] = await tx.select({ v: productPrices.cashPrice }).from(productPrices).where(and(eq(productPrices.productId, prod.id), eq(productPrices.countryCode, country))).limit(1);
      if (price && cost > price.v) warnings.push(`Harga pokok di atas harga jual (${price.v.toLocaleString('id-ID')})`);
      if (prod.status !== 'active') warnings.push('Produk belum aktif di katalog');
    }
    const amount = r2(qty * cost);
    return finish({ key: sku, label: `${prod?.name ?? sku} · ${qty} × ${cost.toLocaleString('id-ID')}`, amount }, exists, async (t, c) => {
      const b = branch!;
      let gr = c.stockReceipts.get(b.id);
      if (!gr) {
        const grNo = (await nextDocNo(t, 'GR')).replace(/^GR-/, 'SA-');
        const [row] = await t.insert(goodsReceipts).values({
          grNo, branchId: b.id, supplierName: 'Saldo awal migrasi', supplierRef: `Stok per ${c.cutoverDate}`, createdBy: c.actor.id,
          note: 'Saldo awal dari sistem manual — bukan pembelian, tidak difakturkan', createdAt: noon(c.cutoverDate, b.countryCode),
        }).returning({ id: goodsReceipts.id, grNo: goodsReceipts.grNo });
        gr = row; c.stockReceipts.set(b.id, gr);
      }
      await t.insert(goodsReceiptItems).values({ receiptId: gr.id, productId: prod!.id, qty, unitCost: cost });
      await applyMovement(t, { productId: prod!.id, branchId: b.id, type: 'receipt', qty, refType: 'opening', refId: gr.id, refNo: gr.grNo, note: 'Saldo awal migrasi', actorId: c.actor.id });
      const [mv] = await t.update(stockMovements).set({ createdAt: noon(c.cutoverDate, b.countryCode) })
        .where(and(eq(stockMovements.refId, gr.id), eq(stockMovements.productId, prod!.id), eq(stockMovements.refType, 'opening'))).returning({ id: stockMovements.id });
      // Dijurnal langsung (bukan Dr Persediaan / Cr Hutang seperti penerimaan pembelian)
      const e = await writeEntry(t, {
        date: c.cutoverDate, sourceType: 'stock', sourceId: String(mv.id), sourceNo: gr.grNo, createdBy: c.actor.id, meta: { unitCost: cost, productId: prod!.id, opening: true },
        memo: `Saldo awal stok ${sku} (${qty} unit × ${cost.toLocaleString('id-ID')})`,
        lines: [{ account: ACC.INVENTORY, branchId: b.id, debit: amount }, { account: ACC.OPENING, branchId: b.id, credit: amount, memo: 'Saldo awal migrasi' }],
      });
      return e?.entryNo ?? null;
    });
  }

  // ------------------------------------------------------------------ hutang pemasok
  if (kind === 'payable') {
    const code = cell('kode_pemasok').toUpperCase(), name = cell('nama_pemasok');
    let [sup] = code ? await tx.select().from(suppliers).where(eq(suppliers.code, code)).limit(1) : [];
    if (!code) errors.push('Kode pemasok wajib diisi');
    else if (code.length > 24 || !/^[A-Z0-9][A-Z0-9\-_.]*$/.test(code)) errors.push('Kode pemasok maks. 24 karakter: huruf, angka, - _ .');
    else if (!sup && !name && !ctx.newSuppliers.has(code)) errors.push(`Pemasok "${code}" belum terdaftar — isi nama_pemasok agar dibuat otomatis`);
    else if (!sup) warnings.push(`Pemasok baru "${name || ctx.newSuppliers.get(code)}" akan dibuat (lengkapi rekening & termin di menu Pemasok)`);
    if (!sup && name && code) ctx.newSuppliers.set(code, name);
    if (sup && branch && sup.countryCode !== branch.countryCode) errors.push(`Pemasok ${code} terdaftar untuk negara lain`);
    const invNo = cell('no_faktur');
    if (!invNo) errors.push('No. faktur wajib diisi'); else if (invNo.length > 64) errors.push('No. faktur maks. 64 karakter');
    const invDate = dateOf('tanggal_faktur', 'Tanggal faktur', true);
    const due = cell('jatuh_tempo') ? parseDate(cell('jatuh_tempo'), 'dmy') : null;
    if (cell('jatuh_tempo') && !due) errors.push(`Jatuh tempo "${cell('jatuh_tempo')}" bukan tanggal yang valid`);
    if (due && invDate && due < invDate) errors.push('Jatuh tempo sebelum tanggal faktur');
    const amount = amountOf('sisa_hutang', 'Sisa hutang');
    const original = cell('nilai_faktur') ? parseAmount(cell('nilai_faktur'))?.value ?? null : null;
    if (original != null && amount - original > 0.009) errors.push('Sisa hutang melebihi nilai faktur');
    once(`ap:${code}:${invNo.toUpperCase()}`, `Faktur ${invNo} pemasok ${code}`);
    let exists = false;
    if (sup && invNo) {
      const [inv] = await tx.select({ id: supplierInvoices.id }).from(supplierInvoices).where(and(eq(supplierInvoices.supplierId, sup.id), eq(supplierInvoices.supplierInvoiceNo, invNo))).limit(1);
      exists = !!inv;
    }
    return finish({ key: invNo, label: `${sup?.name ?? (name || code)} · ${invNo}${due ? ` · jatuh tempo ${due}` : ''}`, amount }, exists, async (t, c) => {
      const b = branch!;
      [sup] = await t.select().from(suppliers).where(eq(suppliers.code, code)).limit(1);
      if (!sup) {
        [sup] = await t.insert(suppliers).values({
          code, name: c.newSuppliers.get(code) ?? name, countryCode: b.countryCode, partnerStatus: 'active', isActive: true,
          notes: `Dibuat dari impor saldo awal hutang per ${c.cutoverDate}`,
        }).returning();
      }
      const dueDate = due ?? new Date(Date.parse(invDate!) + sup.paymentTermsDays * 86400_000).toISOString().slice(0, 10);
      const [inv] = await t.insert(supplierInvoices).values({
        invoiceNo: await apNo(t, 'AP'), supplierId: sup.id, supplierInvoiceNo: invNo, branchId: b.id, receiptId: null, invoiceDate: invDate!, dueDate,
        currency: CURRENCY[b.countryCode] ?? 'IDR', receiptValue: 0, subtotal: amount, tax: 0, total: amount, createdBy: c.actor.id, createdAt: noon(c.cutoverDate, b.countryCode),
        note: `Saldo awal migrasi per ${c.cutoverDate}${original != null ? ` (nilai faktur asli ${original.toLocaleString('id-ID')})` : ''}${cell('keterangan') ? ` — ${cell('keterangan')}` : ''}`,
      }).returning();
      // Dijurnal langsung: lawan hutang adalah saldo awal, bukan persediaan
      const e = await writeEntry(t, {
        date: c.cutoverDate, sourceType: 'ap_invoice', sourceId: inv.id, sourceNo: inv.invoiceNo, createdBy: c.actor.id, meta: { opening: true },
        memo: `Saldo awal hutang ${sup.name} faktur ${invNo}`,
        lines: [{ account: ACC.OPENING, branchId: b.id, debit: amount, memo: 'Saldo awal migrasi' }, { account: ACC.AP, branchId: b.id, credit: amount, subType: 'supplier', subId: sup.id }],
      });
      return e?.entryNo ?? null;
    });
  }

  // ------------------------------------------------------------------ piutang lain-lain
  const jenis = norm(cell('jenis'));
  if (['murabahah', 'cicilan', 'kontrak'].includes(jenis)) errors.push('Piutang Murabahah / cicilan diimpor lewat menu Migrasi Kontrak (per akad), bukan di sini');
  else if (!['klaim_pemasok', 'lain'].includes(jenis)) errors.push('Jenis harus "klaim_pemasok" atau "lain"');
  const account = jenis === 'klaim_pemasok' ? ACC.SUPPLIER_CLAIM : ACC.OTHER_AR;
  let supplierId: string | null = null;
  if (jenis === 'klaim_pemasok') {
    const code = cell('kode_pemasok').toUpperCase();
    const [sup] = code ? await tx.select().from(suppliers).where(eq(suppliers.code, code)).limit(1) : [];
    if (!sup) errors.push(code ? `Pemasok "${code}" tidak ditemukan` : 'Kode pemasok wajib untuk klaim_pemasok');
    supplierId = sup?.id ?? null;
  }
  const party = cell('pihak'), docNo = cell('no_dokumen');
  if (!party) errors.push('Pihak wajib diisi');
  if (!docNo) errors.push('No. dokumen wajib diisi');
  const docDate = dateOf('tanggal', 'Tanggal', false);
  const amount = amountOf('saldo', 'Saldo');
  const sourceId = `ar:${h(branch?.id ?? '', docNo.toUpperCase())}`;
  once(sourceId, `Dokumen ${docNo} di ${base.branchCode}`);
  const exists = await journalExists(tx, 'opening_ar', sourceId);
  return finish({ key: docNo, label: `${jenis === 'klaim_pemasok' ? 'Klaim pemasok' : 'Piutang lain'} · ${party}`, amount }, exists, async (t, c) => {
    const lines: Line[] = [
      { account, branchId: branch!.id, debit: amount, memo: `${party} — ${docNo}${docDate ? ` (${docDate})` : ''}`, ...(supplierId ? { subType: 'supplier', subId: supplierId } : {}) },
      { account: ACC.OPENING, branchId: branch!.id, credit: amount, memo: 'Saldo awal migrasi' },
    ];
    const e = await writeEntry(t, {
      date: c.cutoverDate, sourceType: 'opening_ar', sourceId, sourceNo: docNo.slice(0, 32), createdBy: c.actor.id, meta: { party, docNo, docDate, kind: jenis },
      memo: `Saldo awal ${jenis === 'klaim_pemasok' ? 'klaim pemasok' : 'piutang lain-lain'}: ${party} (${docNo})${cell('keterangan') ? ` — ${cell('keterangan')}` : ''}`, lines,
    });
    return e?.entryNo ?? null;
  });
}

async function parseAll(kind: OpeningKind, text: string, ctx: Ctx, tx: Tx | typeof db) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new HttpError(400, 'File kosong — baris pertama judul kolom, baris berikutnya satu saldo per baris');
  const cols = OPENING_COLUMNS[kind];
  const idx: Record<string, number> = {};
  rows[0].forEach((head, i) => { const k = norm(head); if (cols.some(([c]) => c === k)) idx[k] = i; });
  const missing = cols.filter(([k, req]) => req && idx[k] == null).map(([k]) => k);
  if (missing.length) throw new HttpError(400, `Kolom wajib tidak ada: ${missing.join(', ')}. Gunakan templat ${OPENING_TITLE[kind]}.`);
  const items: Item[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cell = (k: string) => (idx[k] == null ? '' : (rows[r][idx[k]] ?? '').trim());
    items.push(await checkRow(kind, cell, r + 1, ctx, tx));
  }
  return items;
}

function summarize(kind: OpeningKind, cutoverDate: string, items: Item[]) {
  const rows = items.map((i) => i.p);
  const total = rows.filter((r) => r.status === 'ok').reduce<Record<string, number>>((m, r) => ({ ...m, [r.currency]: r2((m[r.currency] ?? 0) + r.amount) }), {});
  return {
    kind, title: OPENING_TITLE[kind], cutoverDate, rows,
    summary: { total: rows.length, ok: rows.filter((r) => r.status === 'ok').length, errors: rows.filter((r) => r.status === 'error').length,
      exists: rows.filter((r) => r.status === 'exists').length, skipped: rows.filter((r) => r.status === 'skip').length, amount: total },
  };
}

/** Pratinjau (commit=false) atau impor (commit=true; ditolak bila ada baris salah). */
export async function importOpening(kind: OpeningKind, text: string, opts: { cutoverDate?: string; commit: boolean; actor: MigrationUser }) {
  if (!OPENING_KINDS.includes(kind)) throw new HttpError(404, 'Jenis saldo awal tidak dikenal');
  const cutoverDate = opts.cutoverDate ?? localDate('ID');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoverDate)) throw new HttpError(400, 'Tanggal saldo harus YYYY-MM-DD');
  const mkCtx = async (tx: Tx | typeof db): Promise<Ctx> => ({ cutoverDate, actor: opts.actor, branchList: await tx.select().from(branches), seen: new Set(), newSuppliers: new Map(), stockReceipts: new Map() });
  if (!opts.commit) {
    const items = await parseAll(kind, text, await mkCtx(db), db);
    return { ...summarize(kind, cutoverDate, items), committed: false, imported: [] as { line: number; key: string; journalNo: string | null }[] };
  }
  await ensureCoa();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('migration:opening'))`);
    const ctx = await mkCtx(tx);
    const items = await parseAll(kind, text, ctx, tx);
    const s = summarize(kind, cutoverDate, items);
    if (s.summary.errors) throw new HttpError(400, `${s.summary.errors} baris masih bermasalah — perbaiki file lalu periksa ulang. Tidak ada data yang disimpan.`);
    const imported: { line: number; key: string; journalNo: string | null }[] = [];
    for (const it of items) if (it.apply) imported.push({ line: it.p.line, key: it.p.key, journalNo: await it.apply(tx, ctx) });
    return { ...s, committed: true, imported };
  });
}

export function openingTemplateCsv(kind: OpeningKind) {
  const head = OPENING_COLUMNS[kind].map(([k]) => k).join(';');
  return `﻿${[head, ...EXAMPLES[kind].map((r) => r.join(';'))].join('\r\n')}\r\n`;
}

/** Neraca pembuka: saldo yang sudah masuk lewat migrasi + sisa akun 3901 yang harus dinolkan. */
export async function openingStatus(country: string) {
  const { rows } = await db.execute<{ source_type: string; n: string; v: string }>(sql`
    select e.source_type, count(distinct e.id)::text n, sum(l.credit - l.debit)::text v
    from journal_lines l join journal_entries e on e.id = l.entry_id join branches b on b.id = l.branch_id
    where l.account_code = ${ACC.OPENING} and b.country_code = ${country}
    group by e.source_type`);
  const label: Record<string, string> = { opening_cash: 'Kas & bank', stock: 'Stok', ap_invoice: 'Hutang pemasok', opening_ar: 'Piutang lain-lain', migration: 'Kontrak Murabahah (bersih)', manual: 'Jurnal manual (penutupan 3901)', reversal: 'Jurnal pembalik' };
  const parts = rows.map((r) => ({ sourceType: r.source_type, label: label[r.source_type] ?? r.source_type, entries: Number(r.n), amount: r2(Number(r.v)) }))
    .sort((a, b) => Object.keys(label).indexOf(a.sourceType) - Object.keys(label).indexOf(b.sourceType));
  return { country, currency: CURRENCY[country] ?? 'IDR', parts, balance: r2(parts.reduce((s, p) => s + p.amount, 0)) };
}
