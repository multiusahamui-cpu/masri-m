import { afterAll, beforeAll, expect, test } from 'vitest';
import { hashPassword } from '../src/lib/security.js';
import { serviceStatus } from '../src/lib/service-hours.js';
import { api, call, login, P, pool, q1, startApp } from './helpers.js';

/** Website nasabah: jam layanan & status Buka/Tutup, cabang, konten (cara memesan, FAQ, janji layanan, kebijakan). */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>;
let B = '';
const HOURS = { mon: '08:00-17:00', tue: '08:00-17:00', wed: '08:00-17:00', thu: '08:00-17:00', fri: '08:00-17:00', sat: '08:00-13:00', sun: null };
const at = (iso: string) => new Date(iso); // waktu UTC; WIB = UTC+7

beforeAll(async () => { app = await startApp(); B = api(); });
afterAll(async () => { app.server.close(); });

test('Status Buka/Tutup sesuai zona waktu, Sabtu setengah hari, Minggu & hari libur', () => {
  const tz = 'Asia/Jakarta';
  let s = serviceStatus(HOURS, [], tz, at('2026-12-07T03:00:00Z')); // Senin 10.00 WIB
  check(s.open && s.closesAt === '17:00', 'Senin 10.00: buka, tutup 17.00');
  s = serviceStatus(HOURS, [], tz, at('2026-12-07T10:30:00Z')); // Senin 17.30 WIB
  check(!s.open && s.nextOpen?.date === '2026-12-08' && s.nextOpen.time === '08:00', 'Senin 17.30: tutup, buka Selasa 08.00');
  s = serviceStatus(HOURS, [], tz, at('2026-12-05T07:00:00Z')); // Sabtu 14.00 WIB
  check(!s.open && s.nextOpen?.day === 'mon', 'Sabtu 14.00: tutup (Sabtu sampai 13.00), buka Senin');
  s = serviceStatus(HOURS, [], tz, at('2026-12-06T02:00:00Z')); // Minggu
  check(!s.open && s.nextOpen?.date === '2026-12-07', 'Minggu tutup');
  s = serviceStatus(HOURS, [{ date: '2026-12-07', name: 'Libur uji' }], tz, at('2026-12-07T03:00:00Z'));
  check(!s.open && s.holiday === 'Libur uji' && s.nextOpen?.date === '2026-12-08', 'hari libur: tutup, buka hari kerja berikutnya');
  s = serviceStatus(HOURS, [], tz, at('2026-12-07T00:30:00Z')); // Senin 07.30 WIB
  check(!s.open && s.nextOpen?.date === '2026-12-07' && s.nextOpen.time === '08:00', 'Senin 07.30: belum buka, buka hari ini 08.00');
  s = serviceStatus(HOURS, [], 'Asia/Kuala_Lumpur', at('2026-12-07T02:30:00Z')); // 10.30 waktu Malaysia (UTC+8)
  check(s.open, 'zona waktu Malaysia dihitung terpisah');
});

test('Endpoint publik: status layanan, cabang, konten 3 bahasa dengan angka dari Parameter Bisnis', async () => {
  let r = await call('GET', `${B}/public/site?country=ID&lang=id`);
  check(r.s === 200 && r.service.hours.sat === '08:00-13:00' && r.service.hours.sun === null, 'jam layanan bawaan: Sen–Jum 08–17, Sab 08–13, Minggu tutup');
  check(typeof r.service.status.open === 'boolean' && r.service.timezone === 'Asia/Jakarta', 'status buka/tutup & zona waktu');
  check(r.branches.length >= 3 && r.branches.every((b: any) => b.status && b.hours), 'daftar cabang dengan status');
  const all = JSON.stringify(r.content);
  check(!/\{[a-z_]+\}/.test(all), 'semua placeholder terisi');
  const minDp = (await q1(`select value from business_configs where key='credit.min_down_payment_pct' and country_code='ID'`))?.value ?? 10;
  check(r.content.faq.items.some((i: any) => i.a.includes(`${minDp}%`)), `FAQ memakai uang muka minimum dari parameter (${minDp}%)`);
  check(r.content['order.cash'].items.length === 4 && r.content['order.credit'].items.length === 5 && r.content.compare.items.length >= 4, 'cara memesan tunai & cicilan + perbandingan');
  r = await call('GET', `${B}/public/site?country=ID&lang=en`);
  check(r.content.faq.title === 'Frequently asked questions', 'konten bahasa Inggris');
  r = await call('GET', `${B}/public/site?country=MY&lang=ms`);
  check(r.service.timezone === 'Asia/Kuala_Lumpur' && /RM/.test(JSON.stringify(r.content)), 'Malaysia: zona waktu & mata uang RM');

  const jkt = await q1(`select id from branches where code='JKT01'`);
  await pool.query(`update branches set opening_hours=$1, whatsapp='+6281111222333', maps_url='https://maps.example/jkt' where id=$2`, [JSON.stringify({ ...HOURS, sat: null }), jkt.id]);
  r = await call('GET', `${B}/public/site?country=ID&lang=id`);
  const b = r.branches.find((x: any) => x.id === jkt.id);
  check(b.ownHours && b.hours.sat === null && b.whatsapp === '+6281111222333' && b.mapsUrl, 'cabang dengan jam & WA sendiri');
});

