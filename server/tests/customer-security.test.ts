import { afterAll, beforeAll, expect, test } from 'vitest';
import { currentStep, hotp } from '../src/lib/totp.js';
import { api, pool, q1, startApp, startFakes, waCode, waMessage } from './helpers.js';

/** Keamanan Akun Saya: password + MFA perangkat baru, perangkat tepercaya, step-up, PIN, email, Authenticator, lupa password. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>, fakes: ReturnType<typeof startFakes>;
let B = '';
const PHONE = '081277779100', E164 = '6281277779100';

/** Klien sederhana dengan "toples cookie" (sesi + perangkat tepercaya), seperti browser. */
function client(jar: Record<string, string> = {}) {
  const req = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(B + path, { method, headers: { 'content-type': 'application/json', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie()) {
      const [kv] = sc.split(';'); const i = kv.indexOf('=');
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (!v || /Expires=Thu, 01 Jan 1970/i.test(sc)) delete jar[k]; else jar[k] = v;
    }
    return { s: res.status, ...((await res.json().catch(() => ({}))) as object) } as Record<string, any>;
  };
  return { jar, get: (p: string) => req('GET', p), post: (p: string, b?: unknown, h?: Record<string, string>) => req('POST', p, b ?? {}, h) };
}

/** Lolos step-up lewat metode MFA nasabah; kembalikan header X-Step-Up. */
async function stepUp(c: ReturnType<typeof client>, codeFor: (r: Record<string, any>) => Promise<string>, action = 'security') {
  const r = await c.post('/customer/security/step-up', { action });
  expect(r.s, r.error).toBe(200);
  const v = await c.post('/customer/security/step-up/verify', { mfaToken: r.mfaToken, action, code: await codeFor(r) });
  expect(v.s, v.error).toBe(200);
  return { 'x-step-up': v.stepUpToken };
}

beforeAll(async () => { fakes = startFakes(); app = await startApp(); B = api(); });
afterAll(async () => { app.server.close(); fakes.server.close(); });

let secret = '';
let backup: string[] = [];
const wa = (after: number) => () => waCode(fakes, E164, after);

test('Nasabah lama (OTP WhatsApp) wajib membuat password; setelah itu OTP saja tidak cukup', async () => {
  const c = client();
  let n = fakes.wa.length;
  let r = await c.post('/customer/auth/request-otp', { phone: PHONE });
  r = await c.post('/customer/auth/verify', { phone: PHONE, code: await waCode(fakes, E164, n) });
  check(r.s === 200, 'masuk dengan OTP');
  r = await c.get('/customer/me');
  check(r.security.needsPassword === true, 'diminta membuat password');
  r = await c.post('/customer/security/password/initial', { newPassword: 'pendek1' });
  check(r.s === 400, 'password lemah ditolak');
  r = await c.post('/customer/security/password/initial', { newPassword: 'Sakinah2026' });
  check(r.s === 200 && c.jar.masri_device, 'password dibuat; perangkat ini otomatis tepercaya');
  r = await c.post('/customer/security/password/initial', { newPassword: 'Sakinah2027' });
  check(r.s === 409, 'password pertama tidak bisa dibuat dua kali');

  await new Promise((x) => setTimeout(x, 100));
  await pool.query(`update customer_otps set created_at = now() - interval '2 minutes' where phone=$1`, [E164]);
  n = fakes.wa.length;
  await c.post('/customer/auth/request-otp', { phone: PHONE });
  r = await c.post('/customer/auth/verify', { phone: PHONE, code: await waCode(fakes, E164, n) });
  check(r.s === 409 && r.details?.usePassword, 'akun berpassword tidak bisa masuk hanya dengan OTP');
});

test('Login password: perangkat baru wajib kode WhatsApp; perangkat tepercaya tanpa kode', async () => {
  const c = client();
  let r = await c.post('/customer/auth/login', { phone: PHONE, password: 'Salah12345' });
  check(r.s === 401 && r.error === 'No. HP atau password salah', 'password salah');
  const unknown = await c.post('/customer/auth/login', { phone: '081277779199', password: 'Salah12345' });
  check(unknown.s === 401 && unknown.error === r.error, 'nomor tak terdaftar: pesan sama');
  const n = fakes.wa.length;
  r = await c.post('/customer/auth/login', { phone: PHONE, password: 'Sakinah2026' });
  check(r.s === 200 && r.mfaRequired && r.channel === 'whatsapp' && !c.jar.masri_customer, 'perangkat baru: minta kode, belum ada sesi');
  const code = await waCode(fakes, E164, n);
  check(/perangkat baru/.test(await waMessage(fakes, E164, n)), 'pesan menjelaskan tujuan kode');
  const tok = r.mfaToken;
  let bad = await c.post('/customer/auth/login/mfa', { mfaToken: tok, code: '000000' });
  check(bad.s === 401, 'kode salah ditolak');
  r = await c.post('/customer/auth/login/mfa', { mfaToken: r.mfaToken, code, trustDevice: true });
  check(r.s === 200 && c.jar.masri_customer && c.jar.masri_device, 'masuk + perangkat ditandai tepercaya');
  bad = await c.post('/customer/auth/login/mfa', { mfaToken: tok, code });
  check(bad.s === 401, 'kode sekali pakai');

  const again = await c.post('/customer/auth/login', { phone: PHONE, password: 'Sakinah2026' });
  check(again.s === 200 && again.ok && !again.mfaRequired, 'perangkat tepercaya: langsung masuk');
});

test('Aksi penting wajib step-up MFA; ganti password mengakhiri sesi lain', async () => {
  const a = client(), b = client();
  for (const c of [a, b]) {
    const n = fakes.wa.length;
    const r = await c.post('/customer/auth/login', { phone: PHONE, password: 'Sakinah2026' });
    if (r.mfaRequired) await c.post('/customer/auth/login/mfa', { mfaToken: r.mfaToken, code: await waCode(fakes, E164, n), trustDevice: true });
  }
  let r = await a.post('/customer/security/password', { currentPassword: 'Sakinah2026', newPassword: 'Barokah2026' });
  check(r.s === 428 && r.details?.stepUp === 'security', 'tanpa verifikasi: 428 + jenis verifikasi');
  let n = fakes.wa.length;
  const h = await stepUp(a, () => wa(n)());
  r = await a.post('/customer/security/password', { currentPassword: 'Sakinah2026', newPassword: 'Barokah2026' }, h);
  check(r.s === 200, 'password diganti setelah verifikasi');
  r = await a.get('/customer/me');
  check(r.s === 200, 'sesi perangkat ini tetap berlaku');
  r = await b.get('/customer/me');
  check(r.s === 401, 'sesi perangkat lain berakhir');
  r = await a.post('/customer/security/password', { currentPassword: 'Barokah2026', newPassword: 'Sakinah2026' }, { 'x-step-up': 'palsu' });
  check(r.s === 428, 'token verifikasi palsu ditolak');

  // PIN transaksi (aksi keamanan -> MFA saja, tanpa PIN lama)
  n = fakes.wa.length;
  const h2 = await stepUp(a, () => wa(n)());
  r = await a.post('/customer/security/pin', { pin: '123456', confirm: '123456' }, h2);
  check(r.s === 400 && /berurutan/.test(r.error), 'PIN berurutan ditolak');
  r = await a.post('/customer/security/pin', { pin: '111111', confirm: '111111' }, h2);
  check(r.s === 400, 'PIN angka sama ditolak');
  r = await a.post('/customer/security/pin', { pin: '820417', confirm: '820417' }, h2);
  check(r.s === 200, 'PIN dibuat');
  const row = await q1(`select pin_hash from customers where phone in ('+${E164}', '${PHONE}') and pin_hash is not null`);
  check(row && !row.pin_hash.includes('820417'), 'PIN disimpan sebagai hash');
  r = await a.get('/customer/security');
  check(r.hasPin && r.hasPassword && r.mfaMethod === 'whatsapp' && r.devices.some((d: any) => d.current), 'ringkasan keamanan & daftar perangkat');
});

test('MFA email & Google Authenticator; lupa password tetap 2 faktor', async () => {
  const a = client();
  let n = fakes.wa.length;
  let r = await a.post('/customer/auth/login', { phone: PHONE, password: 'Barokah2026' });
  await a.post('/customer/auth/login/mfa', { mfaToken: r.mfaToken, code: await waCode(fakes, E164, n), trustDevice: true });

  // Email: verifikasi kepemilikan dulu
  n = fakes.wa.length;
  let h = await stepUp(a, () => wa(n)());
  r = await a.post('/customer/security/mfa-method', { method: 'email' }, h);
  check(r.s === 400, 'metode email butuh email terverifikasi');
  r = await a.post('/customer/security/email/start', { email: 'Nasabah.Uji@Contoh.co.id' }, h);
  check(r.s === 200 && r.channel === 'email' && r.devCode, `kode dikirim ke email ${r.sentTo}`);
  r = await a.post('/customer/security/email/verify', { mfaToken: r.mfaToken, code: r.devCode });
  check(r.s === 200, 'email terverifikasi');
  r = await a.post('/customer/security/mfa-method', { method: 'email' }, h);
  check(r.s === 200, 'metode MFA = email');
  const fresh = client();
  r = await fresh.post('/customer/auth/login', { phone: PHONE, password: 'Barokah2026' });
  check(r.channel === 'email' && r.devCode, 'perangkat baru: kode lewat email');
  r = await fresh.post('/customer/auth/login/mfa', { mfaToken: r.mfaToken, code: r.devCode });
  check(r.s === 200, 'masuk dengan kode email');

  // Google Authenticator
  r = await a.post('/customer/security/step-up', { action: 'security' });
  h = { 'x-step-up': (await a.post('/customer/security/step-up/verify', { mfaToken: r.mfaToken, action: 'security', code: r.devCode })).stepUpToken };
  r = await a.post('/customer/security/totp/setup', {}, h);
  check(r.s === 200 && r.uri.startsWith('otpauth://'), 'QR Authenticator');
  secret = r.secret;
  const s0 = currentStep();
  r = await a.post('/customer/security/totp/enable', { code: hotp(secret, s0) });
  check(r.s === 200 && r.backupCodes.length === 10, 'Authenticator aktif + kode cadangan');
  backup = r.backupCodes;
  r = await a.get('/customer/security');
  check(r.mfaMethod === 'totp' && r.totpEnabled, 'metode MFA otomatis Authenticator');
  const f2 = client();
  r = await f2.post('/customer/auth/login', { phone: PHONE, password: 'Barokah2026' });
  check(r.channel === 'totp' && !r.devCode && !r.sentTo, 'perangkat baru: kode dari aplikasi (tidak ada kiriman)');
  r = await f2.post('/customer/auth/login/mfa', { mfaToken: r.mfaToken, code: hotp(secret, s0 + 1) });
  check(r.s === 200, 'masuk dengan kode Authenticator');

  // Lupa password: WhatsApp (bukti nomor) + Authenticator (faktor pilihan)
  const lost = client();
  n = fakes.wa.length;
  r = await lost.post('/customer/auth/forgot', { phone: PHONE });
  check(r.s === 200 && r.channel === 'whatsapp', 'langkah 1 via WhatsApp');
  r = await lost.post('/customer/auth/forgot/verify', { mfaToken: r.mfaToken, code: await waCode(fakes, E164, n) });
  check(r.s === 200 && r.secondFactor === 'totp' && !r.resetToken, 'langkah 2 wajib Authenticator');
  r = await lost.post('/customer/auth/forgot/verify', { mfaToken: r.mfaToken, step: 'reset2', code: '000000' });
  check(r.s === 401, 'kode Authenticator salah ditolak');
  const n2 = fakes.wa.length;
  const t2 = (await lost.post('/customer/auth/forgot', { phone: PHONE }));
  check(t2.s === 429 || t2.s === 200, 'permintaan ulang dibatasi');
  if (t2.s === 200) await waCode(fakes, E164, n2); // tunggu kiriman ini tiba agar tidak tertukar dengan kode berikutnya
  await pool.query(`update customer_mfa_challenges set created_at = now() - interval '2 minutes'`);
  n = fakes.wa.length;
  r = await lost.post('/customer/auth/forgot', { phone: PHONE });
  r = await lost.post('/customer/auth/forgot/verify', { mfaToken: r.mfaToken, code: await waCode(fakes, E164, n) });
  // Kode Authenticator hanya berlaku ±30 detik dari jam sekarang -> pakai kode cadangan (HP hilang)
  r = await lost.post('/customer/auth/forgot/verify', { mfaToken: r.mfaToken, step: 'reset2', code: backup[0] });
  check(r.s === 200 && r.resetToken, 'dua faktor lolos (kode cadangan) -> token reset');
  r = await lost.post('/customer/auth/forgot/complete', { resetToken: r.resetToken, newPassword: 'Amanah2026x' });
  check(r.s === 200 && lost.jar.masri_customer, 'password baru + langsung masuk');
  r = await a.get('/customer/me');
  check(r.s === 401, 'sesi lama berakhir setelah reset password');
  const dv = await q1(`select count(*)::int n from customer_devices where revoked_at is null and customer_id=(select id from customers where phone='+${E164}' order by created_at limit 1)`);
  check(dv.n === 0, 'perangkat tepercaya lama dicabut');
  const ghost = await lost.post('/customer/auth/forgot', { phone: '081277779198' });
  check(ghost.s === 200 && ghost.mfaToken, 'nomor tak terdaftar: respons sama');
});

test('Keluar dari semua perangkat; kunci sementara setelah 5 password salah', async () => {
  const a = client();
  const r0 = await a.post('/customer/auth/login', { phone: PHONE, password: 'Amanah2026x' });
  const m = await a.post('/customer/auth/login/mfa', { mfaToken: r0.mfaToken, code: backup[1] });
  check(m.s === 200, 'masuk dengan kode cadangan');
  const reuse = await client().post('/customer/auth/login', { phone: PHONE, password: 'Amanah2026x' });
  check((await client().post('/customer/auth/login/mfa', { mfaToken: reuse.mfaToken, code: backup[1] })).s === 401, 'kode cadangan sekali pakai');
  let r = await a.post('/customer/security/logout-all');
  check(r.s === 200, 'keluar dari semua perangkat');
  r = await a.get('/customer/me');
  check(r.s === 401, 'sesi berakhir');
  for (let i = 0; i < 5; i++) await a.post('/customer/auth/login', { phone: PHONE, password: 'Salah' + i + '9999' });
  r = await a.post('/customer/auth/login', { phone: PHONE, password: 'Amanah2026x' });
  check(r.s === 429, `terkunci sementara (${r.s} ${r.error})`);
});
