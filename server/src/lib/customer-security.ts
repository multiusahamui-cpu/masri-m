/**
 * Keamanan Akun Saya (nasabah) — keputusan pemilik (5 Des 2026):
 *  - Login: No. HP + password. Perangkat baru wajib kode MFA; perangkat bisa ditandai tepercaya.
 *  - MFA pilihan nasabah: WhatsApp (default), email terverifikasi, atau Google Authenticator.
 *  - Aksi penting (ubah keamanan/kontak, pengajuan pembiayaan, pelunasan dipercepat): cukup MFA (step-up), TANPA PIN.
 *  - PIN transaksi 6 digit hanya untuk membayar dari dompet.
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { and, desc, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { customerDevices, customerMfaChallenges, customers, notificationOutbox } from '../db/schema.js';
import { env, isProd } from '../env.js';
import { HttpError } from './http.js';
import { processOutbox } from './notify.js';
import { subKey } from './security.js';
import { consumeBackupCode, openSecret, verifyTotp } from './totp.js';
import { phoneMatch } from './customer-auth.js';

export type MfaChannel = 'whatsapp' | 'email' | 'totp';
export const MFA_METHODS: MfaChannel[] = ['whatsapp', 'email', 'totp'];
export type CustomerRow = typeof customers.$inferSelect;

const CODE_TTL_MIN = 5;
const MAX_CODE_ATTEMPTS = 5;
export const MAX_FAILED_LOGIN = 5;
export const LOCK_MINUTES = 15;

// ----- Password & PIN -----
/** Password nasabah: min. 8 karakter, ada huruf & angka, tidak memuat nomor HP. (Pedoman NIST: panjang > kerumitan.) */
export function customerPasswordProblem(pw: string, phone?: string | null): string | null {
  if (pw.length < 8) return 'Password minimal 8 karakter';
  if (pw.length > 128) return 'Password terlalu panjang';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password harus mengandung huruf dan angka';
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length >= 8 && pw.replace(/\D/g, '').includes(digits.slice(-8))) return 'Password tidak boleh memuat nomor HP Anda';
  if (/^(password|masrim|masri-m|qwerty|abc)/i.test(pw)) return 'Password terlalu mudah ditebak';
  return null;
}

/** PIN transaksi: 6 digit, bukan berurutan/berulang, bukan tanggal lahir. */
export function pinProblem(pin: string, birthDate?: string | null): string | null {
  if (!/^\d{6}$/.test(pin)) return 'PIN harus 6 digit angka';
  if (/^(\d)\1{5}$/.test(pin)) return 'PIN tidak boleh angka yang sama semua';
  const seq = '0123456789012345', rev = '9876543210987654';
  if (seq.includes(pin) || rev.includes(pin)) return 'PIN tidak boleh angka berurutan';
  if (/^(\d\d)\1\1$/.test(pin) || /^(\d{3})\1$/.test(pin)) return 'PIN terlalu mudah ditebak';
  if (birthDate && /^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
    const [y, m, d] = birthDate.split('-');
    if ([`${d}${m}${y.slice(2)}`, `${y.slice(2)}${m}${d}`, `${d}${m}${y.slice(0, 2)}`].includes(pin)) return 'PIN tidak boleh tanggal lahir Anda';
  }
  return null;
}

