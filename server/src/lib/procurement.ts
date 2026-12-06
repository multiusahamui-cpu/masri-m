/**
 * Pengadaan & pembayaran pemasok (paperless, berjejak):
 *
 *   Purchase Order (PO-…)  Gudang / System Admin / BM membuat  -> disetujui Business Manager bila > purchase.approval_threshold
 *                          (dua BM bila > purchase.dual_approval_threshold); sampai batas: disetujui otomatis.
 *   Penerimaan atas PO     Gudang mencatat GR yang merujuk PO (harga = harga PO, jumlah ≤ sisa PO).
 *   Faktur pemasok         Bookkeeping; dicocokkan 3 arah (PO ↔ penerimaan ↔ faktur), selisih > toleransi wajib dijelaskan.
 *   Surat Perintah Bayar   Bookkeeping membuat SPB-… dari faktur -> disetujui BM dengan batas yang sama.
 *   Pembayaran             transfer: Bookkeeping (no. referensi bank); tunai: Kasir kantor pembayar dari kas shift.
 *
 * Pembuat dokumen tidak boleh menyetujui dokumennya sendiri; satu suara per BM per dokumen.
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import {
  branches, goodsReceipts, notifications, paymentOrderItems, paymentOrders, procurementApprovals, products, purchaseOrderItems, purchaseOrders,
  supplierInvoices, supplierPayments, suppliers, users,
} from '../db/schema.js';
import { getConfig } from './config.js';
import { cashShiftFor } from './finance.js';
import { HttpError } from './http.js';
import { apNo, payInvoice } from './payables.js';
import { CURRENCY } from './region.js';
import { nextDocNo, type Tx } from './stock.js';
import type { AuthUser } from '../middleware/auth.js';

const r2 = (v: number) => Math.round(v * 100) / 100;
export const PO_CREATORS = ['warehouse', 'admin', 'biz-mgr'];

/** Jumlah persetujuan BM yang diperlukan untuk nilai tertentu di negara tertentu. */
export async function approvalsNeeded(amount: number, country: string) {
  const [one, two] = await Promise.all([getConfig<number>('purchase.approval_threshold', country), getConfig<number>('purchase.dual_approval_threshold', country)]);
  if (Number(two) > 0 && amount > Number(two)) return 2;
  return amount > Number(one) ? 1 : 0;
}

async function notify(tx: Tx, where: ReturnType<typeof and>, title: string, body: string, exceptId?: string) {
  const rows = await tx.select({ id: users.id }).from(users).where(and(eq(users.status, 'active'), where));
  const ids = rows.map((r) => r.id).filter((id) => id !== exceptId);
  if (ids.length) await tx.insert(notifications).values(ids.map((userId) => ({ userId, title, body })));
}
const fmt = (v: number, cur: string) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: cur, maximumFractionDigits: cur === 'IDR' ? 0 : 2 }).format(v);

// ===========================================================================
// PURCHASE ORDER
// ===========================================================================
export async function createPurchaseOrder(actor: AuthUser, p: { supplierId: string; branchId?: string | null; expectedDate?: string | null; note?: string | null; items: { productId: string; qty: number; unitCost: number }[] }) {
  if (!PO_CREATORS.includes(actor.roleCode)) throw new HttpError(403, 'PO dibuat Gudang Pusat, System Admin, atau Business Manager');
  const branchId = actor.roleCode === 'warehouse' ? actor.branch!.id : (p.branchId ?? actor.branch!.id);
  const [b] = await db.select().from(branches).where(eq(branches.id, branchId)).limit(1);
  if (!b || !b.isActive) throw new HttpError(400, 'Lokasi penerimaan tidak valid');
  const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, p.supplierId)).limit(1);
  if (!sup || !sup.isActive) throw new HttpError(400, 'Pemasok tidak ditemukan / belum aktif');
  if (sup.countryCode !== b.countryCode) throw new HttpError(400, 'Pemasok terdaftar untuk negara lain');
  if (new Set(p.items.map((i) => i.productId)).size !== p.items.length) throw new HttpError(400, 'Produk yang sama tercantum lebih dari sekali');
  const subtotal = r2(p.items.reduce((t, i) => t + i.qty * i.unitCost, 0));
  const currency = CURRENCY[b.countryCode] ?? 'IDR';
  const need = await approvalsNeeded(subtotal, b.countryCode);
  return db.transaction(async (tx) => {
    const poNo = await nextDocNo(tx, 'PO');
    const [po] = await tx.insert(purchaseOrders).values({
      poNo, supplierId: sup.id, branchId, currency, subtotal, requiredApprovals: need, status: need ? 'submitted' : 'approved', approvedAt: need ? null : new Date(),
      expectedDate: p.expectedDate ?? null, note: p.note ?? null, createdBy: actor.id,
    }).returning();
    await tx.insert(purchaseOrderItems).values(p.items.map((i) => ({ poId: po.id, productId: i.productId, qty: i.qty, unitCost: r2(i.unitCost) })));
    if (need) await notify(tx, eq(users.roleCode, 'biz-mgr'), `PO ${poNo} menunggu persetujuan`, `${sup.name} · ${fmt(subtotal, currency)}${need > 1 ? ' · perlu 2 persetujuan' : ''}`, actor.id);
    return po;
  });
}

