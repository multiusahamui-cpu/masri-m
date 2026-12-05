import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Camera, CheckCircle2, Clock, IdCard, Loader2, ShieldCheck, Wallet as WalletIcon, XCircle } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useLocale } from '../../lib/i18n';
import { ErrorBox, inputCls, labelCls, btnPrimary, btnSecondary } from '../superadmin/ui';
import { PaymentBox, type PayInfo } from '../shop/ShopPages';
import { StepUpCancelled, useStepUp } from './Security';

type Summary = {
  enabled: boolean; hasPin: boolean;
  wallet: { walletNo: string; status: 'active' | 'frozen'; balance: number; currency: string; frozenReason: string | null } | null;
  kyc: { status: 'draft' | 'submitted' | 'approved' | 'rejected'; submittedAt: string | null; rejectReason: string | null; hasIdPhoto: boolean; hasSelfie: boolean; nik: string | null; fullName: string | null; birthDate: string | null } | null;
  limits: { maxBalance: number; monthlyTopupLimit: number; monthlyTopupUsed: number; minTopup: number };
  pendingTopups: (PayInfo & { expiresAt: string | null })[];
  transactions: { id: number; type: string; amount: number; balanceAfter: number; description: string; createdAt: string }[];
};

/** Foto dokumen -> JPEG maks. 1600 px (tetap terbaca), EXIF/GPS dibuang. */
async function shrinkJpeg(file: File): Promise<Blob> {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  await img.decode();
  const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.88));
}

