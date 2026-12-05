import { afterAll, beforeAll, expect, test } from 'vitest';
import { confirmPayment } from '../src/lib/payments.js';
import { syncJournals } from '../src/lib/accounting.js';
import { activeCredit, api, login, pool, q1, startApp, startFakes, waCode } from './helpers.js';

/** Dompet Masri-M: KYC dompet (MFA + review BM), top-up, bayar angsuran dengan PIN, batas, jurnal, balapan, PIN terkunci. */
const check = (c: unknown, m: string) => expect(c, m).toBeTruthy();
let app: Awaited<ReturnType<typeof startApp>>, fakes: ReturnType<typeof startFakes>;
let B = '', ck = '';
const LOCAL = '081277779500', E164 = '6281277779500', NIK = '3273019999995001';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('foto-ktp-uji'.repeat(10))]);
let credit: Record<string, any>;

const req = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(B + path, { method, headers: { 'content-type': raw ? 'image/png' : 'application/json', cookie: ck, ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  return { s: res.status, ...((await res.json().catch(() => ({}))) as object) } as Record<string, any>;
};
async function stepUp(action: string) {
  const n = fakes.wa.length;
  const r = await req('POST', '/customer/security/step-up', { action });
  const code = await waCode(fakes, E164, n);
  const v = await req('POST', '/customer/security/step-up/verify', { mfaToken: r.mfaToken, action, code });
  expect(v.s, v.error).toBe(200);
  return { 'x-step-up': v.stepUpToken };
}
const balance = async () => (await req('GET', '/customer/wallet')).wallet?.balance;

beforeAll(async () => {
  fakes = startFakes(); app = await startApp(); B = api();
  credit = await activeCredit('bdg', 'TV-LG-43UR', { phone: `+${E164}`, nik: '3273019999995099', name: 'Nasabah Dompet' });
  const n = fakes.wa.length;
  await fetch(`${B}/customer/auth/request-otp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: LOCAL }) });
  const r = await fetch(`${B}/customer/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: LOCAL, code: await waCode(fakes, E164, n) }) });
  ck = r.headers.get('set-cookie')!.split(';')[0];
  await req('POST', '/customer/security/pin', { pin: '820417', confirm: '820417' }, await stepUp('security'));
});
afterAll(async () => { app.server.close(); fakes.server.close(); });