export async function cancelPurchaseOrder(actor: AuthUser, id: string, reason: string) {
  return db.transaction(async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).for('update').limit(1);
    if (!po) throw new HttpError(404, 'PO tidak ditemukan');
    if (!(po.createdBy === actor.id || ['biz-mgr', 'admin'].includes(actor.roleCode))) throw new HttpError(403, 'PO dibatalkan pembuatnya / Business Manager');
    if (!['submitted', 'approved'].includes(po.status)) throw new HttpError(409, 'PO yang sudah diterima sebagian / selesai tidak bisa dibatalkan — tutup PO');
    const [after] = await tx.update(purchaseOrders).set({ status: 'cancelled', decisionNote: reason, updatedAt: new Date() }).where(eq(purchaseOrders.id, id)).returning();
    return after;
  });
}

/** Tutup PO yang tidak akan dipenuhi lagi (sisa barang batal dikirim pemasok). */
export async function closePurchaseOrder(actor: AuthUser, id: string, reason: string) {
  if (!['warehouse', 'biz-mgr', 'admin'].includes(actor.roleCode)) throw new HttpError(403, 'Tidak berwenang');
  const [after] = await db.update(purchaseOrders).set({ status: 'closed', decisionNote: reason, updatedAt: new Date() })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.status, 'partially_received'))).returning();
  if (!after) throw new HttpError(409, 'Hanya PO yang sudah diterima sebagian yang bisa ditutup');
  return after;
}

/** Dipanggil receiveGoods: validasi barang terhadap PO & catat jumlah diterima. Mengembalikan harga PO per produk. */
export async function receiveAgainstPO(tx: Tx, poId: string, actor: AuthUser, supplierId: string | null | undefined, items: { productId: string; qty: number }[]) {
  const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, poId)).for('update').limit(1);
  if (!po) throw new HttpError(404, 'PO tidak ditemukan');
  if (!['approved', 'partially_received'].includes(po.status)) throw new HttpError(409, `PO ${po.poNo} berstatus "${po.status}" — hanya PO yang disetujui yang bisa diterima`);
  if (po.branchId !== actor.branch?.id) throw new HttpError(403, `PO ${po.poNo} diterima di lokasi lain`);
  if (supplierId && supplierId !== po.supplierId) throw new HttpError(400, 'Pemasok berbeda dengan PO');
  const lines = await tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.poId, po.id));
  const cost: Record<string, number> = {};
  for (const it of items) {
    const l = lines.find((x) => x.productId === it.productId);
    if (!l) throw new HttpError(400, 'Ada barang yang tidak tercantum di PO');
    const left = l.qty - l.qtyReceived;
    if (it.qty > left) {
      const [prod] = await tx.select({ name: products.name }).from(products).where(eq(products.id, it.productId)).limit(1);
      throw new HttpError(400, `${prod?.name ?? 'Barang'}: sisa PO ${left} unit, diterima ${it.qty} — kelebihan perlu PO baru`);
    }
    await tx.update(purchaseOrderItems).set({ qtyReceived: l.qtyReceived + it.qty }).where(and(eq(purchaseOrderItems.poId, po.id), eq(purchaseOrderItems.productId, it.productId)));
    cost[it.productId] = l.unitCost;
  }
  const { rows: [r] } = await tx.execute<{ left: number }>(sql`select coalesce(sum(qty - qty_received), 0)::int left from purchase_order_items where po_id = ${po.id}`);
  await tx.update(purchaseOrders).set({ status: Number(r.left) > 0 ? 'partially_received' : 'received', updatedAt: new Date() }).where(eq(purchaseOrders.id, po.id));
  return { po, cost };
}

