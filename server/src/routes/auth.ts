import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { env, isProd } from '../env.js';
import { HttpError, parseBody } from '../lib/http.js';
import { SESSION_COOKIE, burnPasswordCheck, hashPassword, passwordProblem, signSession, verifyPassword } from '../lib/security.js';
import { overLimit } from '../lib/ratelimit.js';
import { writeAudit } from '../lib/audit.js';
import { STAFF_TOTP_ROLES, loadAuthUser, requireAuth, staffTotpEnforced } from '../middleware/auth.js';
import { consumeBackupCode, newBackupCodes, newTotpSecret, openSecret, otpauthUri, sealSecret, verifyTotp } from '../lib/totp.js';

const MAX_FAILED_LOGIN = 5;
export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Format email tidak valid')),
  password: z.string().min(1, 'Password wajib diisi'),
});

const LOCK_MINUTES = 15;

/** Set cookie sesi staf (dipakai saat login & setelah ganti password). */
function setSession(res: import('express').Response, u: { id: string; roleCode: string; sessionVersion: number }) {
  res.cookie(SESSION_COOKIE, signSession({ sub: u.id, role: u.roleCode, sv: u.sessionVersion }), {
    httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: env.SESSION_HOURS * 3600_000, path: '/',
  });
}

authRouter.post('/login', async (req, res) => {
  const { email, password } = parseBody(loginSchema, req.body);
  // Batas per email (berlaku juga untuk email tak terdaftar, agar respons tidak membedakan keduanya)
  if (await overLimit(`login-email:${email}`, 20, 3600)) throw new HttpError(429, 'Terlalu banyak percobaan login untuk akun ini. Coba lagi nanti.');
  const [u] = await db.select().from(users).where(eq(users.email, email)).limit(1);

  // Pesan & waktu respons sengaja disamakan agar tidak membocorkan email mana yang terdaftar.
  const invalid = new HttpError(401, 'Email atau password salah');
  if (!u) {
    await burnPasswordCheck(password);
    await writeAudit(req, { action: 'auth.login_failed', entityType: 'user', after: { email }, actor: null });
    throw invalid;
  }
  // Kunci sementara (bukan permanen): penyerang tidak bisa mengunci akun selamanya, termasuk Super Admin
  if (u.lockedUntil && u.lockedUntil > new Date()) {
    await burnPasswordCheck(password);
    const min = Math.ceil((u.lockedUntil.getTime() - Date.now()) / 60_000);
    throw new HttpError(429, `Terlalu banyak percobaan login yang salah. Coba lagi dalam ${min} menit.`);
  }
  const ok = await verifyPassword(password, u.passwordHash);
  if (!ok) {
    await recordFailure(req, u, 'password');
    throw invalid;
  }
  // Status akun hanya diungkap kepada yang mengetahui password-nya
  if (u.status === 'locked') throw new HttpError(423, 'Akun dikunci oleh Super Admin. Hubungi Super Admin.');
  if (u.status !== 'active') throw new HttpError(403, 'Akun tidak aktif. Hubungi Super Admin.');

  // Google Authenticator aktif: sesi baru dibuat setelah kode 6 digit benar (langkah kedua, token berlaku 5 menit)
  if (u.totpEnabledAt) {
    const mfaToken = jwt.sign({ sub: u.id, sv: u.sessionVersion, typ: 'staff-mfa' }, env.JWT_SECRET, { expiresIn: '5m', audience: 'staff-mfa', algorithm: 'HS256' });
    res.json({ mfaRequired: true, mfaToken });
    return;
  }
  await finishLogin(req, res, u);
});

/** Langkah kedua login: kode Google Authenticator atau kode cadangan. */
authRouter.post('/login/totp', async (req, res) => {
  const b = parseBody(z.object({ mfaToken: z.string().min(10), code: z.string().trim().min(6).max(12) }), req.body);
  let d: { sub: string; sv: number; typ: string };
  try { d = jwt.verify(b.mfaToken, env.JWT_SECRET, { audience: 'staff-mfa', algorithms: ['HS256'] }) as typeof d; }
  catch { throw new HttpError(401, 'Sesi verifikasi kedaluwarsa. Silakan login ulang.'); }
  const [u] = await db.select().from(users).where(eq(users.id, d.sub)).limit(1);
  if (!u || d.typ !== 'staff-mfa' || u.sessionVersion !== d.sv || !u.totpEnabledAt || !u.totpSecret) throw new HttpError(401, 'Sesi verifikasi tidak valid. Silakan login ulang.');
  if (u.lockedUntil && u.lockedUntil > new Date()) throw new HttpError(429, `Terlalu banyak percobaan yang salah. Coba lagi dalam ${Math.ceil((u.lockedUntil.getTime() - Date.now()) / 60_000)} menit.`);
  if (u.status !== 'active') throw new HttpError(403, 'Akun tidak aktif. Hubungi Super Admin.');

  if (!(await useSecondFactor(u, b.code))) {
    await recordFailure(req, u, 'totp');
    throw new HttpError(401, 'Kode Authenticator salah atau sudah dipakai');
  }
  await finishLogin(req, res, u);
});

