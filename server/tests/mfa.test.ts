import { afterAll, beforeAll, expect, test } from 'vitest';
import { hashPassword } from '../src/lib/security.js';
import { currentStep, hotp, newBackupCodes, consumeBackupCode, verifyTotp, sealSecret, openSecret, base32Encode } from '../src/lib/totp.js';
import { api, P, pool, q1, startApp } from './helpers.js';

/** MFA: TOTP (RFC 6238), wajib Google Authenticator untuk peran staf berisiko, kode cadangan, reset oleh Super Admin. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
let B = '';
const raw = async (method: string, path: string, body?: unknown, cookie?: string) => {
  const res = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0], ...((await res.json().catch(() => ({}))) as object) } as Record<string, any>;
};

beforeAll(async () => {
  app = await startApp();
  B = api();
  const ho = await q1(`select id from branches where type='head_office'`);
  const pw = await hashPassword(P);
  await pool.query(`insert into users (email, full_name, password_hash, role_code, branch_id, must_change_password) values
    ('mfa.finance@masri-m.local', 'Uji MFA Keuangan', $1, 'finance', $2, false),
    ('mfa.support@masri-m.local', 'Uji MFA Helpdesk', $1, 'support', $2, false),
    ('mfa.sa@masri-m.local', 'Uji MFA Super Admin', $1, 'super-admin', $2, false)`, [pw, ho.id]);
});
afterAll(async () => {
  delete process.env.STAFF_TOTP_REQUIRED;
  app.server.close();
});

test('TOTP sesuai RFC 6238 (vektor uji SHA1) + enkripsi secret + kode cadangan sekali pakai', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  expect(hotp(secret, Math.floor(59 / 30))).toBe('287082');
  expect(hotp(secret, Math.floor(1111111109 / 30))).toBe('081804');
  const now = 1111111109_000;
  const step = verifyTotp(secret, '081804', null, now);
  check(step != null, 'kode valid diterima');
  check(verifyTotp(secret, '081804', step, now) == null, 'kode yang sama tidak bisa dipakai ulang');
  check(verifyTotp(secret, '000000', null, now) == null, 'kode salah ditolak');
  const sealed = sealSecret(secret);
  check(!sealed.includes(secret) && openSecret(sealed) === secret, 'secret tersimpan terenkripsi & bisa dibuka');
  const { codes, hashes } = newBackupCodes();
  expect(codes).toHaveLength(10);
  const rest = consumeBackupCode(hashes, codes[3].toLowerCase());
  check(rest && rest.length === 9, 'kode cadangan diterima (tidak peka huruf besar/kecil)');
  check(consumeBackupCode(rest, codes[3]) == null, 'kode cadangan yang sudah dipakai ditolak');
});

test('Staf peran berisiko wajib aktivasi Authenticator; login 2 langkah; kode tidak bisa dipakai ulang', async () => {
  process.env.STAFF_TOTP_REQUIRED = 'true';
  let r = await raw('POST', '/auth/login', { email: 'mfa.finance@masri-m.local', password: P });
  check(r.s === 200 && r.user.mfaSetupRequired === true, 'belum aktivasi: login berhasil tetapi wajib aktivasi');
  const ck = r.cookie!;
  r = await raw('GET', '/accounting/summary', undefined, ck);
  check(r.s === 403 && /Authenticator/.test(r.error), `API lain ditolak sebelum aktivasi (${r.s})`);

  r = await raw('POST', '/auth/totp/setup', {}, ck);
  check(r.s === 200 && r.uri.startsWith('otpauth://totp/Masri-M') && r.secret, 'QR/secret aktivasi tersedia');
  const secret = r.secret as string;
  const db0 = await q1(`select totp_pending_secret from users where email='mfa.finance@masri-m.local'`);
  check(!db0.totp_pending_secret.includes(secret), 'secret tidak tersimpan sebagai teks asli');

  r = await raw('POST', '/auth/totp/enable', { code: '000000' }, ck);
  check(r.s === 400, 'kode salah saat aktivasi ditolak');
  const step = currentStep();
  r = await raw('POST', '/auth/totp/enable', { code: hotp(secret, step) }, ck);
  check(r.s === 200 && r.backupCodes.length === 10 && r.user.mfaSetupRequired === false, 'aktivasi berhasil + 10 kode cadangan');
  const backup = r.backupCodes as string[];

  r = await raw('POST', '/auth/login', { email: 'mfa.finance@masri-m.local', password: P });
  check(r.s === 200 && r.mfaRequired && r.mfaToken && !r.cookie, 'password benar: minta kode, belum ada sesi');
  const tok = r.mfaToken;
  r = await raw('POST', '/auth/login/totp', { mfaToken: tok, code: hotp(secret, step) });
  check(r.s === 401, 'kode yang sudah dipakai saat aktivasi tidak bisa dipakai ulang');
  r = await raw('POST', '/auth/login/totp', { mfaToken: tok, code: backup[0] });
  check(r.s === 200 && r.cookie, 'kode cadangan diterima -> sesi dibuat');
  r = await raw('POST', '/auth/login/totp', { mfaToken: tok, code: backup[0] });
  check(r.s === 401, 'kode cadangan sekali pakai');
  r = await raw('POST', '/auth/login/totp', { mfaToken: tok, code: hotp(secret, step + 1) });
  check(r.s === 200, 'kode langkah berikutnya (toleransi jam) diterima');
  r = await raw('POST', '/auth/login/totp', { mfaToken: 'palsu.token.xx', code: hotp(secret, step + 1) });
  check(r.s === 401, 'token verifikasi palsu ditolak');

  r = await raw('POST', '/auth/totp/disable', { password: P, code: backup[1] }, (await raw('POST', '/auth/login/totp', { mfaToken: tok, code: backup[2] })).cookie);
  check(r.s === 403, 'peran wajib tidak bisa mematikan Authenticator');
});

test('Kode Authenticator salah berulang mengunci akun sementara', async () => {
  process.env.STAFF_TOTP_REQUIRED = 'true';
  const r0 = await raw('POST', '/auth/login', { email: 'mfa.finance@masri-m.local', password: P });
  let r: Record<string, any> = {};
  for (let i = 0; i < 5; i++) r = await raw('POST', '/auth/login/totp', { mfaToken: r0.mfaToken, code: '11111' + i });
  r = await raw('POST', '/auth/login/totp', { mfaToken: r0.mfaToken, code: '123456' });
  check(r.s === 429, `akun terkunci setelah 5 kode salah (${r.s})`);
  const a = await q1(`select count(*)::int n from audit_logs where action in ('auth.totp_failed','auth.account_locked') and entity_id=(select id::text from users where email='mfa.finance@masri-m.local')`);
  check(a.n >= 5, 'percobaan gagal tercatat di audit log');
  await pool.query(`update users set locked_until=null, failed_login_count=0 where email='mfa.finance@masri-m.local'`);
});

test('Peran tidak wajib: Authenticator opsional & bisa dimatikan; Super Admin bisa reset', async () => {
  process.env.STAFF_TOTP_REQUIRED = 'true';
  let r = await raw('POST', '/auth/login', { email: 'mfa.support@masri-m.local', password: P });
  check(r.s === 200 && r.user.mfaSetupRequired === false, 'helpdesk tidak wajib aktivasi');
  const ck = r.cookie!;
  r = await raw('GET', '/auth/totp', undefined, ck);
  check(r.required === false && r.enabled === false, 'status: tidak wajib, belum aktif');
  const setup = await raw('POST', '/auth/totp/setup', {}, ck);
  const step = currentStep();
  await raw('POST', '/auth/totp/enable', { code: hotp(setup.secret, step) }, ck);
  r = await raw('POST', '/auth/totp/disable', { password: P, code: hotp(setup.secret, step + 1) }, ck);
  check(r.s === 200, 'peran opsional bisa mematikan dengan password + kode');

  // Reset oleh Super Admin (Super Admin uji sudah aktivasi -> login 2 langkah)
  r = await raw('POST', '/auth/login', { email: 'mfa.sa@masri-m.local', password: P });
  const sa = await raw('POST', '/auth/totp/setup', {}, r.cookie);
  const s2 = currentStep();
  await raw('POST', '/auth/totp/enable', { code: hotp(sa.secret, s2) }, r.cookie);
  const l1 = await raw('POST', '/auth/login', { email: 'mfa.sa@masri-m.local', password: P });
  const saCk = (await raw('POST', '/auth/login/totp', { mfaToken: l1.mfaToken, code: hotp(sa.secret, s2 + 1) })).cookie!;
  const fin = await q1(`select id from users where email='mfa.finance@masri-m.local'`);
  r = await raw('GET', '/admin/users?q=mfa.finance', undefined, saCk);
  r = await raw('POST', `/admin/users/${fin.id}/reset-totp`, {}, saCk);
  check(r.s === 200, `Super Admin me-reset Authenticator staf (${r.s} ${r.error ?? ''})`);
  const after = await q1(`select totp_enabled_at, totp_secret from users where id=$1`, [fin.id]);
  check(after.totp_enabled_at === null && after.totp_secret === null, 'Authenticator staf terhapus');
  r = await raw('POST', '/auth/login', { email: 'mfa.finance@masri-m.local', password: P });
  check(r.s === 200 && r.user.mfaSetupRequired === true, 'setelah reset: login biasa lalu wajib aktivasi ulang');

  // Bersihkan agar tes lain (login 1 langkah) tidak terpengaruh
  await pool.query(`update users set totp_secret=null, totp_pending_secret=null, totp_enabled_at=null, totp_last_step=null, totp_backup_codes=null where email like 'mfa.%@masri-m.local'`);
  delete process.env.STAFF_TOTP_REQUIRED;
});