const PhotoSlot: React.FC<{ kind: 'id' | 'selfie'; done: boolean; onUploaded: () => void }> = ({ kind, done, onUploaded }) => {
  const { t } = useLocale();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => { if (done) setPreview(`/api/customer/wallet/kyc/photo/${kind}?t=${Date.now()}`); }, [done, kind]);
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true); setError(null);
    try {
      const blob = await shrinkJpeg(f);
      const r = await fetch(`/api/customer/wallet/kyc/photo?kind=${kind}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Gagal');
      setPreview(URL.createObjectURL(blob)); onUploaded();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
      <p className="text-sm font-semibold flex items-center gap-2">{kind === 'id' ? <IdCard className="w-4 h-4" /> : <Camera className="w-4 h-4" />}{t(`wal.photo.${kind}`)}{(done || preview) && <CheckCircle2 className="w-4 h-4 text-green-600" />}</p>
      <p className="text-[11px] text-slate-500">{t(`wal.photo.${kind}Hint`)}</p>
      {preview && <img src={preview} alt="" className="h-28 rounded-lg border object-cover" />}
      <ErrorBox message={error} />
      <button className={btnSecondary} disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}{preview ? t('wal.retake') : t('wal.takePhoto')}</button>
      <input ref={ref} type="file" accept="image/*" capture={kind === 'id' ? 'environment' : 'user'} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
};

/** Tab Dompet di Akun Saya. */
export const WalletTab: React.FC<{ onGoSecurity: () => void }> = ({ onGoSecurity }) => {
  const { t, money, date } = useLocale();
  const { run, modal } = useStepUp();
  const [s, setS] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ nik: '', fullName: '', birthDate: '' });
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'va' | 'qris'>('va');
  const [bank, setBank] = useState('bca');
  const [busy, setBusy] = useState(false);
  const [topup, setTopup] = useState<PayInfo | null>(null);
  const load = () => api.get<Summary>('/customer/wallet').then((r) => { setS(r); if (r.kyc?.fullName && !f.fullName) setF({ nik: '', fullName: r.kyc.fullName, birthDate: r.kyc.birthDate ?? '' }); }).catch((e) => setError((e as ApiError).message));
  useEffect(() => { load(); }, []);
  if (!s) return error ? <ErrorBox message={error} /> : <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-masri-primary" /></div>;
  if (!s.enabled) return <p className="text-sm text-slate-500">{t('wal.disabled')}</p>;
  const go = async (fn: () => Promise<void>) => { setBusy(true); setError(null); try { await fn(); } catch (e) { if (!(e instanceof StepUpCancelled)) setError((e as ApiError).message); } finally { setBusy(false); } };

  // ----- Belum punya dompet: KYC -----
  if (!s.wallet) {
    const k = s.kyc;
    if (k?.status === 'submitted') return (
      <div className="max-w-xl p-5 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-900/10 space-y-2">
        <p className="font-semibold flex items-center gap-2 text-amber-800 dark:text-amber-200"><Clock className="w-5 h-5" />{t('wal.kycReview')}</p>
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('wal.kycReviewLead', { when: date(k.submittedAt, true) })}</p>
      </div>
    );
    const valid = /^\d{16}$/.test(f.nik) && f.fullName.trim().length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(f.birthDate) && !!k?.hasIdPhoto && !!k?.hasSelfie;
    return (
      <div className="max-w-2xl space-y-4">
        {modal}
        <div className="p-5 rounded-2xl bg-gradient-to-br from-masri-primary to-masri-dark text-white space-y-1">
          <p className="font-bold text-lg flex items-center gap-2"><WalletIcon className="w-5 h-5" />{t('wal.title')}</p>
          <p className="text-sm opacity-90">{t('wal.intro', { max: money(s.limits.maxBalance, 'IDR') })}</p>
        </div>
        {k?.status === 'rejected' && <p className="text-sm p-3 rounded-lg bg-red-50 text-red-700 flex gap-2"><XCircle className="w-4 h-4 mt-0.5" />{t('wal.kycRejected', { reason: k.rejectReason ?? '' })}</p>}
        <h4 className="font-semibold">{t('wal.kycTitle')}</h4>
        <p className="text-xs text-slate-500">{t('wal.kycLead')}</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <PhotoSlot kind="id" done={!!k?.hasIdPhoto} onUploaded={load} />
          <PhotoSlot kind="selfie" done={!!k?.hasSelfie} onUploaded={load} />
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={labelCls}>NIK</label><input className={`${inputCls} font-mono`} inputMode="numeric" maxLength={16} value={f.nik} onChange={(e) => setF({ ...f, nik: e.target.value.replace(/\D/g, '') })} /></div>
          <div><label className={labelCls}>{t('wal.nameOnId')}</label><input className={inputCls} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></div>
          <div><label className={labelCls}>{t('apply.birthDate')}</label><input type="date" className={inputCls} value={f.birthDate} onChange={(e) => setF({ ...f, birthDate: e.target.value })} /></div>
        </div>
        <ErrorBox message={error} />
        <button className={btnPrimary} disabled={busy || !valid} onClick={() => go(async () => { setS(await run('wallet-kyc', (h) => api.post<Summary>('/customer/wallet/kyc/submit', f, h))); })}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}{t('wal.submitKyc')}</button>
      </div>
    );
  }

  // ----- Dompet aktif -----
  const w = s.wallet;
  const room = Math.max(0, s.limits.maxBalance - w.balance);
  return (
    <div className="max-w-2xl space-y-5">
      <div className="p-5 rounded-2xl bg-gradient-to-br from-masri-primary to-masri-dark text-white">
        <p className="text-sm opacity-80 flex items-center gap-2"><WalletIcon className="w-4 h-4" />{t('wal.title')} · {w.walletNo}</p>
        <p className="text-3xl font-bold mt-1">{money(w.balance, w.currency)}</p>
        <p className="text-xs opacity-80 mt-1">{t('wal.limits', { max: money(s.limits.maxBalance, w.currency), used: money(s.limits.monthlyTopupUsed, w.currency), month: money(s.limits.monthlyTopupLimit, w.currency) })}</p>
      </div>
      {w.status === 'frozen' && <p className="text-sm p-3 rounded-lg bg-red-50 text-red-700">{t('wal.frozen', { reason: w.frozenReason ?? '' })}</p>}
      {!s.hasPin && <p className="text-sm p-3 rounded-lg bg-amber-50 text-amber-800">{t('wal.needPin')} <button className="underline font-semibold" onClick={onGoSecurity}>{t('acct.tab.security')}</button></p>}
      <ErrorBox message={error} />

      {w.status === 'active' && (
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
          <h4 className="font-semibold flex items-center gap-2"><ArrowDownLeft className="w-4 h-4 text-masri-primary" />{t('wal.topup')}</h4>
          {topup ? <>
            <PaymentBox payment={topup} total={topup.amount} currency={w.currency} onPaid={() => { setTopup(null); load(); }} />
            <button className={btnSecondary} onClick={() => { setTopup(null); load(); }}>{t('common.close')}</button>
          </> : <>
            <div className="grid sm:grid-cols-3 gap-3">
              <div><label className={labelCls}>{t('wal.amount')}</label><input className={inputCls} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder={String(s.limits.minTopup)} /></div>
              <div><label className={labelCls}>{t('wal.method')}</label><select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as 'va' | 'qris')}><option value="va">Virtual Account</option><option value="qris">QRIS</option></select></div>
              {method === 'va' && <div><label className={labelCls}>Bank</label><select className={inputCls} value={bank} onChange={(e) => setBank(e.target.value)}>{['bca', 'bni', 'bri', 'permata'].map((b) => <option key={b} value={b}>{b.toUpperCase()}</option>)}</select></div>}
            </div>
            <div className="flex flex-wrap gap-2">{[100_000, 500_000, 1_000_000].filter((v) => v <= room).map((v) => <button key={v} className="px-3 py-1 rounded-full border text-xs" onClick={() => setAmount(String(v))}>{money(v, w.currency)}</button>)}</div>
            <p className="text-[11px] text-slate-500">{t('wal.room', { room: money(room, w.currency), min: money(s.limits.minTopup, w.currency) })}</p>
            <button className={btnPrimary} disabled={busy || !(Number(amount) >= s.limits.minTopup)} onClick={() => go(async () => {
              const r = await api.post<{ payment: PayInfo }>('/customer/wallet/topup', { amount: Number(amount), method, bank: method === 'va' ? bank : null });
              setTopup(r.payment); setAmount('');
            })}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('wal.createTopup')}</button>
          </>}
          {!topup && s.pendingTopups.map((p) => <div key={p.paymentNo} className="pt-2 border-t border-slate-100 dark:border-slate-700"><PaymentBox payment={p} total={p.amount} currency={w.currency} expiresAt={p.expiresAt} onPaid={load} /></div>)}
        </section>
      )}

      <section className="space-y-2">
        <h4 className="font-semibold">{t('wal.history')}</h4>
        {s.transactions.length === 0 ? <p className="text-sm text-slate-500">{t('wal.noHistory')}</p> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-700 rounded-xl border border-slate-200 dark:border-slate-700">
            {s.transactions.map((x) => (
              <li key={x.id} className="p-3 flex items-center gap-3 text-sm">
                {x.amount >= 0 ? <ArrowDownLeft className="w-4 h-4 text-green-600" /> : <ArrowUpRight className="w-4 h-4 text-red-600" />}
                <div className="flex-1 min-w-0"><p className="truncate">{x.description}</p><p className="text-xs text-slate-500">{date(x.createdAt, true)}</p></div>
                <div className="text-right"><p className={`font-semibold ${x.amount >= 0 ? 'text-green-700' : 'text-red-700'}`}>{x.amount >= 0 ? '+' : ''}{money(x.amount, w.currency)}</p><p className="text-[11px] text-slate-500">{money(x.balanceAfter, w.currency)}</p></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

/** Kotak "Bayar dari Dompet" (PIN transaksi) untuk pesanan / angsuran. Tidak tampil bila dompet belum aktif. */
export const WalletPayBox: React.FC<{ target: { kind: 'order'; orderId: string } | { kind: 'installment'; creditId: string }; defaultAmount: number; currency: string; onPaid: () => void }> = ({ target, defaultAmount, currency, onPaid }) => {
  const { t, money } = useLocale();
  const [s, setS] = useState<Summary | null>(null);
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [amount, setAmount] = useState(String(Math.round(defaultAmount)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<Summary>('/customer/wallet').then(setS).catch(() => undefined); }, []);
  if (!s?.wallet || s.wallet.status !== 'active' || s.wallet.currency !== currency) return null;
  const amt = target.kind === 'order' ? defaultAmount : Number(amount);
  const enough = s.wallet.balance >= amt;
  const pay = async () => {
    setBusy(true); setError(null);
    try {
      await api.post('/customer/wallet/pay', target.kind === 'order' ? { ...target, pin } : { ...target, amount: amt, pin });
      setOpen(false); setPin(''); onPaid();
    } catch (e) { setError((e as ApiError).message); setPin(''); } finally { setBusy(false); }
  };
  return (
    <div className="p-3 rounded-xl border border-masri-primary/40 bg-masri-light/30 dark:bg-emerald-900/10 space-y-2">
      <div className="flex items-center gap-2 text-sm"><WalletIcon className="w-4 h-4 text-masri-primary" /><span className="flex-1">{t('wal.payWith', { balance: money(s.wallet.balance, currency) })}</span>
        {!open && <button className={btnPrimary} disabled={!s.hasPin || s.wallet.balance <= 0} onClick={() => setOpen(true)}>{t('wal.payNow')}</button>}</div>
      {!s.hasPin && <p className="text-[11px] text-amber-700">{t('wal.needPin')}</p>}
      {open && <>
        {target.kind === 'installment' && <div><label className={labelCls}>{t('wal.amount')}</label><input className={inputCls} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></div>}
        {!enough && <p className="text-xs text-red-600">{t('wal.notEnough')}</p>}
        <div><label className={labelCls}>{t('sec.pin')}</label>
          <input autoFocus type="password" inputMode="numeric" maxLength={6} autoComplete="off" className={`${inputCls} text-center text-xl tracking-[0.5em] font-mono`} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && pin.length === 6 && enough && pay()} /></div>
        <ErrorBox message={error} />
        <div className="flex gap-2">
          <button className={btnPrimary} disabled={busy || pin.length !== 6 || !enough || !(amt > 0)} onClick={pay}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('wal.confirmPay', { amount: money(amt, currency) })}</button>
          <button className={btnSecondary} onClick={() => { setOpen(false); setPin(''); setError(null); }}>{t('common.cancel')}</button>
        </div>
      </>}
    </div>
  );
};
