import express, { Router } from 'express';
import { z } from 'zod';
import { asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { customers, users, walletKyc, wallets } from '../db/schema.js';
import { HttpError, parseBody } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { phoneMatch, requireCustomer } from '../lib/customer-auth.js';
import { requireStepUp } from '../lib/customer-security.js';
import { CUSTOMER_IMAGE_MAX, putCustomerImage, sendCustomerImage } from '../lib/customer-files.js';
import { createTopup, kycDraft, payFromWallet, reviewKyc, setWalletFrozen, submitKyc, walletSummary } from '../lib/wallet.js';
import { requireRole } from '../middleware/auth.js';
import { writeAudit } from '../lib/audit.js';

// ============================ Nasabah (Akun Saya → Dompet) ============================
export const customerWalletRouter = Router();
const cw = Router();
cw.use(requireCustomer);
customerWalletRouter.use('/customer/wallet', cw);

const myCustomerIds = async (phone: string) => (await db.select({ id: customers.id }).from(customers).where(phoneMatch(customers.phone, phone))).map((r) => r.id);

cw.get('/', async (req, res) => { res.json(await walletSummary(req.customer!.id)); });

/** Foto KYC dompet: kind = id (KTP) | selfie (selfie memegang KTP). Disimpan privat. */
cw.post('/kyc/photo', rateLimit('wallet-kyc-photo', 20, 600), express.raw({ type: () => true, limit: CUSTOMER_IMAGE_MAX }), async (req, res) => {
  const kind = z.enum(['id', 'selfie']).parse(req.query.kind);
  const k = await kycDraft(req.customer!.id);
  const { key } = await putCustomerImage(req.customer!.id, `wallet-kyc-${kind}`, req.body);
  await db.update(walletKyc).set(kind === 'id' ? { idPhotoKey: key } : { selfieKey: key }).where(eq(walletKyc.id, k.id));
  res.json({ ok: true });
});

cw.get('/kyc/photo/:kind', async (req, res) => {
  const kind = z.enum(['id', 'selfie']).parse(req.params.kind);
  const [k] = await db.select().from(walletKyc).where(eq(walletKyc.customerId, req.customer!.id)).orderBy(desc(walletKyc.createdAt)).limit(1);
  const key = kind === 'id' ? k?.idPhotoKey : k?.selfieKey;
  if (!key) throw new HttpError(404, 'Foto belum diunggah');
  await sendCustomerImage(res, key);
});

/** Ajukan KYC dompet — data identitas penting: wajib verifikasi MFA. */
cw.post('/kyc/submit', requireStepUp('wallet-kyc'), async (req, res) => {
  const b = parseBody(z.object({
    nik: z.string().trim().regex(/^\d{16}$/, 'NIK harus 16 digit'),
    fullName: z.string().trim().min(3, 'Nama sesuai KTP minimal 3 karakter').max(120),
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal lahir YYYY-MM-DD'),
  }), req.body);
  if (!req.customer!.phone.startsWith('62')) throw new HttpError(400, 'Dompet saat ini hanya untuk nasabah Indonesia');
  await submitKyc(req.customer!.id, b);
  res.json(await walletSummary(req.customer!.id));
});

cw.post('/topup', rateLimit('wallet-topup', 10, 600), async (req, res) => {
  const b = parseBody(z.object({ amount: z.number().int().positive(), method: z.enum(['va', 'qris']), bank: z.enum(['bca', 'bni', 'bri', 'permata']).nullish() }), req.body);
  const p = await createTopup(req.customer!.id, b.amount, b.method, b.bank ?? null);
  res.status(201).json({ payment: { paymentNo: p.paymentNo, amount: p.amount, method: p.method, bank: p.bank, vaNumber: p.vaNumber, qrString: p.qrString, qrUrl: p.qrUrl, payUrl: p.payUrl, expiresAt: p.expiresAt } });
});

/** Bayar pesanan / angsuran dari saldo dengan PIN transaksi. */
cw.post('/pay', rateLimit('wallet-pay', 20, 600), async (req, res) => {
  const b = parseBody(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('order'), orderId: z.uuid(), pin: z.string() }),
    z.object({ kind: z.literal('installment'), creditId: z.uuid(), amount: z.number().positive(), pin: z.string() }),
  ]), req.body);
  const ids = await myCustomerIds(req.customer!.phone);
  const { pin, ...target } = b;
  res.json(await payFromWallet(req.customer!.id, ids, req.customer!.phone, target, pin));
});

