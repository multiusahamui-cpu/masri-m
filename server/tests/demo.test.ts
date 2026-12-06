import { afterAll, expect, test } from 'vitest';
import { DEMO_PHONE_PREFIX, isDemoRecipient, showCodeOnScreen } from '../src/lib/demo.js';
import { processOutbox } from '../src/lib/notify.js';
import { pool, q1 } from './helpers.js';

/** Mode demo: kode OTP di layar hanya bila diizinkan; nomor fiktif demo tidak pernah dikirim ke penyedia. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
const KEYS = ['ENABLE_DEV_SIMULATION', 'WHATSAPP_PROVIDER', 'FONNTE_TOKEN', 'SMTP_URL'] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const setEnv = (v: Partial<Record<(typeof KEYS)[number], string | undefined>>) => {
  for (const k of KEYS) { const x = k in v ? v[k] : saved[k]; if (x === undefined) delete process.env[k]; else process.env[k] = x; }
};
afterAll(() => setEnv({}));

test('Kode di layar: hanya mode dev/demo, berhenti untuk nomor sungguhan begitu Fonnte aktif', () => {
  const demo = `+${DEMO_PHONE_PREFIX}1234`, real = '+6281234567890';
  check(isDemoRecipient(demo) && isDemoRecipient(demo.slice(1)) && !isDemoRecipient(real), 'pola nomor demo dikenali');
  setEnv({ ENABLE_DEV_SIMULATION: 'false', WHATSAPP_PROVIDER: 'log', FONNTE_TOKEN: undefined, SMTP_URL: undefined });
  check(!showCodeOnScreen('whatsapp', real), 'tanpa mode demo/dev: kode tidak pernah tampil');
  setEnv({ ENABLE_DEV_SIMULATION: 'true', WHATSAPP_PROVIDER: 'log', FONNTE_TOKEN: undefined, SMTP_URL: undefined });
  check(showCodeOnScreen('whatsapp', real) && showCodeOnScreen('email', 'a@b.c'), 'WhatsApp/email belum tersambung: kode tampil');
  check(!showCodeOnScreen('totp', real), 'kode Authenticator tidak pernah ditampilkan');
  setEnv({ ENABLE_DEV_SIMULATION: 'true', WHATSAPP_PROVIDER: 'fonnte', FONNTE_TOKEN: 'tok', SMTP_URL: 'smtp://x' });
  check(!showCodeOnScreen('whatsapp', real) && !showCodeOnScreen('email', 'a@b.c'), 'Fonnte & SMTP aktif: kode nomor sungguhan TIDAK tampil');
  check(showCodeOnScreen('whatsapp', demo), 'nomor fiktif demo tetap tampil di layar (tidak dikirim)');
});

test('Outbox: pesan ke nomor fiktif demo ditahan, tidak dikirim ke penyedia', async () => {
  const demo = `${DEMO_PHONE_PREFIX}7777`;
  const { id } = await q1(`insert into notification_outbox (channel, recipient, template, subject, body) values ('whatsapp', $1, 'otp', 'Kode', 'Kode Anda 123456') returning id`, [demo]);
  await processOutbox(200);
  const row = await q1(`select status, last_error, body from notification_outbox where id = $1`, [id]);
  check(row.status === 'skipped' && /fiktif/.test(row.last_error) && !row.body.includes('123456'), `ditahan & kode disamarkan (${row.status})`);
  void pool;
});
