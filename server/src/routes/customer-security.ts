import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { customerDevices, customers } from '../db/schema.js';
import { HttpError, parseBody } from '../lib/http.js';
import { rateLimit, overLimit } from '../lib/ratelimit.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../lib/security.js';
import { clearCustomerCookie, normPhone, requireCustomer, setCustomerCookie, validPhone } from '../lib/customer-auth.js';
import {
  DEVICE_COOKIE, MFA_METHODS, assertNotLocked, challengeRecipient, currentDeviceHash, customerById, customerPasswordProblem, effectiveChannel,
  isTrustedDevice, maskEmail, maskPhone, pinProblem, primaryByPhone, readMfaToken, recordCustomerFailure, requireStepUp, sendChallenge, signMfaToken,
  signStepUp, trustDevice, verifyChallenge, type CustomerRow, type MfaChannel,
} from '../lib/customer-security.js';
import { newBackupCodes, newTotpSecret, openSecret, otpauthUri, sealSecret, verifyTotp } from '../lib/totp.js';

/** Keamanan Akun Saya: login password + MFA perangkat baru, lupa password, pengaturan (password, PIN, MFA, email, perangkat). */
export const customerSecurityRouter = Router();
const r = customerSecurityRouter;

const COUNTRY = z.enum(['ID', 'MY', 'BN']).default('ID');
const code = z.string().trim().min(6).max(12);

async function login(req: Request, res: Response, c: CustomerRow, trust: boolean, viaCode = true) {
  const [after] = await db.update(customers).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(customers.id, c.id)).returning();
  if (trust) await trustDevice(req, res, c.id);
  setCustomerCookie(res, { id: c.id, phone: (c.phone ?? '').replace(/\D/g, ''), sv: after.sessionVersion }, { mfa: viaCode });
}

const challengeOut = (c: CustomerRow, ch: Awaited<ReturnType<typeof sendChallenge>>, purpose: string) =>
  ({ mfaToken: signMfaToken(c, ch.challengeId, purpose), channel: ch.channel, sentTo: ch.sentTo, devCode: ch.devCode });

// ======================= Login =======================
r.post('/customer/auth/login', rateLimit('cust-login', 10, 60, 'Terlalu banyak percobaan login. Coba lagi 1 menit lagi.'), async (req, res) => {
  const b = parseBody(z.object({ phone: z.string().trim().min(7).max(20), password: z.string().min(1).max(128), country: COUNTRY }), req.body);
  const phone = normPhone(b.phone, b.country);
  const invalid = new HttpError(401, 'No. HP atau password salah');
  if (!validPhone(phone, b.country)) throw invalid;
  if (await overLimit(`cust-login-phone:${phone}`, 20, 3600)) throw new HttpError(429, 'Terlalu banyak percobaan untuk nomor ini. Coba lagi nanti');
  const c = await primaryByPhone(phone);
  if (!c?.passwordHash) { await burnPasswordCheck(b.password); throw invalid; }
  if (c.lockedUntil && c.lockedUntil > new Date()) { await burnPasswordCheck(b.password); assertNotLocked(c); }
  if (!(await verifyPassword(b.password, c.passwordHash))) { await recordCustomerFailure(c); throw invalid; }

  if (await isTrustedDevice(req, c.id)) { await login(req, res, c, false, false); res.json({ ok: true }); return; }
  const ch = await sendChallenge(c, 'login');
  res.json({ mfaRequired: true, ...challengeOut(c, ch, 'login') });
});

r.post('/customer/auth/login/mfa', rateLimit('cust-mfa', 20, 600), async (req, res) => {
  const b = parseBody(z.object({ mfaToken: z.string().min(10), code, trustDevice: z.boolean().default(false) }), req.body);
  const d = readMfaToken(b.mfaToken, 'login');
  const c = await customerById(d.sub);
  if (c.sessionVersion !== d.sv) throw new HttpError(401, 'Sesi verifikasi kedaluwarsa. Silakan ulangi.');
  assertNotLocked(c);
  if (!(await verifyChallenge(d.chid, c.id, 'login', b.code))) { await recordCustomerFailure(c); throw new HttpError(401, 'Kode salah, kedaluwarsa, atau sudah dipakai'); }
  await login(req, res, c, b.trustDevice);
  res.json({ ok: true });
});

