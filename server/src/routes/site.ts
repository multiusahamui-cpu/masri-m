import { Router } from 'express';
import { z } from 'zod';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { branches, siteContent } from '../db/schema.js';
import { HttpError, parseBody } from '../lib/http.js';
import { getConfig } from '../lib/config.js';
import { serviceStatus, upcomingHolidays, type Holiday, type WeeklyHours } from '../lib/service-hours.js';
import { defaultBlock, siteContentFor } from '../lib/site-content.js';
import { SITE_CONTENT_KEYS, type Lang } from '../config/site-content-defaults.js';
import { requireRole } from '../middleware/auth.js';
import { writeAudit } from '../lib/audit.js';
import { getStorage, sniffType } from '../lib/storage.js';

const COUNTRY = z.enum(['ID', 'MY', 'BN']);
const LANG = z.enum(['id', 'ms', 'en']);

/** Jam layanan, status Buka/Tutup, hari libur, kontak untuk satu negara. */
export async function serviceInfo(country: string) {
  const [hours, holidays, tz, wa, email, legalName, legalAddress] = await Promise.all([
    getConfig<WeeklyHours>('general.service_hours', country), getConfig<Holiday[]>('general.holidays', country), getConfig<string>('general.timezone', country),
    getConfig<string>('general.support_whatsapp', country), getConfig<string>('general.support_email', country),
    getConfig<string>('general.legal_name', country), getConfig<string>('general.legal_address', country),
  ]);
  const timezone = tz || 'Asia/Jakarta';
  return {
    timezone, hours, status: serviceStatus(hours, holidays ?? [], timezone), holidays: upcomingHolidays(holidays ?? [], timezone),
    contact: { whatsapp: wa || null, email: email || null, legalName: legalName || null, legalAddress: legalAddress || null },
    allHolidays: holidays ?? [],
  };
}

// ============================ Publik ============================
export const publicSiteRouter = Router();

/** Semua info website dalam satu panggilan: status layanan, kontak, cabang, konten (cara memesan, FAQ, janji layanan, kebijakan). */
publicSiteRouter.get('/public/site', async (req, res) => {
  const country = COUNTRY.catch('ID').parse(req.query.country);
  const lang = LANG.catch('id').parse(req.query.lang) as Lang;
  const info = await serviceInfo(country);
  const rows = await db.select().from(branches).where(and(eq(branches.countryCode, country), eq(branches.isActive, true)))
    .orderBy(sql`${branches.type} = 'head_office'`, asc(branches.city), asc(branches.name));
  const branchList = rows.map((b) => {
    const hours = (b.openingHours as WeeklyHours | null) ?? info.hours;
    return {
      id: b.id, name: b.name, type: b.type, city: b.city, address: b.address, postalCode: b.postalCode, phone: b.phone,
      whatsapp: b.whatsapp, mapsUrl: b.mapsUrl, hours, ownHours: !!b.openingHours, status: serviceStatus(hours, info.allHolidays, info.timezone),
    };
  });
  const { allHolidays: _h, ...service } = info;
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ country, lang, service, branches: branchList, content: await siteContentFor(country, lang) });
});

/** Foto produk publik (hanya awalan product/; file nasabah tetap privat). Nama file acak -> boleh di-cache lama. */
publicSiteRouter.get('/public/media/product/:pid/:file', async (req, res) => {
  const pid = z.uuid().parse(req.params.pid);
  const file = z.string().regex(/^[0-9a-f-]{36}\.(jpg|png|webp)$/).parse(req.params.file);
  let data: Buffer;
  try { data = await getStorage().get(`product/${pid}/${file}`); } catch { throw new HttpError(404, 'Foto tidak ditemukan'); }
  res.set({ 'Content-Type': sniffType(data) ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
});

// ============================ Marketing: editor konten ============================
export const siteContentAdminRouter = Router();
const EDIT = requireRole('marketing', 'super-admin');
const READ = requireRole('marketing', 'super-admin', 'biz-mgr');

const ITEM_FIELDS: Record<string, string[]> = { steps: ['title', 'desc'], promises: ['title', 'desc'], faq: ['cat', 'q', 'a'], compare: ['aspect', 'cash', 'credit'] };

siteContentAdminRouter.get('/marketing/site-content', READ, async (req, res) => {
  const country = COUNTRY.parse(req.query.country ?? 'ID');
  const lang = LANG.parse(req.query.lang ?? 'id') as Lang;
  const rows = await db.select().from(siteContent).where(and(eq(siteContent.countryCode, country), eq(siteContent.lang, lang)));
  const over = new Map(rows.map((r) => [r.key, r]));
  res.json({
    country, lang,
    blocks: Object.entries(SITE_CONTENT_KEYS).map(([key, meta]) => {
      const o = over.get(key);
      return { key, ...meta, fields: ITEM_FIELDS[meta.kind] ?? [], default: defaultBlock(key, lang),
        override: o ? { title: o.title, body: o.body, items: o.items, updatedAt: o.updatedAt } : null };
    }),
  });
});

siteContentAdminRouter.put('/marketing/site-content/:key', EDIT, async (req, res) => {
  const key = req.params.key as string;
  const meta = SITE_CONTENT_KEYS[key];
  if (!meta) throw new HttpError(404, 'Kunci konten tidak dikenal');
  const fields = ITEM_FIELDS[meta.kind] ?? [];
  const item = z.object(Object.fromEntries(fields.map((f) => [f, z.string().trim().min(1, `Kolom ${f} wajib diisi`).max(f === 'a' || f === 'desc' ? 1200 : 200)])));
  const b = parseBody(z.object({
    country: COUNTRY, lang: LANG,
    title: z.string().trim().min(1).max(120),
    body: meta.kind === 'text' ? z.string().trim().min(1).max(5000) : z.undefined().optional(),
    items: meta.kind === 'text' ? z.undefined().optional() : z.array(item).min(1, 'Minimal 1 butir').max(40),
  }), req.body);
  const values = { key, countryCode: b.country, lang: b.lang, title: b.title, body: b.body ?? null, items: (b.items as Record<string, string>[] | undefined) ?? null, updatedBy: req.user!.id, updatedAt: new Date() };
  await db.insert(siteContent).values(values).onConflictDoUpdate({ target: [siteContent.key, siteContent.countryCode, siteContent.lang], set: values });
  await writeAudit(req, { action: 'site_content.update', entityType: 'site_content', entityId: `${key}:${b.country}:${b.lang}`, after: { title: b.title } });
  res.json({ ok: true });
});

/** Kembalikan ke isi bawaan. */
siteContentAdminRouter.delete('/marketing/site-content/:key', EDIT, async (req, res) => {
  const key = req.params.key as string;
  const country = COUNTRY.parse(req.query.country);
  const lang = LANG.parse(req.query.lang);
  await db.delete(siteContent).where(and(eq(siteContent.key, key), eq(siteContent.countryCode, country), eq(siteContent.lang, lang)));
  await writeAudit(req, { action: 'site_content.reset', entityType: 'site_content', entityId: `${key}:${country}:${lang}` });
  res.json({ ok: true });
});
