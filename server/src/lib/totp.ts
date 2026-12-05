/**
 * TOTP (RFC 6238) untuk Google Authenticator / Microsoft Authenticator / Authy — tanpa dependensi luar.
 * - Secret disimpan TERENKRIPSI (AES-256-GCM, kunci turunan HKDF dari JWT_SECRET), bukan teks asli.
 * - Kode yang sudah dipakai tidak bisa dipakai ulang (lastStep), toleransi jam ±1 langkah (30 detik).
 * - Kode cadangan: 10 kode sekali pakai, disimpan sebagai HMAC (tidak bisa dibalik).
 * Dipakai untuk staf (wajib per peran) dan nasabah (pilihan MFA).
 */
import crypto from 'node:crypto';
import { subKey } from './security.js';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SEC = 30;
const DIGITS = 6;

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** Secret baru 160 bit (standar Google Authenticator), dalam base32. */
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

export function hotp(secretB32: string, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secretB32)).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, '0');
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SEC);

/**
 * Cek kode TOTP. Mengembalikan nomor langkah yang cocok (simpan sebagai lastStep), atau null.
 * Langkah <= lastStep ditolak agar kode yang sama tidak bisa dipakai dua kali.
 */
export function verifyTotp(secretB32: string, code: string, lastStep: number | null | undefined, now = Date.now()): number | null {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const step = currentStep(now);
  for (const s of [step, step - 1, step + 1]) {
    if (lastStep != null && s <= lastStep) continue;
    const expected = hotp(secretB32, s);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(c))) return s;
  }
  return null;
}

/** URI untuk QR code aplikasi Authenticator. */
export function otpauthUri(issuer: string, account: string, secretB32: string) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SEC}`;
}

// ----- Enkripsi secret (AES-256-GCM) -----
const encKey = () => subKey('totp-secret-v1');

export function sealSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${ct.toString('base64url')}`;
}

export function openSecret(sealed: string): string {
  const [v, iv, tag, ct] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('Format secret TOTP tidak dikenal');
  const d = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

// ----- Kode cadangan -----
const backupKey = () => subKey('totp-backup-v1');
const normBackup = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const hashBackupCode = (code: string) => crypto.createHmac('sha256', backupKey()).update(normBackup(code)).digest('hex');

/** 10 kode cadangan format XXXX-XXXX (tanpa karakter ambigu). Kembalikan teks (tampil sekali) + hash (disimpan). */
export function newBackupCodes(n = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < n; i++) {
    const b = crypto.randomBytes(8);
    const raw = [...b].map((x) => chars[x % chars.length]).join('');
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return { codes, hashes: codes.map(hashBackupCode) };
}

/** Pakai satu kode cadangan: kembalikan daftar hash sisa, atau null bila kode tidak cocok. */
export function consumeBackupCode(hashes: string[] | null | undefined, code: string): string[] | null {
  if (!hashes?.length || normBackup(code).length !== 8) return null;
  const h = hashBackupCode(code);
  const i = hashes.findIndex((x) => crypto.timingSafeEqual(Buffer.from(x), Buffer.from(h)));
  return i < 0 ? null : hashes.filter((_, j) => j !== i);
}
