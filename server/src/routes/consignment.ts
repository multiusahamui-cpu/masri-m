import { Router } from 'express';
import { z } from 'zod';
import { parseBody } from '../lib/http.js';
import { requireRole } from '../middleware/auth.js';
import { writeAudit } from '../lib/audit.js';
import { consignmentLotsView, receiveConsignment, returnConsignment, settleConsignment, unbilledConsignment } from '../lib/consignment.js';

/** Konsinyasi: terima titipan pemasok, retur yang tak laku, tagihan atas titipan yang terjual. */
export const consignmentRouter = Router();

const VIEW = requireRole('warehouse', 'admin', 'biz-mgr', 'finance', 'super-admin', 'branch-manager', 'branch-admin');
const OPERATE = requireRole('warehouse', 'branch-admin');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD');
const countryOf = (q: unknown) => z.enum(['ID', 'MY', 'BN']).catch('ID').parse(String(q ?? 'ID').toUpperCase());

consignmentRouter.get('/consignment/lots', VIEW, async (req, res) => {
  const u = req.user!;
  const branchScoped = ['branch-manager', 'branch-admin'].includes(u.roleCode);
  res.json(await consignmentLotsView({
    country: branchScoped ? u.branch!.countryCode : countryOf(req.query.country), branchId: branchScoped ? u.branch!.id : null,
    supplierId: typeof req.query.supplierId === 'string' && req.query.supplierId ? z.uuid().parse(req.query.supplierId) : null,
    status: req.query.status === 'all' ? 'all' : 'open',
  }));
});

consignmentRouter.post('/consignment/receipts', OPERATE, async (req, res) => {
  const b = parseBody(z.object({
    supplierId: z.uuid('Pilih pemasok'), supplierRef: z.string().trim().max(64).nullish(), note: z.string().trim().max(500).nullish(), returnBy: dateStr.nullish(),
    items: z.array(z.object({ productId: z.uuid(), qty: z.number().int().positive('Jumlah harus lebih dari 0').max(100000), unitCost: z.number().positive('Isi harga konsinyasi per unit') })).min(1, 'Minimal satu barang').max(100),
  }), req.body);
  const lots = await receiveConsignment(req.user!, b);
  await writeAudit(req, { action: 'consignment.receive', entityType: 'consignment', entityId: lots[0]?.id, after: { lots: lots.map((l) => l.lotNo), ...b } });
  res.status(201).json({ lots });
});

consignmentRouter.post('/consignment/lots/:id/return', OPERATE, async (req, res) => {
  const b = parseBody(z.object({ qty: z.number().int().positive('Jumlah harus lebih dari 0'), note: z.string().trim().max(500).nullish() }), req.body);
  const ret = await returnConsignment(req.user!, z.uuid().parse(req.params.id), b);
  await writeAudit(req, { action: 'consignment.return', entityType: 'consignment', entityId: ret.lotId, after: ret });
  res.status(201).json({ return: ret });
});

consignmentRouter.get('/consignment/unbilled', requireRole('finance', 'biz-mgr'), async (req, res) => {
  res.json({ suppliers: await unbilledConsignment(countryOf(req.query.country)) });
});

consignmentRouter.post('/consignment/settle', requireRole('finance'), async (req, res) => {
  const b = parseBody(z.object({
    supplierId: z.uuid(), upTo: dateStr, supplierInvoiceNo: z.string().trim().min(2, 'Isi nomor faktur pemasok').max(64), invoiceDate: dateStr, dueDate: dateStr.nullish(),
    tax: z.number().min(0).default(0), note: z.string().trim().max(300).nullish(),
  }), req.body);
  const r = await settleConsignment(req.user!, b);
  await writeAudit(req, { action: 'consignment.settle', entityType: 'supplier_invoice', entityId: r.invoice.id, after: { invoiceNo: r.invoice.invoiceNo, units: r.units, amount: r.amount } });
  res.status(201).json(r);
});