/** Pencocokan 3 arah saat faktur dicatat: PO ↔ penerimaan ↔ faktur. */
export async function matchInvoice(receiptId: string, subtotal: number, receiptValue: number, country: string) {
  const [gr] = await db.select({ poId: goodsReceipts.purchaseOrderId }).from(goodsReceipts).where(eq(goodsReceipts.id, receiptId)).limit(1);
  if (!gr?.poId) return { matchStatus: 'no_po' as const, matchNote: 'Penerimaan tanpa PO' };
  const [po] = await db.select({ poNo: purchaseOrders.poNo }).from(purchaseOrders).where(eq(purchaseOrders.id, gr.poId)).limit(1);
  const tol = Number(await getConfig<number>('purchase.match_tolerance_pct', country)) || 0;
  const diff = r2(subtotal - receiptValue);
  const pct = receiptValue > 0 ? (Math.abs(diff) / receiptValue) * 100 : 0;
  return pct <= tol
    ? { matchStatus: 'matched' as const, matchNote: `Cocok dengan ${po?.poNo} × jumlah diterima${diff ? ` (selisih ${diff.toLocaleString('id-ID')}, dalam toleransi ${tol}%)` : ''}` }
    : { matchStatus: 'variance' as const, matchNote: `Selisih ${diff.toLocaleString('id-ID')} (${pct.toFixed(1)}%) dari ${po?.poNo} × jumlah diterima — melebihi toleransi ${tol}%` };
}

// ===========================================================================
// SURAT PERINTAH BAYAR
// ===========================================================================
/** Sisa faktur yang belum dibayar & belum masuk SPB aktif. */
async function invoiceAvailable(tx: Tx | typeof db, invoiceId: string) {
  const { rows: [r] } = await tx.execute<{ v: string }>(sql`
    select (i.total - i.paid_amount - coalesce((select sum(it.amount) from payment_order_items it join payment_orders o on o.id = it.spb_id
      where it.invoice_id = i.id and o.status in ('submitted', 'approved')), 0))::text v from supplier_invoices i where i.id = ${invoiceId}`);
  return r2(Number(r?.v ?? 0));
}

export async function createPaymentOrder(actor: AuthUser, p: { items: { invoiceId: string; amount: number }[]; method: 'transfer' | 'cash'; note?: string | null }) {
  if (actor.roleCode !== 'finance') throw new HttpError(403, 'Surat Perintah Bayar dibuat Bookkeeping');
  if (!p.items.length) throw new HttpError(400, 'Pilih minimal satu faktur');
  return db.transaction(async (tx) => {
    const invs = await tx.select().from(supplierInvoices).where(inArray(supplierInvoices.id, p.items.map((i) => i.invoiceId))).for('update');
    if (invs.length !== p.items.length) throw new HttpError(400, 'Faktur tidak ditemukan');
    const supplierId = invs[0].supplierId, branchId = invs[0].branchId;
    if (invs.some((i) => i.supplierId !== supplierId)) throw new HttpError(400, 'Satu SPB untuk satu pemasok');
    if (invs.some((i) => i.branchId !== branchId)) throw new HttpError(400, 'Faktur dari kantor berbeda — buat SPB terpisah');
    for (const it of p.items) {
      const inv = invs.find((i) => i.id === it.invoiceId)!;
      if (!['open', 'partial'].includes(inv.status)) throw new HttpError(409, `Faktur ${inv.invoiceNo} sudah lunas / dibatalkan`);
      const avail = await invoiceAvailable(tx, inv.id);
      if (it.amount <= 0 || it.amount - avail > 0.009) throw new HttpError(400, `${inv.invoiceNo}: maksimal ${avail.toLocaleString('id-ID')} (sisa setelah SPB lain yang masih berjalan)`);
      if (inv.matchStatus === 'variance' && !p.note?.trim()) throw new HttpError(400, `${inv.invoiceNo} tidak cocok dengan PO (${inv.matchNote}) — isi catatan penjelasan untuk Business Manager`);
    }
    const [sup] = await tx.select().from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
    if (p.method === 'transfer' && !sup.accountNo) throw new HttpError(400, `Rekening ${sup.name} belum diisi di master pemasok`);
    const amount = r2(p.items.reduce((t, i) => t + i.amount, 0));
    const [b] = await tx.select({ countryCode: branches.countryCode }).from(branches).where(eq(branches.id, branchId)).limit(1);
    const need = await approvalsNeeded(amount, b.countryCode);
    const spbNo = await apNo(tx, 'SPB');
    const [spb] = await tx.insert(paymentOrders).values({
      spbNo, supplierId, branchId, currency: invs[0].currency, amount, method: p.method, requiredApprovals: need, status: need ? 'submitted' : 'approved', approvedAt: need ? null : new Date(),
      note: p.note ?? null, bankName: sup.bankName, accountNo: sup.accountNo, accountName: sup.accountName, createdBy: actor.id,
    }).returning();
    await tx.insert(paymentOrderItems).values(p.items.map((i) => ({ spbId: spb.id, invoiceId: i.invoiceId, amount: r2(i.amount) })));
    if (need) await notify(tx, eq(users.roleCode, 'biz-mgr'), `SPB ${spbNo} menunggu persetujuan`, `${sup.name} · ${fmt(amount, spb.currency)} (${p.method === 'cash' ? 'tunai' : 'transfer'})${need > 1 ? ' · perlu 2 persetujuan' : ''}`, actor.id);
    else await notifyReady(tx, spb, sup.name);
    return spb;
  });
}

