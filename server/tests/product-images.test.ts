import { afterAll, beforeAll, expect, test } from 'vitest';
import { api, call, login, q1, startApp } from './helpers.js';

/** Foto produk: unggah (drag & drop / pilih file), ambil dari URL dengan pengaman SSRF, penyajian publik. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
let B = '';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('foto-produk-uji'.repeat(20))]);

beforeAll(async () => { app = await startApp(); B = api(); });
afterAll(async () => { app.server.close(); });

test('Unggah foto produk, tampil publik dengan cache; file bukan gambar ditolak', async () => {
  const adm = await login('sysadmin@masri-m.local');
  const p = await q1(`select id from products order by created_at limit 1`);
  const before = (await q1(`select jsonb_array_length(images) n from products where id=$1`, [p.id])).n;
  let res = await fetch(`${B}/products/${p.id}/images`, { method: 'POST', headers: { cookie: adm.cookie, 'content-type': 'image/png' }, body: PNG });
  let j = await res.json() as any;
  check(res.status === 201 && /^\/api\/public\/media\/product\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.png$/.test(j.url) && j.images.length === before + 1, `foto tersimpan (${res.status} ${j.error ?? j.url})`);
  const pubRes = await fetch(`${B}${j.url.replace('/api', '')}`);
  check(pubRes.status === 200 && Buffer.from(await pubRes.arrayBuffer()).equals(PNG) && /immutable/.test(pubRes.headers.get('cache-control') ?? ''), 'foto disajikan publik tanpa login, cache panjang');
  res = await fetch(`${B}/products/${p.id}/images`, { method: 'POST', headers: { cookie: adm.cookie, 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.4 bukan foto') });
  check(res.status === 400, 'file bukan gambar ditolak');
  const ao = await login('ao.jkt@masri-m.local');
  res = await fetch(`${B}/products/${p.id}/images`, { method: 'POST', headers: { cookie: ao.cookie, 'content-type': 'image/png' }, body: PNG });
  check(res.status === 403, 'hanya System Admin yang boleh menambah foto');
  const r = await call('PATCH', `${B}/products/${p.id}`, { images: ['/api/public/media/customer/rahasia.jpg'] }, { cookie: adm.cookie });
  check(r.s === 400, 'path selain foto produk ditolak');
  const cust = await fetch(`${B}/public/media/customer/00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000000.jpg`);
  check([401, 404].includes(cust.status), `file nasabah tidak bisa diakses lewat jalur media publik (${cust.status})`);
});

test('Ambil dari URL: hanya https publik (alamat internal ditolak)', async () => {
  const adm = await login('sysadmin@masri-m.local');
  const p = await q1(`select id from products order by created_at limit 1`);
  for (const url of ['http://example.com/a.jpg', 'https://127.0.0.1/a.jpg', 'https://localhost/a.jpg', 'https://169.254.169.254/latest/meta-data']) {
    const r = await call('POST', `${B}/products/${p.id}/images/from-url`, { url }, { cookie: adm.cookie });
    check(r.s === 400, `ditolak: ${url} (${r.error})`);
  }
});