// ============================ Staf ============================
export const walletAdminRouter = Router();
const reviewer = requireRole('biz-mgr');
const viewer = requireRole('biz-mgr', 'finance');

walletAdminRouter.get('/wallet-admin/kyc', reviewer, async (req, res) => {
  const status = z.enum(['submitted', 'approved', 'rejected']).default('submitted').parse(req.query.status);
  const rows = await db.select({ k: walletKyc, phone: customers.phone, customerNo: customers.customerNo, profileName: customers.fullName, reviewer: users.fullName })
    .from(walletKyc).innerJoin(customers, eq(customers.id, walletKyc.customerId)).leftJoin(users, eq(users.id, walletKyc.reviewedBy))
    .where(eq(walletKyc.status, status)).orderBy(status === 'submitted' ? asc(walletKyc.submittedAt) : desc(walletKyc.reviewedAt)).limit(100);
  res.json({ items: rows.map(({ k, ...r }) => ({ id: k.id, status: k.status, nik: k.nik, fullName: k.fullName, birthDate: k.birthDate, submittedAt: k.submittedAt, reviewedAt: k.reviewedAt, rejectReason: k.rejectReason, ...r })) });
});

walletAdminRouter.get('/wallet-admin/kyc/:id/photo/:kind', reviewer, async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const kind = z.enum(['id', 'selfie', 'avatar']).parse(req.params.kind);
  const [k] = await db.select({ k: walletKyc, avatar: customers.avatarKey }).from(walletKyc).innerJoin(customers, eq(customers.id, walletKyc.customerId)).where(eq(walletKyc.id, id));
  const key = !k ? null : kind === 'id' ? k.k.idPhotoKey : kind === 'selfie' ? k.k.selfieKey : k.avatar;
  if (!key) throw new HttpError(404, 'Foto tidak ada');
  await writeAudit(req, { action: 'wallet_kyc.view_photo', entityType: 'wallet_kyc', entityId: id, after: { kind } });
  await sendCustomerImage(res, key);
});

walletAdminRouter.post('/wallet-admin/kyc/:id/:decision', reviewer, async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const decision = z.enum(['approve', 'reject']).parse(req.params.decision);
  const b = parseBody(z.object({ reason: z.string().trim().max(500).optional() }), req.body ?? {});
  const r = await reviewKyc(req.user!, id, decision, b.reason);
  await writeAudit(req, { action: `wallet_kyc.${decision}`, entityType: 'wallet_kyc', entityId: id, after: { reason: b.reason } });
  res.json(r);
});

walletAdminRouter.get('/wallet-admin/wallets', viewer, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const where = q ? or(ilike(wallets.walletNo, `%${q}%`), ilike(customers.fullName, `%${q}%`), ilike(customers.phone, `%${q.replace(/^0/, '')}%`)) : undefined;
  const rows = await db.select({ walletNo: wallets.walletNo, status: wallets.status, balance: wallets.balance, frozenReason: wallets.frozenReason, updatedAt: wallets.updatedAt, fullName: customers.fullName, phone: customers.phone, customerNo: customers.customerNo })
    .from(wallets).innerJoin(customers, eq(customers.id, wallets.customerId)).where(where).orderBy(desc(wallets.balance)).limit(200);
  const [tot] = await db.select({ n: sql<number>`count(*)::int`, total: sql<number>`coalesce(sum(${wallets.balance}),0)::float` }).from(wallets);
  res.json({ wallets: rows, totalWallets: tot.n, totalBalance: tot.total });
});

walletAdminRouter.post('/wallet-admin/wallets/:walletNo/:action', reviewer, async (req, res) => {
  const action = z.enum(['freeze', 'unfreeze']).parse(req.params.action);
  const b = parseBody(z.object({ reason: z.string().trim().max(300).optional() }), req.body ?? {});
  if (action === 'freeze' && !b.reason) throw new HttpError(400, 'Isi alasan pembekuan');
  const w = await setWalletFrozen(req.user!, z.string().min(3).max(24).parse(req.params.walletNo), action === 'freeze', b.reason);
  await writeAudit(req, { action: `wallet.${action}`, entityType: 'wallet', entityId: w.id, after: { walletNo: w.walletNo, reason: b.reason } });
  res.json({ ok: true, status: w.status });
});