async function notifyReady(tx: Tx, spb: typeof paymentOrders.$inferSelect, supplier: string) {
  if (spb.method === 'cash') await notify(tx, and(eq(users.roleCode, 'cashier'), eq(users.branchId, spb.branchId)), `SPB ${spb.spbNo} siap dibayar tunai`, `${supplier} · ${fmt(spb.amount, spb.currency)} — menu Kas Keluar`);
  else await notify(tx, eq(users.roleCode, 'finance'), `SPB ${spb.spbNo} disetujui — lakukan transfer`, `${supplier} · ${fmt(spb.amount, spb.currency)} ke ${spb.bankName ?? ''} ${spb.accountNo ?? ''}`);
}

/** Persetujuan Business Manager untuk PO / SPB. */
export async function decideDocument(actor: AuthUser, docType: 'po' | 'spb', id: string, decision: 'approve' | 'reject', note: string | null) {
  if (actor.roleCode !== 'biz-mgr') throw new HttpError(403, 'Persetujuan oleh Business Manager');
  if (decision === 'reject' && !note?.trim()) throw new HttpError(400, 'Isi alasan penolakan');
  const table = docType === 'po' ? purchaseOrders : paymentOrders;
  return db.transaction(async (tx) => {
    const [doc] = await tx.select().from(table).where(eq(table.id, id)).for('update').limit(1) as (typeof purchaseOrders.$inferSelect | typeof paymentOrders.$inferSelect)[];
    if (!doc) throw new HttpError(404, 'Dokumen tidak ditemukan');
    const no = 'poNo' in doc ? doc.poNo : doc.spbNo;
    if (doc.status !== 'submitted') throw new HttpError(409, `${no} sudah diproses (${doc.status})`);
    if (doc.createdBy === actor.id) throw new HttpError(403, 'Pembuat dokumen tidak boleh menyetujui dokumennya sendiri (pemisahan tugas)');
    const [dup] = await tx.select().from(procurementApprovals).where(and(eq(procurementApprovals.docType, docType), eq(procurementApprovals.docId, id), eq(procurementApprovals.userId, actor.id))).limit(1);
    if (dup) throw new HttpError(409, 'Anda sudah memberi keputusan — persetujuan berikutnya oleh Business Manager lain');
    await tx.insert(procurementApprovals).values({ docType, docId: id, userId: actor.id, decision, note });
    if (decision === 'reject') {
      await tx.update(table).set({ status: 'rejected', decisionNote: note, updatedAt: new Date() }).where(eq(table.id, id));
      await tx.insert(notifications).values({ userId: doc.createdBy, title: `${no} ditolak`, body: note ?? '' });
      return { status: 'rejected', approvals: 0, required: doc.requiredApprovals };
    }
    const { rows: [c] } = await tx.execute<{ n: number }>(sql`select count(*)::int n from procurement_approvals where doc_type = ${docType} and doc_id = ${id} and decision = 'approve'`);
    const done = Number(c.n) >= doc.requiredApprovals;
    if (done) {
      const [after] = await tx.update(table).set({ status: 'approved', approvedAt: new Date(), decisionNote: note, updatedAt: new Date() }).where(eq(table.id, id)).returning();
      await tx.insert(notifications).values({ userId: doc.createdBy, title: `${no} disetujui`, body: note ?? 'Disetujui Business Manager' });
      if (docType === 'spb') {
        const [sup] = await tx.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, doc.supplierId)).limit(1);
        await notifyReady(tx, after as typeof paymentOrders.$inferSelect, sup?.name ?? '');
      }
    } else await notify(tx, eq(users.roleCode, 'biz-mgr'), `${no} butuh persetujuan kedua`, `Disetujui ${actor.fullName}; menunggu Business Manager lain.`, actor.id);
    return { status: done ? 'approved' : 'submitted', approvals: Number(c.n), required: doc.requiredApprovals };
  });
}

