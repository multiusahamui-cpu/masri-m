import express, { Router } from 'express';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { customers } from '../db/schema.js';
import { HttpError, parseBody } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireCustomer } from '../lib/customer-auth.js';
import { CUSTOMER_IMAGE_MAX, putCustomerImage, sendCustomerImage } from '../lib/customer-files.js';

/** Profil Akun Saya: foto (selfie), data pribadi umum, alamat KTP & domisili, lokasi (atas izin nasabah). */
export const customerProfileRouter = Router();
const auth = Router();
auth.use(requireCustomer);
customerProfileRouter.use('/customer/profile', auth);

const me = async (id: string) => (await db.select().from(customers).where(eq(customers.id, id)).limit(1))[0];

/** Data profil lengkap untuk halaman Profil. */
export const profileView = (c: typeof customers.$inferSelect) => ({
  avatarUrl: c.avatarKey ? `/api/customer/profile/avatar?v=${c.avatarUpdatedAt?.getTime() ?? 0}` : null,
  gender: c.gender, birthPlace: c.birthPlace, birthDate: c.birthDate, maritalStatus: c.maritalStatus, occupation: c.occupation, employer: c.employer,
  address: c.address, city: c.city,
  domicile: { sameAsId: c.domicileSameAsId, address: c.domicileAddress, village: c.domicileVillage, district: c.domicileDistrict, city: c.domicileCity, province: c.domicileProvince, postalCode: c.domicilePostalCode },
  geo: c.geoLat != null && c.geoLng != null ? { lat: c.geoLat, lng: c.geoLng, accuracyM: c.geoAccuracyM, capturedAt: c.geoCapturedAt } : null,
  kycLocked: c.kycStatus === 'verified',
});

auth.get('/', async (req, res) => { res.json(profileView(await me(req.customer!.id))); });

// ----- Foto profil (selfie) -----
auth.post('/avatar', rateLimit('cust-avatar', 10, 600), express.raw({ type: () => true, limit: CUSTOMER_IMAGE_MAX }), async (req, res) => {
  const { key } = await putCustomerImage(req.customer!.id, 'avatar', req.body);
  const [c] = await db.update(customers).set({ avatarKey: key, avatarUpdatedAt: new Date() }).where(eq(customers.id, req.customer!.id)).returning();
  res.json({ avatarUrl: profileView(c).avatarUrl });
});

auth.get('/avatar', async (req, res) => {
  const c = await me(req.customer!.id);
  if (!c.avatarKey) throw new HttpError(404, 'Belum ada foto profil');
  await sendCustomerImage(res, c.avatarKey);
});

auth.post('/avatar/remove', async (req, res) => {
  await db.update(customers).set({ avatarKey: null, avatarUpdatedAt: new Date() }).where(eq(customers.id, req.customer!.id));
  res.json({ ok: true });
});

// ----- Data pribadi, alamat, domisili, lokasi -----
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const profileSchema = z.object({
  gender: z.enum(['male', 'female']).nullish(),
  birthPlace: text(80),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal lahir YYYY-MM-DD').nullish(),
  maritalStatus: z.enum(['single', 'married', 'divorced', 'widowed']).nullish(),
  occupation: text(80), employer: text(120),
  address: z.string().trim().max(300).optional(), city: z.string().trim().max(80).optional(),
  domicile: z.object({
    sameAsId: z.boolean(),
    address: text(300), village: text(80), district: text(80), city: text(80), province: text(80),
    postalCode: z.string().trim().regex(/^[A-Za-z0-9 -]{4,10}$/, 'Kode pos tidak valid').nullish().or(z.literal('').transform(() => null)),
  }).optional(),
  geo: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100_000) }).nullable().optional(),
});

auth.patch('/', async (req, res) => {
  const b = parseBody(profileSchema, req.body);
  const c = await me(req.customer!.id);
  // Data identitas yang sudah diverifikasi KYC tidak bisa diubah sendiri
  if (c.kycStatus === 'verified') {
    const locked = (['gender', 'birthPlace', 'birthDate'] as const).filter((k) => b[k] !== undefined && (b[k] ?? null) !== (c[k] ?? null));
    if (locked.length) throw new HttpError(409, 'Data identitas sudah terverifikasi KYC. Hubungi cabang untuk perubahan');
  }
  if (b.birthDate) {
    const age = (Date.now() - new Date(`${b.birthDate}T00:00:00Z`).getTime()) / (365.25 * 86400_000);
    if (!(age >= 17 && age <= 100)) throw new HttpError(400, 'Tanggal lahir tidak valid (usia 17–100 tahun)');
  }
  const set: Partial<typeof customers.$inferInsert> = {};
  for (const k of ['gender', 'birthPlace', 'birthDate', 'maritalStatus', 'occupation', 'employer'] as const) if (b[k] !== undefined) (set as Record<string, unknown>)[k] = b[k];
  if (b.address !== undefined) set.address = b.address;
  if (b.city !== undefined) set.city = b.city;
  if (b.domicile) {
    const d = b.domicile;
    if (!d.sameAsId && !(d.address && d.city)) throw new HttpError(400, 'Lengkapi alamat & kota domisili');
    Object.assign(set, d.sameAsId
      ? { domicileSameAsId: true, domicileAddress: null, domicileVillage: null, domicileDistrict: null, domicileCity: null, domicileProvince: null, domicilePostalCode: null }
      : { domicileSameAsId: false, domicileAddress: d.address, domicileVillage: d.village, domicileDistrict: d.district, domicileCity: d.city, domicileProvince: d.province, domicilePostalCode: d.postalCode ?? null });
  }
  if (b.geo === null) Object.assign(set, { geoLat: null, geoLng: null, geoAccuracyM: null, geoCapturedAt: null });
  else if (b.geo) Object.assign(set, { geoLat: Math.round(b.geo.lat * 1e6) / 1e6, geoLng: Math.round(b.geo.lng * 1e6) / 1e6, geoAccuracyM: Math.round(b.geo.accuracyM), geoCapturedAt: new Date() });
  const [after] = Object.keys(set).length ? await db.update(customers).set(set).where(eq(customers.id, c.id)).returning() : [c];
  res.json(profileView(after));
});
