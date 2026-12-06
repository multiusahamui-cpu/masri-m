/**
 * Konsinyasi: barang titipan pemasok dijual Masri-M; dibayar ke pemasok hanya yang terjual, sisanya boleh diretur.
 *
 * Kepemilikan dihitung per produk per negara (unit fisik tidak dibedakan):
 *   titipan terbuka = Σ(qty_in − qty_sold − qty_returned) lot milik pemasok
 *   stok fisik      = Σ on_hand semua lokasi + barang dalam perjalanan transfer
 *   milik Masri-M   = stok fisik − titipan terbuka
 *
 *   terima titipan : stok fisik bertambah, TIDAK dijurnal (bukan persediaan Masri-M)
 *   stok keluar    : bila milik sendiri tidak cukup lagi (jual, hilang, rusak), unit titipan dibeli dari pemasok
 *                    (FIFO lot tertua): Dr 1301 Persediaan · Cr 2102 Hutang Konsinyasi Belum Ditagih.
 *                    Parameter stock.consignment_sell_first = titipan dipakai lebih dulu untuk penjualan tunai.
 *   akad Murabahah : saat akad berlaku (uang muka lunas) unit titipan yang diperlukan dibeli lebih dulu,
 *                    sehingga barang sudah milik Masri-M sebelum diserahkan.
 *   retur          : unit titipan yang belum terjual dikembalikan ke pemasok (tidak dijurnal).
 *   tagihan        : Bookkeeping membuat faktur pemasok dari unit yang sudah dibeli: Dr 2102 · Cr 2101 -> dibayar seperti biasa.
 */
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import {
  branches, consignmentLots, consignmentReturns, consignmentSales, products, suppliers, supplierInvoices, type CreditApplication,
} from '../db/schema.js';
import { ACC, ensureCoa, wibDate, writeEntry, type Line } from './accounting.js';
import { getConfig } from './config.js';
import { HttpError } from './http.js';
import { apNo } from './payables.js';
import { CURRENCY } from './region.js';
import { applyMovement, assertCanOperate, nextDocNo, type Tx } from './stock.js';
import type { AuthUser } from '../middleware/auth.js';

const r2 = (v: number) => Math.round(v * 100) / 100;

async function countryOf(tx: Tx | typeof db, branchId: string) {
  const [b] = await tx.select({ c: branches.countryCode }).from(branches).where(eq(branches.id, branchId)).limit(1);
  return b?.c ?? 'ID';
}

/** Titipan terbuka & stok fisik (termasuk dalam perjalanan) satu produk di satu negara. */
export async function consignmentPosition(tx: Tx | typeof db, productId: string, country: string) {
  const { rows: [r] } = await tx.execute<{ open: number; physical: number }>(sql`
    select
      coalesce((select sum(l.qty_in - l.qty_sold - l.qty_returned) from consignment_lots l where l.product_id = ${productId} and l.country_code = ${country}), 0)::int open,
      (coalesce((select sum(s.on_hand) from stock_levels s join branches b on b.id = s.branch_id where s.product_id = ${productId} and b.country_code = ${country}), 0)
       + coalesce((select sum(i.qty_shipped) from stock_transfer_items i join stock_transfers t on t.id = i.transfer_id join branches b on b.id = t.from_branch_id
                   where i.product_id = ${productId} and t.status = 'shipped' and b.country_code = ${country}), 0))::int physical`);
  return { open: Number(r.open), physical: Number(r.physical), owned: Number(r.physical) - Number(r.open) };
}

