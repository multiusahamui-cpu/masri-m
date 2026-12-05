import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Lock, Search, Unlock, Wallet, XCircle } from 'lucide-react';
import { api, ApiError, qs } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { Card, ErrorBox, PageHeader, formatDateTime, inputCls, btnPrimary, btnSecondary } from '../superadmin/ui';

type KycItem = { id: string; status: string; nik: string | null; fullName: string | null; birthDate: string | null; submittedAt: string | null; reviewedAt: string | null; rejectReason: string | null; phone: string | null; customerNo: string; profileName: string; reviewer: string | null };

/** Business Manager: periksa KYC dompet (foto KTP, selfie + KTP, foto profil) lalu setujui / tolak. */
export const WalletKycReview: React.FC = () => {
  const [status, setStatus] = useState<'submitted' | 'approved' | 'rejected'>('submitted');
  const [items, setItems] = useState<KycItem[] | null>(null);
  const [open, setOpen] = useState<KycItem | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.get<{ items: KycItem[] }>(`/wallet-admin/kyc${qs({ status })}`).then((r) => setItems(r.items)).catch((e) => setError((e as ApiError).message));
  useEffect(() => { setItems(null); load(); }, [status]);
  const decide = async (decision: 'approve' | 'reject') => {
    if (!open) return;
    if (decision === 'approve' && !window.confirm(`Setujui dompet untuk ${open.fullName}? Pastikan foto KTP, selfie, NIK, nama & tanggal lahir cocok.`)) return;
    setBusy(true); setError(null);
    try { await api.post(`/wallet-admin/kyc/${open.id}/${decision}`, { reason: reason || undefined }); setOpen(null); setReason(''); load(); }
    catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6">
      <PageHeader icon={<Wallet className="w-6 h-6" />} title="KYC Dompet" subtitle="Verifikasi identitas nasabah sebelum dompet Masri-M aktif. Terpisah dari KYC pembiayaan (AO)." />
      <div className="flex gap-2">{(['submitted', 'approved', 'rejected'] as const).map((s) => (
        <button key={s} onClick={() => setStatus(s)} className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${status === s ? 'bg-masri-primary text-white border-masri-primary' : 'border-slate-300 text-slate-600'}`}>
          {{ submitted: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' }[s]}</button>))}</div>
      <ErrorBox message={error} />
      <Card className="overflow-hidden">
        {!items ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-masri-primary" /></div> : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-700/50 text-xs uppercase text-slate-500"><tr><th className="text-left px-4 py-3">Nasabah</th><th className="text-left px-4 py-3">NIK</th><th className="text-left px-4 py-3">Tgl lahir</th><th className="text-left px-4 py-3">{status === 'submitted' ? 'Diajukan' : 'Diperiksa'}</th><th /></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-3"><p className="font-semibold">{i.fullName}</p><p className="text-xs text-slate-500">{i.customerNo} · {i.phone}{i.profileName !== i.fullName ? ` · profil: ${i.profileName}` : ''}</p></td>
                  <td className="px-4 py-3 font-mono">{i.nik}</td>
                  <td className="px-4 py-3">{i.birthDate}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(status === 'submitted' ? i.submittedAt : i.reviewedAt)}{i.reviewer ? ` · ${i.reviewer}` : ''}{i.rejectReason ? <span className="block text-red-600">{i.rejectReason}</span> : null}</td>
                  <td className="px-4 py-3 text-right">{status === 'submitted' && <button className={btnPrimary} onClick={() => { setOpen(i); setReason(''); }}>Periksa</button>}</td>
                </tr>
              ))}
              {!items.length && <tr><td colSpan={5} className="text-center py-10 text-slate-500">Tidak ada data.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>

      {open && (
        <Card className="p-5 space-y-4">
          <div className="flex justify-between"><h3 className="font-bold">{open.fullName} · NIK {open.nik} · lahir {open.birthDate}</h3><button className="text-sm underline" onClick={() => setOpen(null)}>Tutup</button></div>
          <div className="grid md:grid-cols-3 gap-3">
            {([['id', 'Foto KTP'], ['selfie', 'Selfie memegang KTP'], ['avatar', 'Foto profil']] as const).map(([k, l]) => (
              <figure key={k} className="space-y-1"><figcaption className="text-xs font-semibold text-slate-500">{l}</figcaption>
                <a href={`/api/wallet-admin/kyc/${open.id}/photo/${k}`} target="_blank" rel="noopener noreferrer"><img src={`/api/wallet-admin/kyc/${open.id}/photo/${k}`} alt={l} className="w-full h-56 object-contain bg-slate-100 rounded-lg border" onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0.2'; }} /></a></figure>
            ))}
          </div>
          <ul className="text-xs text-slate-500 list-disc pl-5">
            <li>NIK, nama, & tanggal lahir di formulir sama dengan yang tertulis di KTP.</li>
            <li>Wajah di selfie sama dengan foto KTP; KTP asli (bukan fotokopi/layar).</li>
            <li>Setiap pembukaan foto tercatat di Audit Log.</li>
          </ul>
          <input className={inputCls} placeholder="Alasan penolakan (wajib bila menolak), mis. foto KTP buram" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <button className={btnPrimary} disabled={busy} onClick={() => decide('approve')}><CheckCircle2 className="w-4 h-4" />Setujui</button>
            <button className={`${btnSecondary} text-red-600`} disabled={busy || !reason.trim()} onClick={() => decide('reject')}><XCircle className="w-4 h-4" />Tolak</button>
          </div>
        </Card>
      )}
    </div>
  );
};

type WalletRow = { walletNo: string; status: string; balance: number; frozenReason: string | null; updatedAt: string; fullName: string; phone: string | null; customerNo: string };

/** Daftar dompet & total titipan saldo (Keuangan: lihat; Business Manager: bekukan/aktifkan). */
export const WalletList: React.FC<{ canFreeze: boolean }> = ({ canFreeze }) => {
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ wallets: WalletRow[]; totalWallets: number; totalBalance: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.get<typeof data>(`/wallet-admin/wallets${qs({ q })}`).then(setData).catch((e) => setError((e as ApiError).message));
  useEffect(() => { load(); }, []);
  const toggle = async (w: WalletRow) => {
    const freeze = w.status === 'active';
    const reason = freeze ? window.prompt(`Alasan membekukan dompet ${w.walletNo}?`) : '';
    if (freeze && !reason) return;
    try { await api.post(`/wallet-admin/wallets/${w.walletNo}/${freeze ? 'freeze' : 'unfreeze'}`, { reason: reason || undefined }); load(); } catch (e) { setError((e as ApiError).message); }
  };
  return (
    <div className="space-y-6">
      <PageHeader icon={<Wallet className="w-6 h-6" />} title="Dompet Nasabah" subtitle="Saldo titipan nasabah (akun 2204). Total di sini harus sama dengan saldo akun 2204 di Neraca." />
      {data && <div className="grid grid-cols-2 gap-3 max-w-md">
        <Card className="p-4"><p className="text-xs text-slate-500">Jumlah dompet</p><p className="text-xl font-bold">{data.totalWallets}</p></Card>
        <Card className="p-4"><p className="text-xs text-slate-500">Total titipan saldo</p><p className="text-xl font-bold">{formatMoney(data.totalBalance)}</p></Card></div>}
      <div className="flex gap-2 max-w-md"><input className={inputCls} placeholder="Cari nama / no. dompet / HP" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} /><button className={btnSecondary} onClick={load}><Search className="w-4 h-4" /></button></div>
      <ErrorBox message={error} />
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-700/50 text-xs uppercase text-slate-500"><tr><th className="text-left px-4 py-3">Dompet</th><th className="text-left px-4 py-3">Nasabah</th><th className="text-right px-4 py-3">Saldo</th><th className="text-left px-4 py-3">Status</th>{canFreeze && <th />}</tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {data?.wallets.map((w) => (
              <tr key={w.walletNo}>
                <td className="px-4 py-3 font-mono">{w.walletNo}</td>
                <td className="px-4 py-3"><p>{w.fullName}</p><p className="text-xs text-slate-500">{w.customerNo} · {w.phone}</p></td>
                <td className="px-4 py-3 text-right font-semibold">{formatMoney(w.balance)}</td>
                <td className="px-4 py-3">{w.status === 'active' ? <span className="text-green-700">Aktif</span> : <span className="text-red-600">Beku{w.frozenReason ? ` — ${w.frozenReason}` : ''}</span>}</td>
                {canFreeze && <td className="px-4 py-3 text-right"><button className={btnSecondary} onClick={() => toggle(w)}>{w.status === 'active' ? <><Lock className="w-4 h-4" />Bekukan</> : <><Unlock className="w-4 h-4" />Aktifkan</>}</button></td>}
              </tr>
            ))}
            {data && !data.wallets.length && <tr><td colSpan={5} className="text-center py-10 text-slate-500">Belum ada dompet.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
};
