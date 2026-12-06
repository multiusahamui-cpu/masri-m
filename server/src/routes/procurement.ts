import { Router } from 'express';
import { z } from 'zod';
import { parseBody } from '../lib/http.js';
import { requireRole } from '../middleware/auth.js';
import { writeAudit } from '../lib/audit.js';
import {
  cancelPaymentOrder, cancelPurchaseOrder, closePurchaseOrder, createPaymentOrder, createPurchaseOrder, decideDocument, listPaymentOrders, listPurchaseOrders, payPaymentOrder,
} from '../lib/procurement.js';

/** Purchase Order, Surat Perintah Bayar, dan persetujuan Business Manager. */
export const procurementRouter = Router();

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD');
const countryOf = (q: unknown) => z.enum(['ID', 'MY', 'BN']).catch('ID').parse(String(q ?? 'ID').toUpperCase());
const idParam = (v: unknown) => z.uuid().parse(v);

// ---------------- Purchase Order ----------------
procurementRouter.get('/purchase-orders', requireRole('warehouse', 'admin', 'biz-mgr', 'finance', 'super-admin'), async (req, res) => {
  const u = req.user!;
  res.json({ purchaseOrders: await listPurchaseOrders({
    country: u.roleCode === 'warehouse' ? u.branch!.countryCode : countryOf(req.query.country),
    branchId: u.roleCode === 'warehouse' ? u.branch!.id : null, status: typeof req.query.status === 'string' ? req.query.status : null,
  }) });
});
procurementRouter.post('/purchase-orders', requireRole('warehouse', 'admin', 'biz-mgr'), async (req, res) => {
  const b = parseBody(z.object({
    supplierId: z.uuid('Pilih pemasok'), branchId: z.uuid().nullish(), expectedDate: dateStr.nullish(), note: z.string().trim().max(500).nullish(),
    items: z.array(z.object({ productId: z.uuid(), qty: z.number().int().positive('Jumlah harus lebih dari 0'), unitCost: z.number().positive('Isi harga beli per unit') })).min(1, 'Minimal satu barang').max(100),
  }), req.body);
  const po = await createPurchaseOrder(req.user!, b);
  await writeAudit(req, { action: 'po.create', entityType: 'purchase_order', entityId: po.id, after: { ...po, items: b.items } });
  res.status(201).json({ purchaseOrder: po });
});
procurementRouter.post('/purchase-orders/:id/cancel', requireRole('warehouse', 'admin', 'biz-mgr'), async (req, res) => {
  const { reason } = parseBody(z.object({ reason: z.string().trim().min(3, 'Isi alasan') }), req.body);
  const po = await cancelPurchaseOrder(req.user!, idParam(req.params.id), reason);
  await writeAudit(req, { action: 'po.cancel', entityType: 'purchase_order', entityId: po.id, after: po });
  res.json({ purchaseOrder: po });
});
procurementRouter.post('/purchase-orders/:id/close', requireRole('warehouse', 'admin', 'biz-mgr'), async (req, res) => {
  const { reason } = parseBody(z.object({ reason: z.string().trim().min(3, 'Isi alasan') }), req.body);
  const po = await closePurchaseOrder(req.user!, idParam(req.params.id), reason);
  await writeAudit(req, { action: 'po.close', entityType: 'purchase_order', entityId: po.id, after: po });
  res.json({ purchaseOrder: po });
});

// ---------------- Surat Perintah Bayar ----------------
procurementRouter.get('/payment-orders', requireRole('finance', 'biz-mgr', 'cashier', 'super-admin'), async (req, res) => {
  const u = req.user!;
  const cashier = u.roleCode === 'cashier';
  res.json({ paymentOrders: await listPaymentOrders({
    country: cashier ? u.branch!.countryCode : countryOf(req.query.country), branchId: cashier ? u.branch!.id : null,
    status: cashier ? 'approved' : typeof req.query.status === 'string' ? req.query.status : null, method: cashier ? 'cash' : null,
  }) });
});
procurementRouter.post('/payment-orders', requireRole('finance'), async (req, res) => {
  const b = parseBody(z.object({
    items: z.array(z.object({ invoiceId: z.uuid(), amount: z.number().positive() })).min(1, 'Pilih minimal satu faktur').max(50),
    method: z.enum(['transfer', 'cash']), note: z.string().trim().max(500).nullish(),
  }), req.body);
  const spb = await createPaymentOrder(req.user!, b);
  await writeAudit(req, { action: 'spb.create', entityType: 'payment_order', entityId: spb.id, after: { ...spb, items: b.items } });
  res.status(201).json({ paymentOrder: spb });
});
procurementRouter.post('/payment-orders/:id/pay', requireRole('finance', 'cashier'), async (req, res) => {
  const b = parseBody(z.object({ bankRef: z.string().trim().max(64).nullish(), paidAt: dateStr.nullish(), note: z.string().trim().max(300).nullish() }), req.body);
  const r = await payPaymentOrder(req.user!, idParam(req.params.id), b);
  await writeAudit(req, { action: 'spb.pay', entityType: 'payment_order', entityId: r.paymentOrder.id, after: { spbNo: r.paymentOrder.spbNo, payments: r.payments.map((p) => p.paymentNo), bankRef: b.bankRef } });
  res.json(r);
});
procurementRouter.post('/payment-orders/:id/cancel', requireRole('finance', 'biz-mgr'), async (req, res) => {
  const { reason } = parseBody(z.object({ reason: z.string().trim().min(3, 'Isi alasan') }), req.body);
  const spb = await cancelPaymentOrder(req.user!, idParam(req.params.id), reason);
  await writeAudit(req, { action: 'spb.cancel', entityType: 'payment_order', entityId: spb.id, after: spb });
  res.json({ paymentOrder: spb });
});

// ---------------- Persetujuan Business Manager ----------------
procurementRouter.post('/approvals/:docType/:id', requireRole('biz-mgr'), async (req, res) => {
  const docType = z.enum(['po', 'spb']).parse(req.params.docType);
  const b = parseBody(z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).nullish() }), req.body);
  const r = await decideDocument(req.user!, docType, idParam(req.params.id), b.decision, b.note ?? null);
  await writeAudit(req, { action: `${docType}.${b.decision}`, entityType: docType === 'po' ? 'purchase_order' : 'payment_order', entityId: String(req.params.id), after: { ...r, note: b.note } });
  res.json(r);
});