type UserRow = typeof users.$inferSelect;

/** Gagal login (password atau kode TOTP): hitung atomik, kunci sementara setelah MAX_FAILED_LOGIN. */
async function recordFailure(req: Request, u: UserRow, factor: 'password' | 'totp') {
  const [after] = await db.update(users).set({ failedLoginCount: sql`${users.failedLoginCount} + 1`, updatedAt: new Date() }).where(eq(users.id, u.id)).returning({ n: users.failedLoginCount });
  const lock = (after?.n ?? 0) >= MAX_FAILED_LOGIN;
  if (lock) await db.update(users).set({ failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) }).where(eq(users.id, u.id));
  await writeAudit(req, {
    action: lock ? 'auth.account_locked' : factor === 'totp' ? 'auth.totp_failed' : 'auth.login_failed', entityType: 'user', entityId: u.id,
    after: { failedLoginCount: after?.n, lockedMinutes: lock ? LOCK_MINUTES : undefined }, actor: { id: u.id, email: u.email },
  });
}

async function finishLogin(req: Request, res: Response, u: UserRow) {
  await db.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, u.id));
  await writeAudit(req, { action: 'auth.login', entityType: 'user', entityId: u.id, actor: { id: u.id, email: u.email }, after: u.totpEnabledAt ? { mfa: 'totp' } : undefined });
  setSession(res, u);
  res.json({ user: await loadAuthUser(u.id) });
}

/**
 * Pakai faktor kedua: kode TOTP (langkah dicatat atomik -> tidak bisa dipakai ulang) atau kode cadangan
 * (dihapus atomik -> sekali pakai). true bila diterima.
 */
async function useSecondFactor(u: UserRow, code: string): Promise<boolean> {
  if (!u.totpSecret) return false;
  const step = verifyTotp(openSecret(u.totpSecret), code, u.totpLastStep);
  if (step != null) {
    const [ok] = await db.update(users).set({ totpLastStep: step })
      .where(and(eq(users.id, u.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step)))).returning({ id: users.id });
    return !!ok;
  }
  const rest = consumeBackupCode(u.totpBackupCodes, code);
  if (!rest) return false;
  const [ok] = await db.update(users).set({ totpBackupCodes: rest })
    .where(and(eq(users.id, u.id), sql`${users.totpBackupCodes} = ${JSON.stringify(u.totpBackupCodes)}::jsonb`)).returning({ id: users.id });
  return !!ok;
}

authRouter.post('/logout', async (req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

const changePwSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(1),
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = parseBody(changePwSchema, req.body);
  const problem = passwordProblem(newPassword);
  if (problem) throw new HttpError(400, problem);
  if (currentPassword === newPassword) throw new HttpError(400, 'Password baru harus berbeda dari password lama');

  const [u] = await db.select().from(users).where(eq(users.id, req.user!.id)).limit(1);
  if (!u || !(await verifyPassword(currentPassword, u.passwordHash))) throw new HttpError(400, 'Password lama salah');

  // Versi sesi naik: semua sesi lain (perangkat lain / sesi curian) langsung tidak berlaku; sesi ini diperbarui
  const [after] = await db.update(users)
    .set({ passwordHash: await hashPassword(newPassword), mustChangePassword: false, sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: sql`now()` })
    .where(eq(users.id, u.id)).returning();
  await writeAudit(req, { action: 'auth.password_changed', entityType: 'user', entityId: u.id });
  setSession(res, after);
  res.json({ ok: true });
});

/** Keluar dari semua perangkat (mis. curiga sesi dicuri). */
authRouter.post('/logout-all', requireAuth, async (req, res) => {
  await db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: new Date() }).where(eq(users.id, req.user!.id));
  await writeAudit(req, { action: 'auth.logout_all', entityType: 'user', entityId: req.user!.id });
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

// ----- Google Authenticator (TOTP) -----
const ISSUER = 'Masri-M';