/** Eksekusi SPB: transfer oleh Bookkeeping, tunai oleh Kasir kantor pembayar (dari kas shift). */
export async function payPaymentOrder(actor: AuthUser, id: string, p: { bankRef?: string | null; paidAt?: string | null; note?: string | null }) {
  return db.transaction(async (tx) => {
    const [spb] = await tx.select().from(paymentOrders).where(eq(paymentOrders.id, id)).for('update').limit(1);
    if (!spb) throw new HttpError(404, 'SPB tidak ditemukan');
    if (spb.status !== 'approved') throw new HttpError(409, spb.status === 'submitted' ? `${spb.spbNo} belum disetujui Business Manager` : `${spb.spbNo} sudah ${spb.status}`);
    let shiftId: string | null = null;
    if (spb.method === 'cash') {
      if (actor.roleCode !== 'cashier' || actor.branch?.id !== spb.branchId) throw new HttpError(403, 'SPB tunai dibayarkan Kasir kantor pembayar');
      shiftId = await cashShiftFor(actor, tx);
    } else {
      if (actor.roleCode !== 'finance') throw new HttpError(403, 'SPB transfer dibayarkan Bookkeeping');
      if (!p.bankRef?.trim()) throw new HttpError(400, 'Isi nomor referensi transfer bank');
    }
    const items = await tx.select().from(paymentOrderItems).where(eq(paymentOrderItems.spbId, spb.id));
    const pays = [];
    for (const it of items) {
      const pay = await payInvoice(actor, it.invoiceId, { amount: it.amount, method: spb.method as 'transfer' | 'cash', bankRef: spb.method === 'transfer' ? p.bankRef! : null, paidAt: p.paidAt ?? null, note: p.note ?? `SPB ${spb.spbNo}` }, tx);
      await tx.update(supplierPayments).set({ paymentOrderId: spb.id, shiftId }).where(eq(supplierPayments.id, pay.id));
      pays.push(pay);
    }
    const [after] = await tx.update(paymentOrders).set({ status: 'paid', paidAt: new Date(), paidBy: actor.id, paidRef: p.bankRef ?? null, updatedAt: new Date() }).where(eq(paymentOrders.id, spb.id)).returning();
    await tx.insert(notifications).values({ userId: spb.createdBy, title: `${spb.spbNo} sudah dibayar`, body: `${spb.method === 'cash' ? 'Tunai oleh kasir' : `Transfer ref ${p.bankRef}`} · ${pays.map((x) => x.paymentNo).join(', ')}` });
    return { paymentOrder: after, payments: pays };
  });
}

export async function cancelPaymentOrder(actor: AuthUser, id: string, reason: string) {
  if (!['finance', 'biz-mgr'].includes(actor.roleCode)) throw new HttpError(403, 'Tidak berwenang');
  const [after] = await db.update(paymentOrders).set({ status: 'cancelled', decisionNote: reason, updatedAt: new Date() })
    .where(and(eq(paymentOrders.id, id), inArray(paymentOrders.status, ['submitted', 'approved']))).returning();
  if (!after) throw new HttpError(409, 'Hanya SPB yang belum dibayar yang bisa dibatalkan');
  return after;
}

