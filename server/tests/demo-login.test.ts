import { afterAll, beforeAll, expect, test } from 'vitest';
import { checkProduction } from '../src/lib/prod-check.js';
import { api, q1, startApp } from './helpers.js';

/** Saklar DEMO_LOGIN: mati = login ketat seperti biasa; hidup = pilih peran/nasabah contoh langsung masuk. */
let app: Awaited<ReturnType<typeof startApp>>;
let B = '';
const raw = async (method: string, path: string, body?: unknown, cookie?: string) => {
  const res = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0], ...((await res.json().catch(() => ({}))) as object) } as Record<string, any>;
};

beforeAll(async () => { app = await startApp(); B = api(); });
afterAll(() => { delete process.env.DEMO_LOGIN; app.server.close(); });

test('Saklar mati (bawaan): daftar demo kosong, login demo ditolak', async () => {
  delete process.env.DEMO_LOGIN;
  expect((await raw('GET', '/auth/demo')).enabled).toBe(false);
  expect((await raw('POST', '/auth/demo/staff', { role: 'finance' })).s).toBe(404);
  const c = await q1(`select id from customers where phone is not null order by created_at limit 1`);
  expect((await raw('POST', '/auth/demo/customer', { customerId: c.id })).s).toBe(404);
});

test('Saklar hidup: pilih peran staf langsung masuk tanpa password, tercatat di audit', async () => {
  process.env.DEMO_LOGIN = 'true';
  const d = await raw('GET', '/auth/demo');
  expect(d.enabled).toBe(true);
  expect(d.staff.some((u: any) => u.roleCode === 'finance')).toBe(true);
  expect(d.customers.length).toBeGreaterThan(0);
  expect(d.staff[0].passwordHash).toBeUndefined();

  const r = await raw('POST', '/auth/demo/staff', { role: 'finance' });
  expect(r.s).toBe(200);
  expect(r.user.roleCode).toBe('finance');
  expect(r.user.mfaSetupRequired).toBe(false);
  const me = await raw('GET', '/auth/me', undefined, r.cookie);
  expect(me.s).toBe(200);
  expect(me.user.roleCode).toBe('finance');
  const a = await q1(`select count(*)::int n from audit_logs where action = 'auth.demo_login'`);
  expect(a.n).toBeGreaterThan(0);
  expect((await raw('POST', '/auth/demo/staff', { role: 'tidak-ada' })).s).toBe(404);
});

test('Saklar hidup: nasabah contoh langsung masuk Akun Saya', async () => {
  process.env.DEMO_LOGIN = 'true';
  const d = await raw('GET', '/auth/demo');
  const r = await raw('POST', '/auth/demo/customer', { customerId: d.customers[0].id });
  expect(r.s).toBe(200);
  expect(r.cookie).toMatch(/^masri_customer=/);
  const me = await raw('GET', '/customer/me', undefined, r.cookie);
  expect(me.s).toBe(200);
  expect(me.security.needsPassword).toBe(false);
});

test('Production sungguhan menolak DEMO_LOGIN; staging (ALLOW_INSECURE_PRODUCTION) hanya peringatan', () => {
  expect(checkProduction({ DEMO_LOGIN: 'true' }).errors.join('\n')).toMatch(/DEMO_LOGIN/);
  const staging = checkProduction({ DEMO_LOGIN: 'true', ALLOW_INSECURE_PRODUCTION: 'true' });
  expect(staging.errors).toEqual([]);
  expect(staging.warnings.join('\n')).toMatch(/DEMO_LOGIN/);
});