/** Status TOTP akun sendiri (untuk halaman keamanan). */
authRouter.get('/totp', requireAuth, async (req, res) => {
  const [u] = await db.select({ en: users.totpEnabledAt, codes: users.totpBackupCodes }).from(users).where(eq(users.id, req.user!.id));
  res.json({ enabled: !!u.en, enabledAt: u.en, backupCodesLeft: u.codes?.length ?? 0, required: staffTotpEnforced() && STAFF_TOTP_ROLES.includes(req.user!.roleCode) });
});

/** Mulai aktivasi: buat secret baru (pending) -> tampilkan QR. Belum aktif sampai dikonfirmasi kode. */
authRouter.post('/totp/setup', requireAuth, async (req, res) => {
  if (req.user!.totpEnabled) throw new HttpError(409, 'Google Authenticator sudah aktif');
  const secret = newTotpSecret();
  await db.update(users).set({ totpPendingSecret: sealSecret(secret), updatedAt: new Date() }).where(eq(users.id, req.user!.id));
  res.json({ secret, uri: otpauthUri(ISSUER, req.user!.email, secret) });
});

/** Konfirmasi aktivasi dengan kode dari aplikasi -> aktif + 10 kode cadangan (ditampilkan sekali). */
authRouter.post('/totp/enable', requireAuth, async (req, res) => {
  const { code } = parseBody(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Kode 6 digit') }), req.body);
  const [u] = await db.select().from(users).where(eq(users.id, req.user!.id));
  if (u.totpEnabledAt) throw new HttpError(409, 'Google Authenticator sudah aktif');
  if (!u.totpPendingSecret) throw new HttpError(400, 'Mulai aktivasi terlebih dahulu');
  const step = verifyTotp(openSecret(u.totpPendingSecret), code, null);
  if (step == null) throw new HttpError(400, 'Kode salah. Pastikan jam HP sudah otomatis (sinkron) lalu coba kode terbaru');
  const backup = newBackupCodes();
  await db.update(users).set({ totpSecret: u.totpPendingSecret, totpPendingSecret: null, totpEnabledAt: new Date(), totpLastStep: step, totpBackupCodes: backup.hashes, updatedAt: new Date() })
    .where(eq(users.id, u.id));
  await writeAudit(req, { action: 'auth.totp_enabled', entityType: 'user', entityId: u.id });
  res.json({ ok: true, backupCodes: backup.codes, user: await loadAuthUser(u.id) });
});

/** Buat ulang kode cadangan (kode lama hangus). Wajib kode Authenticator saat ini. */
authRouter.post('/totp/backup-codes', requireAuth, async (req, res) => {
  const { code } = parseBody(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Kode 6 digit') }), req.body);
  const [u] = await db.select().from(users).where(eq(users.id, req.user!.id));
  if (!u.totpEnabledAt || !u.totpSecret) throw new HttpError(400, 'Google Authenticator belum aktif');
  if (!(await useSecondFactor(u, code))) throw new HttpError(400, 'Kode Authenticator salah atau sudah dipakai');
  const backup = newBackupCodes();
  await db.update(users).set({ totpBackupCodes: backup.hashes, updatedAt: new Date() }).where(eq(users.id, u.id));
  await writeAudit(req, { action: 'auth.totp_backup_regenerated', entityType: 'user', entityId: u.id });
  res.json({ backupCodes: backup.codes });
});

/** Matikan TOTP (hanya peran yang tidak wajib). Wajib password + kode saat ini. */
authRouter.post('/totp/disable', requireAuth, async (req, res) => {
  const b = parseBody(z.object({ password: z.string().min(1), code: z.string().trim().min(6).max(12) }), req.body);
  if (staffTotpEnforced() && STAFF_TOTP_ROLES.includes(req.user!.roleCode)) throw new HttpError(403, 'Google Authenticator wajib untuk peran Anda dan tidak bisa dimatikan');
  const [u] = await db.select().from(users).where(eq(users.id, req.user!.id));
  if (!u.totpEnabledAt) throw new HttpError(400, 'Google Authenticator belum aktif');
  if (!(await verifyPassword(b.password, u.passwordHash))) throw new HttpError(400, 'Password salah');
  if (!(await useSecondFactor(u, b.code))) throw new HttpError(400, 'Kode Authenticator salah atau sudah dipakai');
  await db.update(users).set({ totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, totpBackupCodes: null, updatedAt: new Date() }).where(eq(users.id, u.id));
  await writeAudit(req, { action: 'auth.totp_disabled', entityType: 'user', entityId: u.id });
  res.json({ ok: true });
});