/** Kirim ulang kode (atau kirim lewat WhatsApp bila email/Authenticator tidak bisa diakses — khusus login). */
r.post('/customer/auth/mfa/resend', rateLimit('cust-mfa-resend', 10, 600), async (req, res) => {
  const b = parseBody(z.object({ mfaToken: z.string().min(10), purpose: z.enum(['login', 'reset', 'reset2']), viaWhatsapp: z.boolean().default(false) }), req.body);
  const d = readMfaToken(b.mfaToken, b.purpose);
  const c = await customerById(d.sub);
  const channel: MfaChannel | undefined = b.purpose === 'reset' || (b.viaWhatsapp && b.purpose === 'login') ? 'whatsapp' : undefined;
  const ch = await sendChallenge(c, b.purpose === 'reset2' ? 'reset' : b.purpose, { channel });
  res.json(challengeOut(c, ch, b.purpose));
});

// ======================= Lupa password (WhatsApp + faktor pilihan) =======================
r.post('/customer/auth/forgot', rateLimit('cust-forgot', 5, 600), async (req, res) => {
  const b = parseBody(z.object({ phone: z.string().trim().min(7).max(20), country: COUNTRY }), req.body);
  const phone = normPhone(b.phone, b.country);
  if (!validPhone(phone, b.country)) throw new HttpError(400, 'Nomor HP tidak valid');
  const c = await primaryByPhone(phone);
  // Respons sama untuk nomor terdaftar/tidak (tidak membocorkan siapa yang punya akun)
  if (!c?.passwordHash) { res.json({ mfaToken: signMfaToken({ id: '00000000-0000-0000-0000-000000000000', sessionVersion: 0 } as CustomerRow, '00000000-0000-0000-0000-000000000000', 'reset'), channel: 'whatsapp', sentTo: maskPhone(phone) }); return; }
  const ch = await sendChallenge(c, 'reset', { channel: 'whatsapp' });
  res.json(challengeOut(c, ch, 'reset'));
});

r.post('/customer/auth/forgot/verify', rateLimit('cust-mfa', 20, 600), async (req, res) => {
  const b = parseBody(z.object({ mfaToken: z.string().min(10), code, step: z.enum(['reset', 'reset2']).default('reset') }), req.body);
  const d = readMfaToken(b.mfaToken, b.step);
  const c = await db.select().from(customers).where(eq(customers.id, d.sub)).limit(1).then((x) => x[0]);
  const bad = new HttpError(401, 'Kode salah, kedaluwarsa, atau sudah dipakai');
  if (!c) throw bad;
  assertNotLocked(c);
  if (!(await verifyChallenge(d.chid, c.id, 'reset', b.code))) { await recordCustomerFailure(c); throw bad; }
  // Langkah 1 = bukti nomor HP (WhatsApp). Bila nasabah memilih email/Authenticator, faktor itu juga wajib.
  const second = effectiveChannel(c);
  if (b.step === 'reset' && second !== 'whatsapp') {
    const ch = await sendChallenge(c, 'reset', { channel: second });
    res.json({ secondFactor: second, ...challengeOut(c, ch, 'reset2') });
    return;
  }
  res.json({ resetToken: signMfaToken(c, d.chid, 'reset-final', 10) });
});

r.post('/customer/auth/forgot/complete', async (req, res) => {
  const b = parseBody(z.object({ resetToken: z.string().min(10), newPassword: z.string().min(1).max(128), trustDevice: z.boolean().default(false) }), req.body);
  const d = readMfaToken(b.resetToken, 'reset-final');
  const c = await customerById(d.sub);
  if (c.sessionVersion !== d.sv) throw new HttpError(401, 'Sesi verifikasi kedaluwarsa. Silakan ulangi.');
  const p = customerPasswordProblem(b.newPassword, c.phone); if (p) throw new HttpError(400, p);
  // Password baru: semua sesi & perangkat tepercaya lama dicabut
  const [after] = await db.update(customers).set({ passwordHash: await hashPassword(b.newPassword), passwordSetAt: new Date(), sessionVersion: sql`${customers.sessionVersion} + 1`, failedLoginCount: 0, lockedUntil: null })
    .where(eq(customers.id, c.id)).returning();
  await db.update(customerDevices).set({ revokedAt: new Date() }).where(and(eq(customerDevices.customerId, c.id), isNull(customerDevices.revokedAt)));
  await login(req, res, after, b.trustDevice);
  res.json({ ok: true });
});

// ======================= Pengaturan keamanan (sudah login) =======================
const auth = Router();
auth.use(requireCustomer);
r.use('/customer/security', auth);

