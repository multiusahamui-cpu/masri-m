/**
 * Saldo awal dari CSV: kas & bank, stok, hutang pemasok, piutang lain-lain (lihat docs/MIGRASI-KONTRAK.md).
 * Default = PRATINJAU. Tambahkan --commit untuk menyimpan. --oleh = email akun Bookkeeping yang tercatat sebagai pembuat.
 *
 *   Server: docker compose exec -T api node dist/db/import-opening.js --jenis=stock --tanggal-saldo=2026-12-31 --oleh=acc@domain [--commit] < stok.csv
 *   Templat: ... import-opening.js --jenis=cash --templat > kas-bank.csv
 *   Jenis: cash | stock | payable | receivable
 */
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { db, pool } from './client.js';
import { users } from './schema.js';
import { OPENING_KINDS, importOpening, openingTemplateCsv, type OpeningKind } from '../lib/opening.js';

const fmt = (v: number) => v.toLocaleString('id-ID');
const LABEL = { ok: 'SIAP', error: 'SALAH', exists: 'SUDAH ADA', skip: 'DILEWATI' } as const;

async function main() {
  const args = process.argv.slice(2);
  const arg = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
  const kind = arg('jenis') as OpeningKind;
  if (!OPENING_KINDS.includes(kind)) throw new Error(`--jenis wajib: ${OPENING_KINDS.join(' | ')}`);
  if (args.includes('--templat') || args.includes('--template')) { process.stdout.write(openingTemplateCsv(kind)); return; }
  const commit = args.includes('--commit');
  const email = arg('oleh')?.toLowerCase();
  const [u] = email ? await db.select({ id: users.id, fullName: users.fullName, roleCode: users.roleCode }).from(users).where(eq(users.email, email)).limit(1) : [];
  if (!u || !['finance', 'super-admin'].includes(u.roleCode)) throw new Error('--oleh=<email akun Bookkeeping / Super Admin> wajib');
  const file = args.find((a) => !a.startsWith('--'));
  const text = file ? readFileSync(file, 'utf8') : readFileSync(0, 'utf8');
  const r = await importOpening(kind, text, { cutoverDate: arg('tanggal-saldo'), commit, actor: u }).catch((e) => {
    if (e?.status === 400 && commit) { console.error(`\nDITOLAK: ${e.message}\nJalankan tanpa --commit untuk melihat rincian.`); process.exitCode = 1; return null; }
    throw e;
  });
  if (!r) return;
  console.log(`\nSaldo awal ${r.title} · tanggal saldo ${r.cutoverDate} · ${commit ? 'IMPOR' : 'PRATINJAU (tidak ada yang disimpan)'}\n`);
  for (const p of r.rows) {
    console.log(`baris ${p.line}  [${LABEL[p.status]}]  ${p.branchCode}  ${p.label}  ${p.currency} ${fmt(p.amount)}`);
    for (const e of p.errors) console.log(`      ✗ ${e}`);
    for (const w of p.warnings) console.log(`      ! ${w}`);
  }
  const s = r.summary;
  console.log(`\nRingkasan: ${s.total} baris · ${s.ok} siap · ${s.errors} salah · ${s.exists} sudah ada · ${s.skipped} dilewati`);
  for (const [cur, v] of Object.entries(s.amount)) console.log(`  Total ${cur} ${fmt(v)}`);
  if (r.committed) console.log(`\nTERSIMPAN: ${r.imported.length} saldo.`);
  else if (s.errors) { console.log('\nPerbaiki baris SALAH lalu ulangi.'); process.exitCode = 1; }
  else if (s.ok) console.log('\nSemua baris valid. Jalankan ulang dengan --commit untuk menyimpan.');
}

main().then(() => pool.end()).catch((e) => { console.error(e.message ?? e); process.exit(1); });