// ===========================================================================
// Daftar & detail
// ===========================================================================
async function approvalsOf(docType: 'po' | 'spb', ids: string[]) {
  if (!ids.length) return [];
  return db.select({ docId: procurementApprovals.docId, decision: procurementApprovals.decision, note: procurementApprovals.note, at: procurementApprovals.createdAt, name: users.fullName })
    .from(procurementApprovals).innerJoin(users, eq(users.id, procurementApprovals.userId))
    .where(and(eq(procurementApprovals.docType, docType), inArray(procurementApprovals.docId, ids))).orderBy(asc(procurementApprovals.createdAt));
}

export async function listPurchaseOrders(scope: { country: string; branchId?: string | null; status?: string | null }) {
  const rows = await db.select({ po: purchaseOrders, supplier: suppliers.name, supplierCode: suppliers.code, branch: branches.name, creator: users.fullName })
    .from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).innerJoin(branches, eq(branches.id, purchaseOrders.branchId)).innerJoin(users, eq(users.id, purchaseOrders.createdBy))
    .where(and(eq(branches.countryCode, scope.country), scope.branchId ? eq(purchaseOrders.branchId, scope.branchId) : undefined,
      scope.status === 'open' ? inArray(purchaseOrders.status, ['submitted', 'approved', 'partially_received']) : scope.status ? eq(purchaseOrders.status, scope.status) : undefined))
    .orderBy(desc(purchaseOrders.createdAt)).limit(300);
  const ids = rows.map((r) => r.po.id);
  const [items, appr] = await Promise.all([
    ids.length ? db.select({ poId: purchaseOrderItems.poId, productId: purchaseOrderItems.productId, sku: products.sku, name: products.name, qty: purchaseOrderItems.qty, qtyReceived: purchaseOrderItems.qtyReceived, unitCost: purchaseOrderItems.unitCost })
      .from(purchaseOrderItems).innerJoin(products, eq(products.id, purchaseOrderItems.productId)).where(inArray(purchaseOrderItems.poId, ids)) : [],
    approvalsOf('po', ids),
  ]);
  return rows.map((r) => ({ ...r.po, supplier: r.supplier, supplierCode: r.supplierCode, branch: r.branch, creator: r.creator,
    items: items.filter((i) => i.poId === r.po.id), approvals: appr.filter((a) => a.docId === r.po.id) }));
}

export async function listPaymentOrders(scope: { country: string; branchId?: string | null; status?: string | null; method?: string | null }) {
  const rows = await db.select({ spb: paymentOrders, supplier: suppliers.name, supplierCode: suppliers.code, branch: branches.name, creator: users.fullName })
    .from(paymentOrders).innerJoin(suppliers, eq(suppliers.id, paymentOrders.supplierId)).innerJoin(branches, eq(branches.id, paymentOrders.branchId)).innerJoin(users, eq(users.id, paymentOrders.createdBy))
    .where(and(eq(branches.countryCode, scope.country), scope.branchId ? eq(paymentOrders.branchId, scope.branchId) : undefined,
      scope.status === 'open' ? inArray(paymentOrders.status, ['submitted', 'approved']) : scope.status ? eq(paymentOrders.status, scope.status) : undefined,
      scope.method ? eq(paymentOrders.method, scope.method) : undefined))
    .orderBy(desc(paymentOrders.createdAt)).limit(300);
  const ids = rows.map((r) => r.spb.id);
  const [items, appr] = await Promise.all([
    ids.length ? db.select({ spbId: paymentOrderItems.spbId, invoiceId: paymentOrderItems.invoiceId, amount: paymentOrderItems.amount, invoiceNo: supplierInvoices.invoiceNo,
      supplierInvoiceNo: supplierInvoices.supplierInvoiceNo, dueDate: supplierInvoices.dueDate, total: supplierInvoices.total, matchStatus: supplierInvoices.matchStatus, matchNote: supplierInvoices.matchNote,
      hasAttachment: sql<boolean>`${supplierInvoices.attachmentKey} is not null` })
      .from(paymentOrderItems).innerJoin(supplierInvoices, eq(supplierInvoices.id, paymentOrderItems.invoiceId)).where(inArray(paymentOrderItems.spbId, ids)) : [],
    approvalsOf('spb', ids),
  ]);
  return rows.map((r) => ({ ...r.spb, supplier: r.supplier, supplierCode: r.supplierCode, branch: r.branch, creator: r.creator,
    items: items.filter((i) => i.spbId === r.spb.id), approvals: appr.filter((a) => a.docId === r.spb.id) }));
}
