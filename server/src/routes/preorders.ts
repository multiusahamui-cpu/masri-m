import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { writeAudit } from '../lib/audit.js';
import { allocatePreorders, preorderQueue } from '../lib/preorder.js';

/** Antrean pre-order: kebutuhan barang per produk & daftar order yang menunggu stok. */
export const preordersRouter = Router();

const VIEW = requireRole('warehouse', 'admin', 'biz-mgr', 'super-admin', 'branch-manager', 'branch-admin', 'support');
const RUN = requireRole('warehouse', 'admin', 'biz-mgr');

preordersRouter.get('/preorders', VIEW, async (req, res) => {
  const u = req.user!;
  const branchScoped = ['branch-manager', 'branch-admin'].includes(u.roleCode);
  const country = branchScoped ? u.branch!.countryCode : z.enum(['ID', 'MY', 'BN']).catch('ID').parse(String(req.query.country ?? 'ID').toUpperCase());
  res.json(await preorderQueue({ country, branchId: branchScoped ? u.branch!.id : null }));
});

/** Jalankan alokasi sekarang (biasanya otomatis setelah barang diterima & tiap 5 menit). */
preordersRouter.post('/preorders/allocate', RUN, async (req, res) => {
  const r = await allocatePreorders();
  if (r.ready || r.partial) await writeAudit(req, { action: 'preorder.allocate', entityType: 'order', after: r });
  res.json(r);
});
