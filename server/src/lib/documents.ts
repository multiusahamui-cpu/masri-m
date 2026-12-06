/**
 * Dokumen pengadaan & distribusi (dicetak / disimpan PDF dari browser, format sama dengan kwitansi):
 *   po        Purchase Order
 *   grn       Bukti Penerimaan Barang (BPB)
 *   transfer  Surat Jalan transfer stok antar kantor
 *   spb       Surat Perintah Bayar (dengan jejak persetujuan)
 *   ap_payment Bukti Pembayaran Pemasok
 * Setiap dokumen memuat siapa membuat / menyetujui / mengeksekusi dan kapan (paperless, berjejak).
 */
import { aliasedTable, and, asc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import {
  branches, goodsReceiptItems, goodsReceipts, paymentOrderItems, paymentOrders, procurementApprovals, products, purchaseOrderItems, purchaseOrders,
  stockTransferItems, stockTransfers, supplierInvoices, supplierPayments, suppliers, users,
} from '../db/schema.js';
import { getConfig } from './config.js';
import { HttpError } from './http.js';
import type { AuthUser } from '../middleware/auth.js';
import type { PrintDoc } from './receipts.js';

export type DocType = 'po' | 'grn' | 'transfer' | 'spb' | 'ap_payment';
export const DOC_ROLES: Record<DocType, string[]> = {
  po: ['warehouse', 'admin', 'biz-mgr', 'finance', 'super-admin'],
  grn: ['warehouse', 'admin', 'biz-mgr', 'finance', 'branch-admin', 'branch-manager'],
  transfer: ['warehouse', 'branch-admin', 'branch-manager', 'biz-mgr', 'delivery', 'finance'],
  spb: ['finance', 'biz-mgr', 'cashier', 'super-admin'],
  ap_payment: ['finance', 'biz-mgr', 'cashier', 'super-admin'],
};

const company = async (country = 'ID') => String(await getConfig<string>('general.company_name', country).catch(() => 'Masri-M Syariah'));
async function branchInfo(id: string) {
  const [b] = await db.select({ name: branches.name, address: branches.address, phone: branches.phone, countryCode: branches.countryCode }).from(branches).where(eq(branches.id, id)).limit(1);
  return b ?? { name: '-', address: null, phone: null, countryCode: 'ID' };
}
const nameOf = async (id: string | null | undefined) => (id ? (await db.select({ n: users.fullName }).from(users).where(eq(users.id, id)).limit(1))[0]?.n ?? '-' : '-');
const num = (v: number) => v.toLocaleString('id-ID');
const STATUS: Record<string, string> = {
  submitted: 'MENUNGGU PERSETUJUAN', approved: 'DISETUJUI', partially_received: 'DITERIMA SEBAGIAN', received: 'DITERIMA LENGKAP', rejected: 'DITOLAK',
  cancelled: 'DIBATALKAN', closed: 'DITUTUP', paid: 'DIBAYAR', requested: 'DIMINTA', shipped: 'DIKIRIM',
};
async function approvals(docType: 'po' | 'spb', id: string) {
  const rows = await db.select({ d: procurementApprovals, n: users.fullName }).from(procurementApprovals).innerJoin(users, eq(users.id, procurementApprovals.userId))
    .where(and(eq(procurementApprovals.docType, docType), eq(procurementApprovals.docId, id))).orderBy(asc(procurementApprovals.createdAt));
  return rows.map((r) => ({ label: r.d.decision === 'approve' ? 'Disetujui Business Manager' : 'Ditolak Business Manager', name: r.n, at: r.d.createdAt.toISOString(), note: r.d.note }));
}

export async function documentFor(type: DocType, id: string, actor: AuthUser): Promise<PrintDoc> {
  if (!DOC_ROLES[type].includes(actor.roleCode)) throw new HttpError(403, 'Tidak berwenang membuka dokumen ini');
  const branchOk = (branchId: string, extra?: string | null) => {
    if (actor.branch?.type === 'branch' && ['branch-admin', 'branch-manager', 'cashier', 'delivery'].includes(actor.roleCode) && actor.branch.id !== branchId && actor.branch.id !== extra) throw new HttpError(403, 'Dokumen kantor lain');
  };

  if (type === 'po') {
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1);
    if (!po) throw new HttpError(404, 'PO tidak ditemukan');
    const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, po.supplierId)).limit(1);
    const items = await db.select({ i: purchaseOrderItems, sku: products.sku, name: products.name }).from(purchaseOrderItems).innerJoin(products, eq(products.id, purchaseOrderItems.productId)).where(eq(purchaseOrderItems.poId, po.id));
    const br = await branchInfo(po.branchId);
    const appr = await approvals('po', po.id);
    return {
      kind: 'po', title: 'PURCHASE ORDER', number: po.poNo, date: po.createdAt.toISOString(), currency: po.currency, status: STATUS[po.status] ?? po.status.toUpperCase(),
      company: await company(br.countryCode), branch: br, party: { label: 'Kepada pemasok', name: `${sup.name} (${sup.code})`, phone: sup.phone },
      lines: [], total: po.subtotal, totalLabel: 'Total pesanan',
      table: { head: ['SKU', 'Barang', 'Jumlah', 'Harga satuan', 'Subtotal', 'Diterima'], align: ['l', 'l', 'r', 'r', 'r', 'r'],
        rows: items.map((x) => [x.sku, x.name, num(x.i.qty), num(x.i.unitCost), num(x.i.qty * x.i.unitCost), num(x.i.qtyReceived)]) },
      extras: [{ label: 'Dikirim ke', value: `${br.name}${br.address ? `, ${br.address}` : ''}` }, { label: 'Tanggal kirim diharapkan', value: po.expectedDate ?? '-' },
        { label: 'Termin pembayaran', value: `${sup.paymentTermsDays} hari setelah faktur` }, { label: 'Dibuat oleh', value: await nameOf(po.createdBy) }],
      officer: await nameOf(po.createdBy), notes: [...(po.note ? [po.note] : []), 'Harap cantumkan nomor PO ini pada surat jalan dan faktur. Barang di luar PO / melebihi jumlah PO tidak diterima.'],
      approvals: [{ label: 'Dibuat', name: await nameOf(po.createdBy), at: po.createdAt.toISOString(), note: null },
        ...(po.requiredApprovals === 0 && po.approvedAt ? [{ label: 'Disetujui otomatis (di bawah batas persetujuan)', name: 'Sistem', at: po.approvedAt.toISOString(), note: null }] : appr)],
      signs: [['Dibuat', await nameOf(po.createdBy)], ['Disetujui', appr.filter((a) => a.label.startsWith('Disetujui')).map((a) => a.name).join(' & ') || (po.requiredApprovals ? '' : 'Otomatis')]],
    };
  }

  if (type === 'grn') {
    const [gr] = await db.select().from(goodsReceipts).where(eq(goodsReceipts.id, id)).limit(1);
    if (!gr) throw new HttpError(404, 'Penerimaan barang tidak ditemukan');
    branchOk(gr.branchId);
    const items = await db.select({ i: goodsReceiptItems, sku: products.sku, name: products.name }).from(goodsReceiptItems).innerJoin(products, eq(products.id, goodsReceiptItems.productId)).where(eq(goodsReceiptItems.receiptId, gr.id));
    const [po] = gr.purchaseOrderId ? await db.select({ no: purchaseOrders.poNo }).from(purchaseOrders).where(eq(purchaseOrders.id, gr.purchaseOrderId)).limit(1) : [];
    const br = await branchInfo(gr.branchId);
    const total = items.reduce((t, x) => t + x.i.qty * (x.i.unitCost ?? 0), 0);
    return {
      kind: 'grn', title: 'BUKTI PENERIMAAN BARANG', number: gr.grNo, date: gr.createdAt.toISOString(), currency: br.countryCode === 'ID' ? 'IDR' : br.countryCode === 'MY' ? 'MYR' : 'BND', status: 'DITERIMA',
      company: await company(br.countryCode), branch: br, party: { label: 'Dari pemasok', name: gr.supplierName }, lines: [], total, totalLabel: 'Nilai barang diterima',
      table: { head: ['SKU', 'Barang', 'Jumlah', 'Harga satuan', 'Nilai'], align: ['l', 'l', 'r', 'r', 'r'], rows: items.map((x) => [x.sku, x.name, num(x.i.qty), x.i.unitCost == null ? '-' : num(x.i.unitCost), num(x.i.qty * (x.i.unitCost ?? 0))]) },
      extras: [{ label: 'Purchase Order', value: po?.no ?? (gr.grNo.startsWith('SA-') ? 'Saldo awal migrasi' : 'Tanpa PO') }, { label: 'No. surat jalan pemasok', value: gr.supplierRef ?? '-' }, { label: 'Diterima oleh', value: await nameOf(gr.createdBy) }],
      officer: await nameOf(gr.createdBy), notes: gr.note ? [gr.note] : [], signs: [['Pengirim (pemasok)', ''], ['Penerima (gudang)', await nameOf(gr.createdBy)]],
    };
  }

  if (type === 'transfer') {
    const [t] = await db.select().from(stockTransfers).where(eq(stockTransfers.id, id)).limit(1);
    if (!t) throw new HttpError(404, 'Transfer tidak ditemukan');
    branchOk(t.toBranchId, t.fromBranchId);
    const items = await db.select({ i: stockTransferItems, sku: products.sku, name: products.name }).from(stockTransferItems).innerJoin(products, eq(products.id, stockTransferItems.productId)).where(eq(stockTransferItems.transferId, t.id));
    const [from, to] = await Promise.all([branchInfo(t.fromBranchId), branchInfo(t.toBranchId)]);
    const tt = t as typeof t & { shipmentRef?: string | null; shippedBy?: string | null; receivedBy?: string | null; shippedAt?: Date | null; receivedAt?: Date | null };
    return {
      kind: 'transfer', title: 'SURAT JALAN', number: t.transferNo, date: (tt.shippedAt ?? t.createdAt).toISOString(), currency: 'IDR', status: STATUS[t.status] ?? t.status.toUpperCase(),
      company: await company(from.countryCode), branch: from, party: { label: 'Dikirim ke', name: `${to.name}${to.address ? `, ${to.address}` : ''}`, phone: to.phone }, lines: [], total: 0, totalLabel: '', hideTotal: true,
      table: { head: ['SKU', 'Barang', 'Diminta', 'Dikirim', 'Diterima'], align: ['l', 'l', 'r', 'r', 'r'], rows: items.map((x) => [x.sku, x.name, num(x.i.qtyRequested), x.i.qtyShipped == null ? '-' : num(x.i.qtyShipped), x.i.qtyReceived == null ? '-' : num(x.i.qtyReceived)]) },
      extras: [{ label: 'Dari', value: from.name }, { label: 'Ref. pengiriman', value: tt.shipmentRef ?? '-' }],
      officer: null, notes: ['Penerima wajib mencatat jumlah yang benar-benar diterima di sistem; selisih otomatis tercatat.'],
      signs: [['Dikirim (gudang)', await nameOf(tt.shippedBy)], ['Pengemudi', ''], ['Diterima (cabang)', await nameOf(tt.receivedBy)]],
    };
  }

  if (type === 'spb') {
    const [spb] = await db.select().from(paymentOrders).where(eq(paymentOrders.id, id)).limit(1);
    if (!spb) throw new HttpError(404, 'SPB tidak ditemukan');
    branchOk(spb.branchId);
    const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, spb.supplierId)).limit(1);
    const items = await db.select({ it: paymentOrderItems, inv: supplierInvoices }).from(paymentOrderItems).innerJoin(supplierInvoices, eq(supplierInvoices.id, paymentOrderItems.invoiceId)).where(eq(paymentOrderItems.spbId, spb.id));
    const br = await branchInfo(spb.branchId);
    const appr = await approvals('spb', spb.id);
    const MATCH: Record<string, string> = { matched: 'cocok PO', variance: 'SELISIH PO', no_po: 'tanpa PO' };
    return {
      kind: 'spb', title: 'SURAT PERINTAH BAYAR', number: spb.spbNo, date: spb.createdAt.toISOString(), currency: spb.currency, status: STATUS[spb.status] ?? spb.status.toUpperCase(),
      company: await company(br.countryCode), branch: br, party: { label: 'Dibayarkan kepada', name: `${sup.name} (${sup.code})` },
      lines: items.map((x) => ({ label: `Faktur ${x.inv.invoiceNo} / ${x.inv.supplierInvoiceNo} · jatuh tempo ${x.inv.dueDate} · ${MATCH[x.inv.matchStatus ?? ''] ?? '-'}`, amount: x.it.amount, note: x.inv.matchStatus === 'variance' ? x.inv.matchNote ?? undefined : undefined })),
      total: spb.amount, totalLabel: 'Jumlah dibayarkan',
      extras: [{ label: 'Cara bayar', value: spb.method === 'cash' ? 'Tunai oleh Kasir (kas shift)' : 'Transfer bank oleh Bookkeeping' },
        { label: 'Rekening tujuan', value: spb.method === 'transfer' ? `${spb.bankName ?? '-'} ${spb.accountNo ?? ''} a.n. ${spb.accountName ?? '-'}` : '-' },
        ...(spb.paidAt ? [{ label: 'Dibayar', value: `${spb.paidAt.toLocaleString('id-ID')} oleh ${await nameOf(spb.paidBy)}${spb.paidRef ? ` · ref ${spb.paidRef}` : ''}` }] : [])],
      officer: await nameOf(spb.paidBy), notes: [...(spb.note ? [spb.note] : []), ...(spb.decisionNote ? [`Catatan persetujuan: ${spb.decisionNote}`] : [])],
      approvals: [{ label: 'Dibuat Bookkeeping', name: await nameOf(spb.createdBy), at: spb.createdAt.toISOString(), note: null },
        ...(spb.requiredApprovals === 0 && spb.approvedAt ? [{ label: 'Disetujui otomatis (tidak melebihi batas persetujuan BM)', name: 'Sistem', at: spb.approvedAt.toISOString(), note: null }] : appr),
        ...(spb.paidAt ? [{ label: spb.method === 'cash' ? 'Dibayar tunai oleh Kasir' : 'Ditransfer oleh Bookkeeping', name: await nameOf(spb.paidBy), at: spb.paidAt.toISOString(), note: spb.paidRef }] : [])],
      signs: [['Dibuat', await nameOf(spb.createdBy)], ['Disetujui', appr.filter((a) => a.label.startsWith('Disetujui')).map((a) => a.name).join(' & ') || (spb.requiredApprovals ? '' : 'Otomatis')], ['Dibayar', await nameOf(spb.paidBy)]],
    };
  }

  // ap_payment
  const pb = aliasedTable(users, 'pb');
  const [row] = await db.select({ p: supplierPayments, inv: supplierInvoices, sup: suppliers, by: pb.fullName }).from(supplierPayments)
    .innerJoin(supplierInvoices, eq(supplierInvoices.id, supplierPayments.invoiceId)).innerJoin(suppliers, eq(suppliers.id, supplierInvoices.supplierId))
    .innerJoin(pb, eq(pb.id, supplierPayments.paidBy)).where(eq(supplierPayments.id, id)).limit(1);
  if (!row) throw new HttpError(404, 'Pembayaran tidak ditemukan');
  branchOk(row.p.branchId);
  const [spb] = row.p.paymentOrderId ? await db.select({ no: paymentOrders.spbNo }).from(paymentOrders).where(eq(paymentOrders.id, row.p.paymentOrderId)).limit(1) : [];
  const br = await branchInfo(row.p.branchId);
  const METHOD: Record<string, string> = { cash: 'Tunai', transfer: 'Transfer bank', claim_offset: 'Potong klaim pemasok' };
  return {
    kind: 'ap_payment', title: 'BUKTI PEMBAYARAN PEMASOK', number: row.p.paymentNo, date: row.p.paidAt.toISOString(), currency: row.inv.currency, status: 'DIBAYAR',
    company: await company(br.countryCode), branch: br, party: { label: 'Dibayarkan kepada', name: `${row.sup.name} (${row.sup.code})` },
    lines: [{ label: `Pembayaran faktur ${row.inv.invoiceNo} / ${row.inv.supplierInvoiceNo}`, amount: row.p.amount }], total: row.p.amount, totalLabel: 'Jumlah dibayarkan',
    extras: [{ label: 'Metode', value: `${METHOD[row.p.method] ?? row.p.method}${row.p.bankRef ? ` · ref ${row.p.bankRef}` : ''}` }, { label: 'Surat Perintah Bayar', value: spb?.no ?? '-' },
      { label: 'Sisa hutang faktur', value: num(Math.round((row.inv.total - row.inv.paidAmount) * 100) / 100) }],
    officer: row.by, notes: row.p.note ? [row.p.note] : [], signs: [['Penerima (pemasok)', ''], ['Dibayar oleh', row.by]],
  };
}