/** Beli unit titipan dari pemasok (FIFO lot tertua). Dipanggil di dalam transaksi stok / akad. */
async function buyFromConsignor(tx: Tx, p: { productId: string; country: string; branchId: string; qty: number; reason: 'sale' | 'credit' | 'loss'; refType?: string | null; refId?: string | null; refNo?: string | null }) {
  const lots = await tx.select().from(consignmentLots)
    .where(and(eq(consignmentLots.productId, p.productId), eq(consignmentLots.countryCode, p.country), sql`${consignmentLots.qtyIn} - ${consignmentLots.qtySold} - ${consignmentLots.qtyReturned} > 0`))
    .orderBy(asc(consignmentLots.receivedAt), asc(consignmentLots.lotNo)).for('update');
  let need = p.qty;
  await ensureCoa();
  for (const lot of lots) {
    if (need <= 0) break;
    const take = Math.min(need, lot.qtyIn - lot.qtySold - lot.qtyReturned);
    need -= take;
    await tx.update(consignmentLots).set({ qtySold: lot.qtySold + take }).where(eq(consignmentLots.id, lot.id));
    const amount = r2(take * lot.unitCost);
    const [sale] = await tx.insert(consignmentSales).values({
      lotId: lot.id, supplierId: lot.supplierId, productId: p.productId, branchId: p.branchId, qty: take, unitCost: lot.unitCost, amount,
      reason: p.reason, refType: p.refType ?? null, refId: p.refId ?? null, refNo: p.refNo ?? null,
    }).returning();
    const [prod] = await tx.select({ sku: products.sku }).from(products).where(eq(products.id, p.productId)).limit(1);
    const why = p.reason === 'credit' ? 'dipakai akad' : p.reason === 'loss' ? 'hilang / rusak / selisih' : 'terjual';
    await writeEntry(tx, {
      date: wibDate(), sourceType: 'consignment', sourceId: sale.id, sourceNo: lot.lotNo, meta: { lotId: lot.id, productId: p.productId, qty: take, unitCost: lot.unitCost },
      memo: `Beli barang konsinyasi ${lot.lotNo} ${prod?.sku ?? ''} ${take} × ${lot.unitCost.toLocaleString('id-ID')} (${why}${p.refNo ? ` ${p.refNo}` : ''})`,
      lines: [
        { account: ACC.INVENTORY, branchId: p.branchId, debit: amount, memo: 'Barang titipan menjadi milik Masri-M' },
        { account: ACC.CONSIGN_AP, branchId: lot.branchId, credit: amount, subType: 'supplier', subId: lot.supplierId },
      ],
    });
  }
  return p.qty - need;
}

/** Dipanggil applyMovement setiap stok fisik berkurang (bukan retur titipan / transfer keluar). */
export async function onStockOut(tx: Tx, m: { productId: string; branchId: string; qty: number; type: string; refType?: string | null; refId?: string | null; refNo?: string | null }) {
  if (m.qty >= 0 || m.type === 'transfer_out' || m.refType === 'consignment_return') return;
  const country = await countryOf(tx, m.branchId);
  const pos = await consignmentPosition(tx, m.productId, country);
  if (pos.open <= 0) return;
  const out = -m.qty;
  let need = Math.max(0, -pos.owned);                     // milik sendiri sudah habis -> unit titipan yang keluar
  if (m.type === 'sale_out' && m.refType === 'order' && (await getConfig<boolean>('stock.consignment_sell_first', country))) need = Math.max(need, Math.min(out, pos.open));
  need = Math.min(need, pos.open);
  if (need > 0) await buyFromConsignor(tx, { productId: m.productId, country, branchId: m.branchId, qty: need, reason: m.type === 'sale_out' ? 'sale' : 'loss', refType: m.refType, refId: m.refId, refNo: m.refNo });
}

/** Akad Murabahah berlaku: pastikan barangnya milik Masri-M (beli unit titipan yang diperlukan). */
export async function ensureOwnedForCredit(tx: Tx, a: CreditApplication) {
  const country = await countryOf(tx, a.branchId);
  const pos = await consignmentPosition(tx, a.productId, country);
  if (pos.open <= 0) return 0;
  // Unit milik sendiri yang sudah dijanjikan ke akad lain yang belum diserahkan
  const { rows: [c] } = await tx.execute<{ n: number }>(sql`select coalesce(sum(a.qty), 0)::int n from credit_applications a join branches b on b.id = a.branch_id
    where a.product_id = ${a.productId} and a.status = 'contracted' and a.id <> ${a.id} and b.country_code = ${country}`);
  const free = pos.owned - Number(c.n);
  const need = Math.min(pos.open, Math.max(0, a.qty - free));
  if (need <= 0) return 0;
  return buyFromConsignor(tx, { productId: a.productId, country, branchId: a.fulfillBranchId ?? a.branchId, qty: need, reason: 'credit', refType: 'credit', refId: a.id, refNo: a.contractNo ?? a.appNo });
}