test('KYC dompet: foto privat, wajib MFA, NIK unik, disetujui Business Manager', async () => {
  let r = await req('GET', '/customer/wallet');
  check(r.enabled && !r.wallet && !r.kyc, 'belum punya dompet');
  r = await req('POST', '/customer/wallet/topup', { amount: 100000, method: 'va', bank: 'bca' });
  check(r.s === 409, 'top-up ditolak sebelum KYC');
  r = await req('POST', '/customer/wallet/kyc/submit', { nik: NIK, fullName: 'Nasabah Dompet', birthDate: '1989-03-03' }, await stepUp('wallet-kyc'));
  check(r.s === 400 && /Unggah foto/.test(r.error), 'wajib foto KTP & selfie');
  check((await req('POST', '/customer/wallet/kyc/photo?kind=id', PNG)).s === 200, 'foto KTP');
  check((await req('POST', '/customer/wallet/kyc/photo?kind=selfie', PNG)).s === 200, 'selfie memegang KTP');
  r = await req('POST', '/customer/wallet/kyc/submit', { nik: NIK, fullName: 'Nasabah Dompet', birthDate: '1989-03-03' });
  check(r.s === 428, 'tanpa MFA ditolak');
  const other = await q1(`select nik from customers where nik is not null and phone not like '%${E164.slice(2)}' limit 1`);
  r = await req('POST', '/customer/wallet/kyc/submit', { nik: other.nik, fullName: 'Nasabah Dompet', birthDate: '1989-03-03' }, await stepUp('wallet-kyc'));
  check(r.s === 409, 'NIK milik nomor HP lain ditolak');
  r = await req('POST', '/customer/wallet/kyc/submit', { nik: NIK, fullName: 'Nasabah Dompet', birthDate: '1989-03-03' }, await stepUp('wallet-kyc'));
  check(r.s === 200 && r.kyc.status === 'submitted' && r.kyc.nik.includes('••'), 'KYC terkirim (NIK disamarkan di respons)');

  const ao = await login('ao.bdg@masri-m.local');
  check((await ao.get('/wallet-admin/kyc')).s === 403, 'AO tidak boleh memeriksa KYC dompet');
  const bm = await login('bm@masri-m.local');
  const list = await bm.get('/wallet-admin/kyc');
  const item = list.items.find((i: any) => i.nik === NIK);
  check(item, 'BM melihat antrean KYC');
  const photo = await fetch(`${B}/wallet-admin/kyc/${item.id}/photo/id`, { headers: { cookie: bm.cookie } });
  check(photo.status === 200 && Buffer.from(await photo.arrayBuffer()).equals(PNG), 'BM bisa melihat foto KTP (tercatat di audit)');
  r = await bm.post(`/wallet-admin/kyc/${item.id}/reject`, {});
  check(r.s === 400, 'penolakan wajib alasan');
  r = await bm.post(`/wallet-admin/kyc/${item.id}/approve`, {});
  check(r.s === 200, 'disetujui');
  r = await req('GET', '/customer/wallet');
  check(r.wallet?.status === 'active' && r.wallet.balance === 0 && r.wallet.walletNo.startsWith('DMP-'), `dompet aktif, saldo 0 ${r.s} ${r.error} ${JSON.stringify(r.wallet)}`);
});

test('Top-up: minimum, batas saldo Rp20 juta, lunas -> saldo & jurnal 2204', async () => {
  let r = await req('POST', '/customer/wallet/topup', { amount: 5000, method: 'va', bank: 'bca' });
  check(r.s === 400, 'di bawah minimum ditolak');
  r = await req('POST', '/customer/wallet/topup', { amount: 20_000_001, method: 'va', bank: 'bca' });
  check(r.s === 409, 'melebihi saldo maksimum ditolak');
  r = await req('POST', '/customer/wallet/topup', { amount: 1_000_000, method: 'va', bank: 'bca' });
  check(r.s === 201 && r.payment.vaNumber, 'VA top-up dibuat');
  const paymentNo = r.payment.paymentNo;
  r = await req('POST', '/customer/wallet/topup', { amount: 19_500_000, method: 'va', bank: 'bca' });
  check(r.s === 409, 'top-up menunggu ikut dihitung ke batas saldo');
  await confirmPayment(paymentNo, null, 'gw-uji');
  await confirmPayment(paymentNo, null, 'gw-uji');
  check(await balance() === 1_000_000, 'saldo bertambah sekali (webhook berulang tidak dobel)');
  const led = await q1(`select count(*)::int n from wallet_transactions t join payments p on p.id=t.payment_id where p.payment_no=$1`, [paymentNo]);
  check(led.n === 1, 'satu baris buku besar dompet');
  await syncJournals();
  const j = await q1(`select coalesce(sum(l.credit),0)::float cr from journal_lines l join journal_entries e on e.id=l.entry_id where e.source_no=$1 and l.account_code='2204'`, [paymentNo]);
  check(j.cr === 1_000_000, 'jurnal: Kredit 2204 Titipan Saldo Dompet');
});