auth.get('/', async (req, res) => {
  const c = await customerById(req.customer!.id);
  const cur = currentDeviceHash(req);
  const devices = await db.select().from(customerDevices).where(and(eq(customerDevices.customerId, c.id), isNull(customerDevices.revokedAt))).orderBy(desc(customerDevices.lastSeenAt));
  res.json({
    hasPassword: !!c.passwordHash, passwordSetAt: c.passwordSetAt, hasPin: !!c.pinHash, pinSetAt: c.pinSetAt,
    mfaMethod: effectiveChannel(c), email: c.email, emailVerified: !!(c.email && c.emailVerifiedAt), totpEnabled: !!c.totpEnabledAt,
    totpBackupCodesLeft: c.totpBackupCodes?.length ?? 0, phone: maskPhone(c.phone ?? ''),
    devices: devices.map((d) => ({ id: d.id, label: d.label, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt, current: d.tokenHash === cur })),
  });
});

/** Password pertama (nasabah lama yang masuk lewat OTP WhatsApp). Setelah ini login memakai password. */
auth.post('/password/initial', async (req, res) => {
  const b = parseBody(z.object({ newPassword: z.string().min(1).max(128), trustDevice: z.boolean().default(true) }), req.body);
  const c = await customerById(req.customer!.id);
  if (c.passwordHash) throw new HttpError(409, 'Password sudah dibuat. Gunakan Ganti Password');
  const p = customerPasswordProblem(b.newPassword, c.phone); if (p) throw new HttpError(400, p);
  await db.update(customers).set({ passwordHash: await hashPassword(b.newPassword), passwordSetAt: new Date() }).where(eq(customers.id, c.id));
  if (b.trustDevice && !(await isTrustedDevice(req, c.id))) await trustDevice(req, res, c.id);
  res.json({ ok: true });
});

/** Minta kode verifikasi untuk aksi penting (step-up) lewat metode MFA pilihan nasabah. */
const ACTIONS = ['security', 'credit-apply', 'settlement', 'wallet-kyc'] as const;
auth.post('/step-up', rateLimit('cust-stepup', 10, 600), async (req, res) => {
  const b = parseBody(z.object({ action: z.enum(ACTIONS) }), req.body);
  const c = await customerById(req.customer!.id);
  const ch = await sendChallenge(c, `step-up:${b.action}`);
  res.json(challengeOut(c, ch, `step-up:${b.action}`));
});

auth.post('/step-up/verify', rateLimit('cust-mfa', 20, 600), async (req, res) => {
  const b = parseBody(z.object({ mfaToken: z.string().min(10), action: z.enum(ACTIONS), code }), req.body);
  const purpose = `step-up:${b.action}`;
  const d = readMfaToken(b.mfaToken, purpose);
  const c = await customerById(req.customer!.id);
  if (d.sub !== c.id) throw new HttpError(401, 'Sesi verifikasi tidak valid');
  if (!(await verifyChallenge(d.chid, c.id, purpose, b.code))) throw new HttpError(401, 'Kode salah, kedaluwarsa, atau sudah dipakai');
  res.json({ stepUpToken: signStepUp(c, b.action), expiresInSec: 600 });
});

const security = requireStepUp('security');

auth.post('/password', security, async (req, res) => {
  const b = parseBody(z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(1).max(128) }), req.body);
  const c = await customerById(req.customer!.id);
  if (!c.passwordHash || !(await verifyPassword(b.currentPassword, c.passwordHash))) throw new HttpError(400, 'Password saat ini salah');
  if (b.currentPassword === b.newPassword) throw new HttpError(400, 'Password baru harus berbeda');
  const p = customerPasswordProblem(b.newPassword, c.phone); if (p) throw new HttpError(400, p);
  // Sesi di perangkat lain berakhir; sesi ini diperbarui
  const [after] = await db.update(customers).set({ passwordHash: await hashPassword(b.newPassword), passwordSetAt: new Date(), sessionVersion: sql`${customers.sessionVersion} + 1` })
    .where(eq(customers.id, c.id)).returning();
  setCustomerCookie(res, { id: c.id, phone: req.customer!.phone, sv: after.sessionVersion });
  res.json({ ok: true });
});

auth.post('/pin', security, async (req, res) => {
  const b = parseBody(z.object({ pin: z.string().trim(), confirm: z.string().trim() }), req.body);
  if (b.pin !== b.confirm) throw new HttpError(400, 'Konfirmasi PIN tidak sama');
  const c = await customerById(req.customer!.id);
  const p = pinProblem(b.pin, c.birthDate); if (p) throw new HttpError(400, p);
  await db.update(customers).set({ pinHash: await hashPassword(b.pin), pinSetAt: new Date(), pinFailedCount: 0, pinLockedUntil: null }).where(eq(customers.id, c.id));
  res.json({ ok: true });
});