// ---------------------------------------------------------------------------
// Terima titipan & retur
// ---------------------------------------------------------------------------
const today = () => wibDate();

export async function receiveConsignment(actor: AuthUser, p: { supplierId: string; supplierRef?: string | null; note?: string | null; returnBy?: string | null; items: { productId: string; qty: number; unitCost: number }[] }) {
  const branchId = actor.branch?.id;
  if (!branchId) throw new HttpError(403, 'Akun belum ditempatkan di kantor');
  assertCanOperate(actor, branchId);
  const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, p.supplierId)).limit(1);
  if (!sup || !sup.isActive) throw new HttpError(400, 'Pemasok tidak ditemukan / belum aktif (ubah status mitra menjadi Aktif dulu)');
  if (sup.countryCode !== actor.branch!.countryCode) throw new HttpError(400, 'Pemasok terdaftar untuk negara lain');
  if (p.returnBy && p.returnBy < today()) throw new HttpError(400, 'Batas retur sudah lewat');
  if (new Set(p.items.map((i) => i.productId)).size !== p.items.length) throw new HttpError(400, 'Produk yang sama tercantum lebih dari sekali');
  return db.transaction(async (tx) => {
    const lots = [];
    for (const it of p.items) {
      const [prod] = await tx.select({ id: products.id }).from(products).where(eq(products.id, it.productId)).limit(1);
      if (!prod) throw new HttpError(400, 'Produk tidak ditemukan');
      const lotNo = await nextDocNo(tx, 'KSG');
      const [lot] = await tx.insert(consignmentLots).values({
        lotNo, supplierId: sup.id, countryCode: sup.countryCode, branchId, productId: it.productId, unitCost: r2(it.unitCost), qtyIn: it.qty,
        returnBy: p.returnBy ?? null, supplierRef: p.supplierRef ?? null, note: p.note ?? null, createdBy: actor.id,
      }).returning();
      await applyMovement(tx, { productId: it.productId, branchId, type: 'receipt', qty: it.qty, refType: 'consignment', refId: lot.id, refNo: lotNo, note: `Titipan ${sup.name}`, actorId: actor.id });
      lots.push(lot);
    }
    return lots;
  });
}

export async function returnConsignment(actor: AuthUser, lotId: string, p: { qty: number; note?: string | null }) {
  const branchId = actor.branch?.id;
  if (!branchId) throw new HttpError(403, 'Akun belum ditempatkan di kantor');
  assertCanOperate(actor, branchId);
  return db.transaction(async (tx) => {
    const [lot] = await tx.select().from(consignmentLots).where(eq(consignmentLots.id, lotId)).for('update').limit(1);
    if (!lot) throw new HttpError(404, 'Lot konsinyasi tidak ditemukan');
    const open = lot.qtyIn - lot.qtySold - lot.qtyReturned;
    if (p.qty > open) throw new HttpError(409, `Sisa titipan lot ${lot.lotNo} hanya ${open} unit`);
    if (lot.countryCode !== actor.branch!.countryCode) throw new HttpError(403, 'Lot milik negara lain');
    const returnNo = await nextDocNo(tx, 'RKS');
    await tx.update(consignmentLots).set({ qtyReturned: lot.qtyReturned + p.qty }).where(eq(consignmentLots.id, lot.id));
    await applyMovement(tx, { productId: lot.productId, branchId, type: 'adjustment', qty: -p.qty, refType: 'consignment_return', refId: lot.id, refNo: returnNo, note: p.note ?? 'Retur barang konsinyasi ke pemasok', actorId: actor.id });
    const [ret] = await tx.insert(consignmentReturns).values({ returnNo, lotId: lot.id, branchId, qty: p.qty, note: p.note ?? null, createdBy: actor.id }).returning();
    return ret;
  });
}