test('Bayar angsuran dari saldo dengan PIN; saldo tidak bisa minus walau bayar paralel', async () => {
  let r = await req('POST', '/customer/wallet/pay', { kind: 'installment', creditId: credit.id, amount: 300_000, pin: '000000' });
  check(r.s === 400 && /PIN salah/.test(r.error), 'PIN salah ditolak');
  check(await balance() === 1_000_000, 'saldo utuh');
  const out0 = (await q1(`select sum(amount - paid_amount)::float v from installments where application_id=$1`, [credit.id])).v;
  r = await req('POST', '/customer/wallet/pay', { kind: 'installment', creditId: credit.id, amount: 300_000, pin: '820417' });
  check(r.s === 200 && r.balance === 700_000, `angsuran dibayar dari saldo (${r.error ?? ''})`);
  const out1 = (await q1(`select sum(amount - paid_amount)::float v from installments where application_id=$1`, [credit.id])).v;
  check(Math.abs(out0 - out1 - 300_000) < 0.01, 'sisa kewajiban berkurang 300.000');
  const p = await q1(`select method, channel, status from payments where payment_no=$1`, [r.paymentNo]);
  check(p.method === 'wallet' && p.status === 'paid', 'pembayaran metode dompet, lunas');
  await syncJournals();
  const j = await q1(`select coalesce(sum(l.debit),0)::float dr from journal_lines l join journal_entries e on e.id=l.entry_id where e.source_no=$1 and l.account_code='2204'`, [r.paymentNo]);
  check(j.dr === 300_000, 'jurnal: Debit 2204 (titipan berkurang), bukan kas masuk');

  r = await req('POST', '/customer/wallet/pay', { kind: 'installment', creditId: credit.id, amount: 800_000, pin: '820417' });
  check(r.s === 409 && /Saldo tidak cukup/.test(r.error), 'saldo tidak cukup');
  const results = await Promise.all([1, 2, 3].map(() => req('POST', '/customer/wallet/pay', { kind: 'installment', creditId: credit.id, amount: 300_000, pin: '820417' })));
  const ok = results.filter((x) => x.s === 200).length;
  const bal = await balance();
  check(ok === 2 && bal === 100_000, `bayar paralel: ${ok} berhasil, saldo ${bal} (tidak minus)`);
  const sum = await q1(`select sum(amount)::float s from wallet_transactions where wallet_id=(select id from wallets where wallet_no like 'DMP-%' order by created_at desc limit 1)`);
  check(Math.abs(sum.s - bal) < 0.01, 'saldo = jumlah buku besar dompet');
});

test('PIN terkunci setelah 5 salah; dompet beku tidak bisa dipakai; laporan staf', async () => {
  let r: Record<string, any> = {};
  for (let i = 0; i < 5; i++) r = await req('POST', '/customer/wallet/pay', { kind: 'installment', creditId: credit.id, amount: 10_000, pin: '99999' + i });
  check(r.s === 429, 'PIN terkunci pada kesalahan ke-5');
  r = await req('POST', '/customer/wallet/pay', { kind: 'installment', creditId: credit.id, amount: 10_000, pin: '820417' });
  check(r.s === 429, 'PIN benar pun ditolak saat terkunci');
  await pool.query(`update customers set pin_locked_until=null where pin_hash is not null and phone='+${E164}'`);

  const bm = await login('bm@masri-m.local');
  const fin = await login('acc@masri-m.local');
  const w = await fin.get('/wallet-admin/wallets');
  const mine = w.wallets.find((x: any) => x.phone === `+${E164}`);
  check(mine && w.totalBalance >= 100_000, 'Keuangan melihat daftar & total saldo dompet');
  check((await fin.post(`/wallet-admin/wallets/${mine.walletNo}/freeze`, { reason: 'uji' })).s === 403, 'Keuangan tidak bisa membekukan');
  r = await bm.post(`/wallet-admin/wallets/${mine.walletNo}/freeze`, { reason: 'Aktivitas mencurigakan (uji)' });
  check(r.s === 200, 'BM membekukan dompet');
  r = await req('POST', '/customer/wallet/pay', { kind: 'installment', creditId: credit.id, amount: 10_000, pin: '820417' });
  check(r.s === 423, 'dompet beku tidak bisa dipakai');
  await bm.post(`/wallet-admin/wallets/${mine.walletNo}/unfreeze`, {});
});