auth.post('/mfa-method', security, async (req, res) => {
  const b = parseBody(z.object({ method: z.enum(MFA_METHODS as [MfaChannel, ...MfaChannel[]]) }), req.body);
  const c = await customerById(req.customer!.id);
  if (b.method === 'email' && !(c.email && c.emailVerifiedAt)) throw new HttpError(400, 'Verifikasi email terlebih dahulu');
  if (b.method === 'totp' && !c.totpEnabledAt) throw new HttpError(400, 'Aktifkan Google Authenticator terlebih dahulu');
  await db.update(customers).set({ mfaMethod: b.method }).where(eq(customers.id, c.id));
  res.json({ ok: true, mfaMethod: b.method });
});

// ----- Email (verifikasi kepemilikan, dipakai untuk MFA & notifikasi) -----
auth.post('/email/start', security, async (req, res) => {
  const b = parseBody(z.object({ email: z.email('Email tidak valid').max(255).transform((e) => e.toLowerCase()) }), req.body);
  const c = await customerById(req.customer!.id);
  const ch = await sendChallenge(c, 'email-verify', { channel: 'email', recipient: b.email });
  res.json(challengeOut(c, ch, 'email-verify'));
});

auth.post('/email/verify', async (req, res) => {
  const b = parseBody(z.object({ mfaToken: z.string().min(10), code }), req.body);
  const d = readMfaToken(b.mfaToken, 'email-verify');
  const c = await customerById(req.customer!.id);
  if (d.sub !== c.id) throw new HttpError(401, 'Sesi verifikasi tidak valid');
  if (!(await verifyChallenge(d.chid, c.id, 'email-verify', b.code))) throw new HttpError(401, 'Kode salah, kedaluwarsa, atau sudah dipakai');
  const email = await challengeRecipient(d.chid);
  await db.update(customers).set({ email, emailVerifiedAt: new Date() }).where(eq(customers.id, c.id));
  res.json({ ok: true, email: email && maskEmail(email) });
});

// ----- Google Authenticator nasabah -----
auth.post('/totp/setup', security, async (req, res) => {
  const c = await customerById(req.customer!.id);
  if (c.totpEnabledAt) throw new HttpError(409, 'Google Authenticator sudah aktif');
  const secret = newTotpSecret();
  await db.update(customers).set({ totpPendingSecret: sealSecret(secret) }).where(eq(customers.id, c.id));
  res.json({ secret, uri: otpauthUri('Masri-M', maskPhone(c.phone ?? c.customerNo), secret) });
});

auth.post('/totp/enable', async (req, res) => {
  const b = parseBody(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Kode 6 digit') }), req.body);
  const c = await customerById(req.customer!.id);
  if (c.totpEnabledAt) throw new HttpError(409, 'Google Authenticator sudah aktif');
  if (!c.totpPendingSecret) throw new HttpError(400, 'Mulai aktivasi terlebih dahulu');
  const step = verifyTotp(openSecret(c.totpPendingSecret), b.code, null);
  if (step == null) throw new HttpError(400, 'Kode salah. Pastikan jam HP otomatis lalu coba kode terbaru');
  const backup = newBackupCodes();
  // Aktivasi Authenticator = otomatis jadi metode MFA (bisa diganti lagi)
  await db.update(customers).set({ totpSecret: c.totpPendingSecret, totpPendingSecret: null, totpEnabledAt: new Date(), totpLastStep: step, totpBackupCodes: backup.hashes, mfaMethod: 'totp' })
    .where(eq(customers.id, c.id));
  res.json({ ok: true, backupCodes: backup.codes });
});

auth.post('/totp/disable', security, async (req, res) => {
  const c = await customerById(req.customer!.id);
  await db.update(customers).set({ totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, totpBackupCodes: null,
    mfaMethod: c.mfaMethod === 'totp' ? 'whatsapp' : c.mfaMethod }).where(eq(customers.id, c.id));
  res.json({ ok: true });
});

// ----- Perangkat & sesi -----
auth.post('/devices/:id/revoke', async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await db.update(customerDevices).set({ revokedAt: new Date() }).where(and(eq(customerDevices.id, id), eq(customerDevices.customerId, req.customer!.id)));
  res.json({ ok: true });
});

/** Keluar dari semua perangkat: semua sesi berakhir & semua perangkat tepercaya dicabut (termasuk perangkat ini). */
auth.post('/logout-all', async (req, res) => {
  await db.update(customers).set({ sessionVersion: sql`${customers.sessionVersion} + 1` }).where(eq(customers.id, req.customer!.id));
  await db.update(customerDevices).set({ revokedAt: new Date() }).where(and(eq(customerDevices.customerId, req.customer!.id), isNull(customerDevices.revokedAt)));
  clearCustomerCookie(res);
  res.clearCookie(DEVICE_COOKIE, { path: '/' });
  res.json({ ok: true });
});

