import { afterAll, beforeAll, expect, test } from 'vitest';
import { api, pool, startApp, startFakes, waCode } from './helpers.js';

/** Profil Akun Saya: selfie (privat), data pribadi, domisili, lokasi, kunci data KYC. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>, fakes: ReturnType<typeof startFakes>;
let B = '', ck = '';
const PHONE = '081277779300', E164 = '6281277779300';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('selfie-uji-'.repeat(20))]);

const req = async (method: string, path: string, body?: unknown, cookie = ck, type = 'application/json') => {
  const res = await fetch(B + path, { method, headers: { 'content-type': type, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) });
  const ctype = res.headers.get('content-type') ?? '';
  return { s: res.status, headers: res.headers, buf: ctype.startsWith('image/') ? Buffer.from(await res.arrayBuffer()) : null, ...(ctype.includes('json') ? ((await res.json()) as object) : {}) } as Record<string, any>;
};

beforeAll(async () => {
  fakes = startFakes(); app = await startApp(); B = api();
  const n = fakes.wa.length;
  await req('POST', '/customer/auth/request-otp', { phone: PHONE }, '');
  const r = await fetch(`${B}/customer/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: PHONE, code: await waCode(fakes, E164, n) }) });
  ck = r.headers.get('set-cookie')!.split(';')[0];
});
afterAll(async () => { app.server.close(); fakes.server.close(); });

test('Foto profil (selfie): hanya gambar, maks 5 MB, privat (wajib login)', async () => {
  let r = await req('POST', '/customer/profile/avatar', Buffer.from('%PDF-1.4 bukan foto'), ck, 'application/octet-stream');
  check(r.s === 400, 'bukan gambar ditolak');
  r = await req('POST', '/customer/profile/avatar', Buffer.alloc(6 * 1024 * 1024, 1), ck, 'image/jpeg');
  check(r.s === 413, `lebih dari 5 MB ditolak (${r.s})`);
  r = await req('POST', '/customer/profile/avatar', PNG, ck, 'image/png');
  check(r.s === 200 && r.avatarUrl?.startsWith('/api/customer/profile/avatar'), 'selfie tersimpan');
  r = await req('GET', '/customer/profile/avatar');
  check(r.s === 200 && r.buf?.equals(PNG) && /private/.test(r.headers.get('cache-control')), 'pemilik bisa melihat (cache privat)');
  r = await req('GET', '/customer/profile/avatar', undefined, '');
  check(r.s === 401, 'tanpa login tidak bisa melihat foto');
  const key = (await pool.query(`select avatar_key from customers where phone='+${E164}'`)).rows[0].avatar_key as string;
  check(key.startsWith('customer/') && key.includes('/avatar/'), 'disimpan di folder privat nasabah');
  r = await req('GET', '/customer/me');
  check(r.profile.avatarUrl, 'URL foto ada di /customer/me');
});

test('Data pribadi, domisili berbeda dari KTP, lokasi; data KYC terkunci', async () => {
  let r = await req('PATCH', '/customer/profile', { domicile: { sameAsId: false, address: 'Jl. Kos 2' } });
  check(r.s === 400, 'domisili berbeda wajib alamat & kota');
  r = await req('PATCH', '/customer/profile', { birthDate: '2015-01-01' });
  check(r.s === 400, 'usia < 17 ditolak');
  r = await req('PATCH', '/customer/profile', {
    gender: 'female', birthPlace: 'Padang', birthDate: '1992-04-17', maritalStatus: 'married', occupation: 'Guru', address: 'Jl. KTP 1', city: 'Payakumbuh',
    domicile: { sameAsId: false, address: 'Jl. Kos 2 No. 5', village: 'Kuningan', district: 'Setiabudi', city: 'Jakarta Selatan', province: 'DKI Jakarta', postalCode: '12950' },
    geo: { lat: -6.2297419, lng: 106.8295712, accuracyM: 18.4 },
  });
  check(r.s === 200 && r.domicile.city === 'Jakarta Selatan' && r.domicile.sameAsId === false, 'domisili tersimpan');
  check(r.geo.lat === -6.229742 && r.geo.accuracyM === 18, 'lokasi dibulatkan (6 desimal ≈ 11 cm, akurasi meter)');
  r = await req('PATCH', '/customer/profile', { geo: null });
  check(r.geo === null, 'lokasi bisa dihapus nasabah');
  r = await req('PATCH', '/customer/profile', { domicile: { sameAsId: true } });
  check(r.domicile.sameAsId && r.domicile.address === null, 'domisili = KTP');

  await pool.query(`update customers set kyc_status='verified' where phone='+${E164}'`);
  r = await req('PATCH', '/customer/profile', { birthDate: '1990-01-01' });
  check(r.s === 409, 'tanggal lahir terverifikasi KYC tidak bisa diubah sendiri');
  r = await req('PATCH', '/customer/profile', { occupation: 'Wiraswasta' });
  check(r.s === 200 && r.occupation === 'Wiraswasta' && r.kycLocked, 'data non-identitas tetap bisa diubah');
  r = await req('GET', '/customer/privacy/export');
  const prof = r.profiles?.[0] ?? {};
  check(!('totpBackupCodes' in prof) && !('passwordHash' in prof) && !('avatarKey' in prof), 'unduhan data pribadi tanpa hash/kode/kunci penyimpanan');
});