test('Marketing mengedit konten (per negara & bahasa); peran lain tidak bisa; bisa kembali ke bawaan', async () => {
  const mkt = await login('mkt@masri-m.local');
  let r = await mkt.get('/marketing/site-content?country=ID&lang=id');
  const faq = r.blocks.find((x: any) => x.key === 'faq');
  check(faq && faq.kind === 'faq' && faq.fields.includes('q') && !faq.override, 'editor menampilkan isi bawaan');
  r = await call('PUT', `${B}/marketing/site-content/faq`, { country: 'ID', lang: 'id', title: 'FAQ', items: [{ cat: 'Umum', q: 'Tanya?' }] }, { cookie: mkt.cookie });
  check(r.s === 400, 'butir tidak lengkap ditolak');
  r = await call('PUT', `${B}/marketing/site-content/faq`, { country: 'ID', lang: 'id', title: 'Tanya Jawab Ramadan', items: [{ cat: 'Promo', q: 'Ada promo Ramadan?', a: 'Ada, gratis ongkir mulai {free_shipping_min}.' }] }, { cookie: mkt.cookie });
  check(r.s === 200, `Marketing menyimpan FAQ ${r.s} ${r.error} ${JSON.stringify(r.details)}`);
  r = await call('GET', `${B}/public/site?country=ID&lang=id`);
  check(r.content.faq.title === 'Tanya Jawab Ramadan' && !/\{/.test(r.content.faq.items[0].a), 'website memakai FAQ baru, placeholder terisi');
  r = await call('GET', `${B}/public/site?country=ID&lang=en`);
  check(r.content.faq.title === 'Frequently asked questions', 'bahasa lain tidak ikut berubah');

  const ao = await login('ao.jkt@masri-m.local');
  r = await call('PUT', `${B}/marketing/site-content/faq`, { country: 'ID', lang: 'id', title: 'x', items: [{ cat: 'a', q: 'b', a: 'c' }] }, { cookie: ao.cookie });
  check(r.s === 403, 'AO tidak bisa mengubah konten website');
  r = await call('PUT', `${B}/marketing/site-content/rahasia`, { country: 'ID', lang: 'id', title: 'x' }, { cookie: mkt.cookie });
  check(r.s === 404, 'kunci tak dikenal ditolak');
  r = await call('DELETE', `${B}/marketing/site-content/faq?country=ID&lang=id`, undefined, { cookie: mkt.cookie });
  r = await call('GET', `${B}/public/site?country=ID&lang=id`);
  check(r.content.faq.title === 'Tanya jawab', 'kembali ke isi bawaan');
  const audit = await q1(`select count(*)::int n from audit_logs where action like 'site_content.%'`);
  check(audit.n >= 2, 'perubahan konten tercatat di audit log');
});

test('Super Admin mengatur jam, WhatsApp & peta cabang (divalidasi)', async () => {
  const ho = await q1(`select id from branches where type='head_office'`);
  await pool.query(`insert into users (email, full_name, password_hash, role_code, branch_id, must_change_password) values ('site.sa@masri-m.local','SA Uji Situs',$1,'super-admin',$2,false)`, [await hashPassword(P), ho.id]);
  const sa = await login('site.sa@masri-m.local');
  const bdg = await q1(`select id from branches where code='BDG01'`);
  let r = await call('PATCH', `${B}/admin/branches/${bdg.id}`, { openingHours: { ...HOURS, mon: '17:00-08:00' } }, { cookie: sa.cookie });
  check(r.s === 400, 'jam tutup sebelum jam buka ditolak');
  r = await call('PATCH', `${B}/admin/branches/${bdg.id}`, { mapsUrl: 'http://tidak-aman' }, { cookie: sa.cookie });
  check(r.s === 400, 'tautan peta wajib https');
  r = await call('PATCH', `${B}/admin/branches/${bdg.id}`, { openingHours: { ...HOURS, sun: '10:00-14:00' }, whatsapp: '+62227300002', mapsUrl: 'https://maps.example/bdg' }, { cookie: sa.cookie });
  check(r.s === 200 && r.branch.openingHours.sun === '10:00-14:00', 'jam cabang tersimpan (Minggu buka)');
  r = await call('PATCH', `${B}/admin/branches/${bdg.id}`, { openingHours: null }, { cookie: sa.cookie });
  check(r.s === 200 && r.branch.openingHours === null, 'kembali mengikuti jam umum');
});