// ---------------------------------------------------------------------------
// Tagihan pemasok (Bookkeeping)
// ---------------------------------------------------------------------------
export async function unbilledConsignment(country: string, supplierId?: string | null) {
  const { rows } = await db.execute<{ supplier_id: string; code: string; name: string; units: number; amount: string; first_at: string; last_at: string; lines: number }>(sql`
    select s.supplier_id, sp.code, sp.name, sum(s.qty)::int units, sum(s.amount)::text amount, min(s.created_at)::text first_at, max(s.created_at)::text last_at, count(*)::int lines
    from consignment_sales s join suppliers sp on sp.id = s.supplier_id join consignment_lots l on l.id = s.lot_id
    where s.invoice_id is null and l.country_code = ${country} ${supplierId ? sql`and s.supplier_id = ${supplierId}` : sql``}
    group by s.supplier_id, sp.code, sp.name order by sp.name`);
  return rows.map((r) => ({ supplierId: r.supplier_id, code: r.code, name: r.name, units: r.units, amount: r2(Number(r.amount)), firstAt: r.first_at, lastAt: r.last_at, lines: r.lines }));
}

export async function settleConsignment(actor: AuthUser, p: { supplierId: string; upTo: string; supplierInvoiceNo: string; invoiceDate: string; dueDate?: string | null; tax: number; note?: string | null }) {
  if (actor.roleCode !== 'finance') throw new HttpError(403, 'Tagihan konsinyasi dibuat Bookkeeping');
  if (p.invoiceDate > today()) throw new HttpError(400, 'Tanggal faktur tidak boleh di masa depan');
  const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, p.supplierId)).limit(1);
  if (!sup) throw new HttpError(404, 'Pemasok tidak ditemukan');
  const [ho] = await db.select().from(branches).where(and(eq(branches.type, 'head_office'), eq(branches.countryCode, sup.countryCode))).limit(1);
  const invBranch = ho?.id ?? (await db.select({ id: branches.id }).from(branches).where(eq(branches.countryCode, sup.countryCode)).limit(1))[0]?.id;
  if (!invBranch) throw new HttpError(409, 'Kantor untuk negara pemasok tidak ditemukan');
  await ensureCoa();
  return db.transaction(async (tx) => {
    const rows = await tx.select({ s: consignmentSales, lotBranch: consignmentLots.branchId }).from(consignmentSales).innerJoin(consignmentLots, eq(consignmentLots.id, consignmentSales.lotId))
      .where(and(eq(consignmentSales.supplierId, sup.id), isNull(consignmentSales.invoiceId), sql`(${consignmentSales.createdAt} at time zone 'Asia/Jakarta')::date <= ${p.upTo}::date`))
      .for('update', { of: consignmentSales });
    if (!rows.length) throw new HttpError(409, 'Tidak ada penjualan titipan yang belum ditagihkan untuk periode ini');
    const amount = r2(rows.reduce((t, r) => t + r.s.amount, 0));
    const units = rows.reduce((t, r) => t + r.s.qty, 0);
    const due = p.dueDate ?? new Date(Date.parse(p.invoiceDate) + sup.paymentTermsDays * 86400_000).toISOString().slice(0, 10);
    if (due < p.invoiceDate) throw new HttpError(400, 'Jatuh tempo sebelum tanggal faktur');
    const [inv] = await tx.insert(supplierInvoices).values({
      invoiceNo: await apNo(tx, 'AP'), supplierId: sup.id, supplierInvoiceNo: p.supplierInvoiceNo.trim(), branchId: invBranch, receiptId: null,
      invoiceDate: p.invoiceDate, dueDate: due, currency: CURRENCY[sup.countryCode] ?? 'IDR', receiptValue: amount, subtotal: amount, tax: r2(p.tax), total: r2(amount + p.tax),
      note: `Tagihan konsinyasi s.d. ${p.upTo}: ${units} unit terjual${p.note ? ` — ${p.note}` : ''}`, createdBy: actor.id,
    }).returning().catch((e) => { if (String(e?.cause?.code ?? e?.code) === '23505') throw new HttpError(409, 'Nomor faktur pemasok ini sudah dicatat'); throw e; });
    await tx.update(consignmentSales).set({ invoiceId: inv.id }).where(sql`${consignmentSales.id} in (${sql.join(rows.map((r) => sql`${r.s.id}`), sql`, `)})`);
    const byBranch = new Map<string, number>();
    for (const r of rows) byBranch.set(r.lotBranch, r2((byBranch.get(r.lotBranch) ?? 0) + r.s.amount));
    const lines: Line[] = [
      ...[...byBranch].map(([branchId, v]) => ({ account: ACC.CONSIGN_AP, branchId, debit: v, subType: 'supplier', subId: sup.id, memo: 'Titipan terjual ditagihkan' })),
      { account: ACC.VAT_IN, branchId: invBranch, debit: r2(p.tax) },
      { account: ACC.AP, branchId: invBranch, credit: r2(amount + p.tax), subType: 'supplier', subId: sup.id },
    ];
    // Dijurnal langsung: nilai barang sudah diakui saat titipan dibeli (2102), bukan selisih penerimaan barang
    await writeEntry(tx, { date: p.invoiceDate, sourceType: 'ap_invoice', sourceId: inv.id, sourceNo: inv.invoiceNo, createdBy: actor.id, meta: { consignment: true },
      memo: `Faktur konsinyasi ${sup.name} ${inv.supplierInvoiceNo} (${units} unit)${p.tax ? `, pajak masukan ${p.tax.toLocaleString('id-ID')}` : ''}`, lines });
    return { invoice: inv, units, amount };
  });
}