// ----- Utilitas -----
export const maskPhone = (p: string) => { const d = p.replace(/\D/g, ''); return `+${d.slice(0, Math.min(5, d.length - 4))}••••${d.slice(-3)}`; };
export const maskEmail = (e: string) => { const [u, dom] = e.split('@'); return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${dom}`; };
const codeHash = (challengeId: string, code: string) => crypto.createHmac('sha256', subKey('customer-mfa-v1')).update(`${challengeId}:${code}`).digest('hex');
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/** Data utama nasabah untuk satu nomor HP (baris terlama), sama seperti login OTP. */
export async function primaryByPhone(phoneE164: string): Promise<CustomerRow | undefined> {
  const [c] = await db.select().from(customers).where(phoneMatch(customers.phone, phoneE164)).orderBy(customers.createdAt).limit(1);
  return c;
}
export async function customerById(id: string) {
  const [c] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
  if (!c) throw new HttpError(401, 'Sesi tidak valid, silakan masuk kembali');
  return c;
}

/** Saluran MFA yang benar-benar bisa dipakai (pilihan nasabah, jatuh ke WhatsApp bila belum siap). */
export function effectiveChannel(c: CustomerRow): MfaChannel {
  if (c.mfaMethod === 'totp' && c.totpEnabledAt && c.totpSecret) return 'totp';
  if (c.mfaMethod === 'email' && c.email && c.emailVerifiedAt) return 'email';
  return 'whatsapp';
}

const TEXT: Record<string, (code: string, what: string) => [string, string]> = {
  id: (c, w) => [`Kode verifikasi Masri-M`, `Kode verifikasi Masri-M untuk ${w}: *${c}*\nBerlaku ${CODE_TTL_MIN} menit. JANGAN berikan kode ini kepada siapa pun, termasuk petugas Masri-M.`],
  ms: (c, w) => [`Kod pengesahan Masri-M`, `Kod pengesahan Masri-M untuk ${w}: *${c}*\nSah selama ${CODE_TTL_MIN} minit. JANGAN kongsi kod ini dengan sesiapa, termasuk kakitangan Masri-M.`],
  en: (c, w) => [`Masri-M verification code`, `Masri-M verification code for ${w}: *${c}*\nValid for ${CODE_TTL_MIN} minutes. NEVER share this code with anyone, including Masri-M staff.`],
};
const PURPOSE_LABEL: Record<string, Record<string, string>> = {
  login: { id: 'masuk dari perangkat baru', ms: 'log masuk dari peranti baharu', en: 'signing in on a new device' },
  reset: { id: 'atur ulang password', ms: 'tetapan semula kata laluan', en: 'resetting your password' },
  'email-verify': { id: 'verifikasi email', ms: 'pengesahan e-mel', en: 'verifying your email' },
  'step-up:security': { id: 'mengubah pengaturan keamanan', ms: 'menukar tetapan keselamatan', en: 'changing security settings' },
  'step-up:credit-apply': { id: 'mengirim pengajuan pembiayaan', ms: 'menghantar permohonan pembiayaan', en: 'submitting a financing application' },
  'step-up:settlement': { id: 'pelunasan dipercepat', ms: 'penyelesaian awal', en: 'early settlement' },
  'step-up:wallet-kyc': { id: 'pengajuan KYC dompet', ms: 'permohonan KYC dompet', en: 'wallet KYC submission' },
};

/**
 * Kirim / siapkan tantangan MFA. WhatsApp & email: kode 6 digit dikirim lewat outbox. Authenticator: tidak ada kiriman.
 * Pembatasan: 1 kode / 60 detik per tujuan, maks. 5 kode / 15 menit per nasabah.
 */
export async function sendChallenge(c: CustomerRow, purpose: string, opts: { channel?: MfaChannel; recipient?: string } = {}) {
  const channel = opts.channel ?? effectiveChannel(c);
  const recent = await db.select({ createdAt: customerMfaChallenges.createdAt, purpose: customerMfaChallenges.purpose, channel: customerMfaChallenges.channel }).from(customerMfaChallenges)
    .where(and(eq(customerMfaChallenges.customerId, c.id), gt(customerMfaChallenges.createdAt, sql`now() - interval '15 minutes'`), sql`${customerMfaChallenges.channel} <> 'totp'`))
    .orderBy(desc(customerMfaChallenges.createdAt));
  if (channel !== 'totp' && process.env.RATE_LIMIT !== 'off') {
    const last = recent.find((r) => r.purpose === purpose && r.channel === channel);
    if (last && Date.now() - last.createdAt.getTime() < 60_000) throw new HttpError(429, 'Tunggu 1 menit sebelum meminta kode baru');
    if (recent.length >= 5) throw new HttpError(429, 'Terlalu banyak permintaan kode. Coba lagi 15 menit lagi');
  }
  const lang = (c.lang ?? 'id') as keyof typeof TEXT;
  const code = String(crypto.randomInt(100000, 1000000));
  const recipient = channel === 'email' ? (opts.recipient ?? c.email!) : channel === 'whatsapp' ? (c.phone ?? '').replace(/\D/g, '') : null;
  if (channel !== 'totp' && !recipient) throw new HttpError(400, 'Tujuan kode verifikasi belum tersedia');
  const id = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(customerMfaChallenges).values({
      id, customerId: c.id, purpose, channel, recipient: opts.recipient ?? null,
      codeHash: channel === 'totp' ? null : codeHash(id, code), expiresAt: new Date(Date.now() + CODE_TTL_MIN * 60_000),
    });
    if (channel !== 'totp') {
      const [subject, body] = (TEXT[lang] ?? TEXT.id)(code, (PURPOSE_LABEL[purpose] ?? PURPOSE_LABEL.login)[lang] ?? purpose);
      await tx.insert(notificationOutbox).values({ channel, recipient: recipient!, template: 'mfa', subject, body, refType: 'mfa', refId: id });
    }
  });
  if (channel !== 'totp') processOutbox(10).catch((e) => console.error('[mfa] gagal mengirim:', e));
  const devCode = channel !== 'totp' && !isProd && process.env.ENABLE_DEV_SIMULATION === 'true'
    && ((channel === 'whatsapp' && (process.env.WHATSAPP_PROVIDER ?? 'log') === 'log') || (channel === 'email' && !process.env.SMTP_URL)) ? code : undefined;
  return { challengeId: id, channel, sentTo: channel === 'email' ? maskEmail(recipient!) : channel === 'whatsapp' ? maskPhone(recipient!) : null, devCode };
}

/** Cek kode untuk tantangan. Percobaan dihitung atomik (maks. 5), tantangan sekali pakai. */
export async function verifyChallenge(challengeId: string, customerId: string, purpose: string, code: string): Promise<boolean> {
  const clean = code.trim().toUpperCase();
  const [ch] = await db.update(customerMfaChallenges).set({ attempts: sql`${customerMfaChallenges.attempts} + 1` })
    .where(and(eq(customerMfaChallenges.id, challengeId), eq(customerMfaChallenges.customerId, customerId), eq(customerMfaChallenges.purpose, purpose),
      isNull(customerMfaChallenges.consumedAt), gt(customerMfaChallenges.expiresAt, sql`now()`), lt(customerMfaChallenges.attempts, MAX_CODE_ATTEMPTS)))
    .returning();
  if (!ch) return false;
  let ok = false;
  if (ch.channel === 'totp') {
    const c = await customerById(customerId);
    if (c.totpSecret) {
      const step = verifyTotp(openSecret(c.totpSecret), clean, c.totpLastStep);
      if (step != null) {
        const [u] = await db.update(customers).set({ totpLastStep: step })
          .where(and(eq(customers.id, c.id), or(isNull(customers.totpLastStep), lt(customers.totpLastStep, step)))).returning({ id: customers.id });
        ok = !!u;
      } else {
        const rest = consumeBackupCode(c.totpBackupCodes, clean);
        if (rest) {
          const [u] = await db.update(customers).set({ totpBackupCodes: rest })
            .where(and(eq(customers.id, c.id), sql`${customers.totpBackupCodes} = ${JSON.stringify(c.totpBackupCodes)}::jsonb`)).returning({ id: customers.id });
          ok = !!u;
        }
      }
    }
  } else if (/^\d{6}$/.test(clean) && ch.codeHash) {
    ok = crypto.timingSafeEqual(Buffer.from(codeHash(ch.id, clean)), Buffer.from(ch.codeHash));
  }
  if (!ok) return false;
  const [used] = await db.update(customerMfaChallenges).set({ consumedAt: new Date() })
    .where(and(eq(customerMfaChallenges.id, ch.id), isNull(customerMfaChallenges.consumedAt))).returning({ id: customerMfaChallenges.id });
  return !!used;
}

/** Recipient email yang terverifikasi oleh tantangan email-verify. */
export async function challengeRecipient(challengeId: string) {
  const [ch] = await db.select({ recipient: customerMfaChallenges.recipient }).from(customerMfaChallenges).where(eq(customerMfaChallenges.id, challengeId));
  return ch?.recipient ?? null;
}

// ----- Token berumur pendek -----
type MfaClaims = { sub: string; chid: string; pur: string; sv: number };
export const signMfaToken = (c: CustomerRow, chid: string, purpose: string, minutes = 10) =>
  jwt.sign({ sub: c.id, chid, pur: purpose, sv: c.sessionVersion } satisfies MfaClaims, env.JWT_SECRET, { expiresIn: `${minutes}m`, audience: 'customer-mfa', algorithm: 'HS256' });

export function readMfaToken(token: string, purpose: string): MfaClaims {
  try {
    const d = jwt.verify(token, env.JWT_SECRET, { audience: 'customer-mfa', algorithms: ['HS256'] }) as MfaClaims;
    if (d.pur !== purpose) throw new Error('purpose');
    return d;
  } catch { throw new HttpError(401, 'Sesi verifikasi kedaluwarsa. Silakan ulangi.'); }
}

/** Bukti sudah lolos MFA untuk satu jenis aksi; berlaku 10 menit, dikirim di header X-Step-Up. */
export const signStepUp = (c: CustomerRow, action: string) =>
  jwt.sign({ sub: c.id, act: action, sv: c.sessionVersion }, env.JWT_SECRET, { expiresIn: '10m', audience: 'customer-stepup', algorithm: 'HS256' });

/**
 * Wajib lolos MFA untuk aksi ini (header X-Step-Up). recentAuthOk: sesi yang dibuat dengan kode (OTP/MFA) < 10 menit
 * lalu dianggap cukup — dipakai untuk pengajuan pembiayaan agar nasabah baru tidak diminta dua kode berturut-turut.
 */
export const requireStepUp = (action: string, opts: { recentAuthOk?: boolean } = {}) => async (req: Request, _res: Response, next: NextFunction) => {
  const t = req.get('x-step-up');
  if (!t && opts.recentAuthOk && req.customer?.mfaAt && Date.now() / 1000 - req.customer.mfaAt < 600) return next();
  if (!t) return next(new HttpError(428, 'Verifikasi diperlukan untuk aksi ini', { stepUp: action }));
  try {
    const d = jwt.verify(t, env.JWT_SECRET, { audience: 'customer-stepup', algorithms: ['HS256'] }) as { sub: string; act: string; sv: number };
    const c = await customerById(req.customer!.id);
    if (d.sub !== c.id || d.act !== action || d.sv !== c.sessionVersion) throw new Error('mismatch');
    next();
  } catch { next(new HttpError(428, 'Verifikasi kedaluwarsa. Silakan verifikasi ulang', { stepUp: action })); }
};

// ----- Perangkat tepercaya -----
export const DEVICE_COOKIE = 'masri_device';
const DEVICE_DAYS = 180;

export async function isTrustedDevice(req: Request, customerId: string) {
  const t = req.cookies?.[DEVICE_COOKIE];
  if (!t || typeof t !== 'string' || t.length < 20) return false;
  const [d] = await db.update(customerDevices).set({ lastSeenAt: new Date() })
    .where(and(eq(customerDevices.tokenHash, sha(t)), eq(customerDevices.customerId, customerId), isNull(customerDevices.revokedAt),
      gt(customerDevices.createdAt, sql`now() - interval '${sql.raw(String(DEVICE_DAYS))} days'`))).returning({ id: customerDevices.id });
  return !!d;
}

export function deviceLabel(ua: string | undefined) {
  const u = ua ?? '';
  const browser = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Browser';
  const os = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iOS' : /Windows/.test(u) ? 'Windows' : /Mac OS X/.test(u) ? 'macOS' : /Linux/.test(u) ? 'Linux' : 'Perangkat';
  return `${browser} · ${os}`;
}

export async function trustDevice(req: Request, res: Response, customerId: string) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.insert(customerDevices).values({ customerId, tokenHash: sha(token), label: deviceLabel(req.get('user-agent')), ip: (req.ip ?? '').slice(0, 64) });
  res.cookie(DEVICE_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: DEVICE_DAYS * 86400_000, path: '/' });
}

export const currentDeviceHash = (req: Request) => { const t = req.cookies?.[DEVICE_COOKIE]; return typeof t === 'string' && t ? sha(t) : null; };

// ----- Gagal login -----
export async function recordCustomerFailure(c: CustomerRow) {
  const [after] = await db.update(customers).set({ failedLoginCount: sql`${customers.failedLoginCount} + 1` }).where(eq(customers.id, c.id)).returning({ n: customers.failedLoginCount });
  if ((after?.n ?? 0) >= MAX_FAILED_LOGIN) await db.update(customers).set({ failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) }).where(eq(customers.id, c.id));
}
export function assertNotLocked(c: CustomerRow) {
  if (c.lockedUntil && c.lockedUntil > new Date()) throw new HttpError(429, `Terlalu banyak percobaan yang salah. Coba lagi dalam ${Math.ceil((c.lockedUntil.getTime() - Date.now()) / 60_000)} menit.`);
}
