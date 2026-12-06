/**
 * Migrasi kontrak cicilan yang sedang berjalan dari file CSV (lihat docs/MIGRASI-KONTRAK.md).
 * Default = PRATINJAU saja (tidak menyimpan). Tambahkan --commit untuk menyimpan.
 *
 *   Lokal:  pnpm --filter masrim-server exec tsx src/db/import-contracts.ts kontrak.csv --tanggal-saldo=2026-12-31 [--commit]
 *   Server: docker compose exec -T api node dist/db/import-contracts.js --tanggal-saldo=2026-12-31 [--commit] < kontrak.csv
 *           (container API read-only -> file dikirim lewat stdin)
 *   Templat: ... import-contracts.js --templat > templat.csv
 */
import { readFileSync } from 'node:fs';
import { pool } from './client.js';
import { contractTemplateCsv, importContracts, type PreviewRow } from '../lib/migration.js';

const fmt = (v: number) => v.toLocaleString('id-ID');
const LABEL: Record<PreviewRow['status'], string> = { ok: 'SIAP', error: 'SALAH', exists: 'SUDAH ADA', paid_off: 'LUNAS (dilewati)' };

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--templat') || args.includes('--template')) { process.stdout.write(contractTemplateCsv()); return; }
  const commit = args.includes('--commit');
  const cutoverDate = args.find((a) => a.startsWith('--tanggal-saldo='))?.split('=')[1];
  const file = args.find((a) => !a.startsWith('--'));
  const text = file ? readFileSync(file, 'utf8') : readFileSync(0, 'utf8');
  const r = await importContracts(text, { cutoverDate, commit, actor: null }).catch((e) => {
    if (e?.status === 400 && commit) {
      console.error(`\nDITOLAK: ${e.message}\nJalankan tanpa --commit untuk melihat rincian kesalahan.`);
      process.exitCode = 1;
      return null;
    }
    throw e;
  });
  if (!r) return;
  console.log(`\nTanggal saldo: ${r.cutoverDate}   Mode: ${commit ? 'IMPOR' : 'PRATINJAU (tidak ada yang disimpan)'}\n`);
  for (const p of r.rows) {
    console.log(`baris ${p.line}  [${LABEL[p.status]}]  ${p.contractNo || '(tanpa no.)'}  ${p.customer}  ${p.branchCode}  ` +
      `sisa ${fmt(p.outstanding)} (${p.paidCount}/${p.tenor} lunas${p.overdueCount ? `, ${p.overdueCount} menunggak` : ''})  ${p.customerMatch ? `nasabah ${p.customerMatch}` : 'nasabah baru'}`);
    for (const e of p.errors) console.log(`      ✗ ${e}`);
    for (const w of p.warnings) console.log(`      ! ${w}`);
  }
  const s = r.summary;
  console.log(`\nRingkasan: ${s.total} baris · ${s.ok} siap · ${s.errors} salah · ${s.exists} sudah ada · ${s.paidOff} lunas · ${s.newCustomers} nasabah baru`);
  for (const [cur, v] of Object.entries(s.outstanding)) console.log(`  Piutang ${cur} ${fmt(v)} · margin ditangguhkan ${fmt(s.deferredMargin[cur] ?? 0)} · nilai bersih (akun 3901) ${fmt(v - (s.deferredMargin[cur] ?? 0))}`);
  if (r.committed) console.log(`\nTERSIMPAN: ${r.imported.length} akad.\n${r.imported.map((i) => `  ${i.contractNo} -> ${i.appNo}, nasabah ${i.customerNo}, jurnal ${i.journalNo}`).join('\n')}`);
  else if (s.errors) { console.log('\nPerbaiki baris SALAH lalu ulangi.'); process.exitCode = 1; }
  else if (s.ok) console.log('\nSemua baris valid. Jalankan ulang dengan --commit untuk menyimpan.');
}

main().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