// ---------------------------------------------------------------------------
// Daftar lot & ringkasan per pemasok
// ---------------------------------------------------------------------------
export async function consignmentLotsView(scope: { country: string; branchId: string | null; supplierId?: string | null; status: 'open' | 'all' }) {
  const { rows } = await db.execute<Record<string, unknown>>(sql`
    select l.id, l.lot_no, l.qty_in, l.qty_sold, l.qty_returned, (l.qty_in - l.qty_sold - l.qty_returned)::int qty_open, l.unit_cost::float unit_cost,
      l.return_by, l.supplier_ref, l.note, l.received_at, sp.id supplier_id, sp.code supplier_code, sp.name supplier, p.id product_id, p.sku, p.name product, b.code branch_code, b.name branch,
      coalesce((select sum(s.amount) from consignment_sales s where s.lot_id = l.id and s.invoice_id is null), 0)::float unbilled
    from consignment_lots l join suppliers sp on sp.id = l.supplier_id join products p on p.id = l.product_id join branches b on b.id = l.branch_id
    where l.country_code = ${scope.country} ${scope.branchId ? sql`and l.branch_id = ${scope.branchId}` : sql``}
      ${scope.supplierId ? sql`and l.supplier_id = ${scope.supplierId}` : sql``}
      ${scope.status === 'open' ? sql`and l.qty_in - l.qty_sold - l.qty_returned > 0` : sql``}
    order by l.received_at desc limit 500`);
  const t = today();
  const lots = rows.map((r) => ({
    id: r.id, lotNo: r.lot_no, supplierId: r.supplier_id, supplierCode: r.supplier_code, supplier: r.supplier, productId: r.product_id, sku: r.sku, product: r.product,
    branchCode: r.branch_code, branch: r.branch, unitCost: r.unit_cost, qtyIn: r.qty_in, qtySold: r.qty_sold, qtyReturned: r.qty_returned, qtyOpen: r.qty_open,
    openValue: r2(Number(r.qty_open) * Number(r.unit_cost)), unbilled: r.unbilled, returnBy: r.return_by, overdueReturn: !!r.return_by && Number(r.qty_open) > 0 && String(r.return_by) < t,
    supplierRef: r.supplier_ref, note: r.note, receivedAt: r.received_at,
  }));
  return { currency: CURRENCY[scope.country] ?? 'IDR', lots };
}

/** Untuk tampilan pengajuan akad / stok: berapa unit produk ini yang masih titipan. */
export async function consignedOpen(productId: string, country: string) {
  return (await consignmentPosition(db, productId, country)).open;
}

