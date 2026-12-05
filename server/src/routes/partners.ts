import { Router } from 'express';
import { z } from 'zod';
import { and, asc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../db/client.js';
import { suppliers } from '../db/schema.js';
import { HttpError, parseBody } from '../lib/http.js';
import { requireRole } from '../middleware/auth.js';
import { writeAudit } from '../lib/audit.js';

/**
 * Mitra B2B: direktori principal, distributor & grosir untuk pengadaan tanpa modal besar.
 * Memakai tabel pemasok yang sama dengan faktur/hutang — mitra "active" otomatis menjadi pemasok aktif.
 */
export const partnersRouter = Router();
const READ = requireRole('biz-mgr', 'finance', 'admin', 'warehouse', 'super-admin');
// System Admin ikut mengelola: produk baru sering datang dari pemasok/toko baru yang perlu dicatat sumbernya.
const EDIT = requireRole('biz-mgr', 'finance', 'admin');

export const PARTNER_TYPES = ['principal', 'distributor', 'wholesaler', 'retailer'] as const;
export const PARTNER_STATUS = ['prospect', 'contacted', 'negotiating', 'active', 'rejected'] as const;
export const SCHEMES = ['preorder', 'dropship', 'consignment', 'affiliate', 'stock'] as const;

const cols = {
  id: suppliers.id, code: suppliers.code, name: suppliers.name, partnerType: suppliers.partnerType, brands: suppliers.brands, region: suppliers.region, city: suppliers.city,
  address: suppliers.address, phone: suppliers.phone, whatsapp: suppliers.whatsapp, email: suppliers.email, website: suppliers.website, contactName: suppliers.contactName,
  schemes: suppliers.schemes, partnerStatus: suppliers.partnerStatus, nextFollowUp: suppliers.nextFollowUp, verified: suppliers.verified, sourceUrl: suppliers.sourceUrl,
  notes: suppliers.notes, isActive: suppliers.isActive, paymentTermsDays: suppliers.paymentTermsDays, updatedAt: suppliers.updatedAt,
};

async function list(q: { q?: string; status?: string; type?: string; region?: string }) {
  const where: SQL[] = [];
  if (q.q) where.push(or(ilike(suppliers.name, `%${q.q}%`), ilike(suppliers.code, `%${q.q}%`), sql`${suppliers.brands}::text ilike ${`%${q.q}%`}`)!);
  if (q.status) where.push(eq(suppliers.partnerStatus, q.status));
  if (q.type) where.push(eq(suppliers.partnerType, q.type));
  if (q.region) where.push(ilike(suppliers.region, `%${q.region}%`));
  return db.select(cols).from(suppliers).where(where.length ? and(...where) : undefined)
    .orderBy(sql`case ${suppliers.partnerType} when 'distributor' then 0 when 'wholesaler' then 1 when 'principal' then 2 else 3 end`, asc(suppliers.region), asc(suppliers.name));
}

const filterSchema = z.object({ q: z.string().trim().max(80).optional(), status: z.enum(PARTNER_STATUS).optional(), type: z.enum(PARTNER_TYPES).optional(), region: z.string().trim().max(60).optional() });

partnersRouter.get('/partners', READ, async (req, res) => {
  const rows = await list(filterSchema.parse(req.query));
  const summary = Object.fromEntries(PARTNER_STATUS.map((s) => [s, rows.filter((r) => r.partnerStatus === s).length]));
  res.json({ partners: rows, summary });
});

/** File tabel distributor (CSV, bisa dibuka di Excel / Google Sheets). */
partnersRouter.get('/partners/export.csv', READ, async (req, res) => {
  const rows = await list(filterSchema.parse(req.query));
  const head = ['Kode', 'Nama', 'Jenis', 'Merek', 'Wilayah', 'Kota', 'Alamat', 'Telepon', 'WhatsApp', 'Email', 'Website', 'Kontak', 'Skema', 'Status', 'Follow-up', 'Terverifikasi', 'Sumber', 'Catatan'];
  const esc = (v: unknown) => { const s = v == null ? '' : Array.isArray(v) ? v.join('; ') : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = rows.map((r) => [r.code, r.name, r.partnerType, r.brands, r.region, r.city, r.address, r.phone, r.whatsapp, r.email, r.website, r.contactName, r.schemes, r.partnerStatus, r.nextFollowUp, r.verified ? 'ya' : 'belum', r.sourceUrl, r.notes].map(esc).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="mitra-b2b-masri-m-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('﻿' + [head.join(','), ...lines].join('\r\n')); // BOM agar Excel membaca UTF-8
});

const phone = z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/, 'Format nomor tidak valid').nullish().or(z.literal('').transform(() => null));
const editable = z.object({
  name: z.string().trim().min(3).max(160), partnerType: z.enum(PARTNER_TYPES), brands: z.array(z.string().trim().min(1).max(40)).max(30),
  region: z.string().trim().max(60), city: z.string().trim().max(60), address: z.string().trim().max(300),
  phone, whatsapp: phone, email: z.email('Email tidak valid').nullish().or(z.literal('').transform(() => null)),
  website: z.url('Website tidak valid').nullish().or(z.literal('').transform(() => null)), contactName: z.string().trim().max(120).nullish(),
  schemes: z.array(z.enum(SCHEMES)).max(5), partnerStatus: z.enum(PARTNER_STATUS),
  nextFollowUp: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal YYYY-MM-DD').nullish().or(z.literal('').transform(() => null)),
  verified: z.boolean(), notes: z.string().trim().max(2000), paymentTermsDays: z.number().int().min(0).max(180),
});

partnersRouter.post('/partners', EDIT, async (req, res) => {
  const b = parseBody(editable.partial({ brands: true, region: true, city: true, address: true, schemes: true, partnerStatus: true, verified: true, notes: true, paymentTermsDays: true }), req.body);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(suppliers);
  const code = `M-${String(n + 1).padStart(4, '0')}`;
  const [row] = await db.insert(suppliers).values({ ...b, code, countryCode: 'ID', isActive: b.partnerStatus === 'active' }).returning();
  await writeAudit(req, { action: 'partner.create', entityType: 'supplier', entityId: row.id, after: { code, name: row.name } });
  res.status(201).json({ partner: row });
});

partnersRouter.patch('/partners/:id', EDIT, async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const b = parseBody(editable.partial().refine((v) => Object.keys(v).length > 0, 'Tidak ada perubahan'), req.body);
  const [before] = await db.select(cols).from(suppliers).where(eq(suppliers.id, id)).limit(1);
  if (!before) throw new HttpError(404, 'Mitra tidak ditemukan');
  // Kerja sama disepakati -> pemasok aktif (bisa dipakai penerimaan barang & faktur); ditolak -> nonaktif
  const active = b.partnerStatus === 'active' ? { isActive: true } : b.partnerStatus === 'rejected' ? { isActive: false } : {};
  const [after] = await db.update(suppliers).set({ ...b, ...active, updatedAt: new Date() }).where(eq(suppliers.id, id)).returning();
  await writeAudit(req, { action: 'partner.update', entityType: 'supplier', entityId: id, before: { partnerStatus: before.partnerStatus }, after: b });
  res.json({ partner: after });
});
