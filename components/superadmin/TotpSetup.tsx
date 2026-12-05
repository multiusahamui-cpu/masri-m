import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle, Copy, Download, Loader2, ShieldCheck, Smartphone } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { AuthUser } from '../../types';
import { ErrorBox, inputCls, labelCls, btnPrimary, btnSecondary } from './ui';

/** Kode cadangan: tampil sekali, bisa disalin / diunduh. */
export const BackupCodes: React.FC<{ codes: string[]; onDone: () => void; doneLabel?: string }> = ({ codes, onDone, doneLabel = 'Saya sudah menyimpan kode ini' }) => {
  const text = `Kode cadangan Google Authenticator Masri-M\nSetiap kode hanya bisa dipakai sekali.\n\n${codes.join('\n')}\n`;
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = 'kode-cadangan-masri-m.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-3">
      <div className="p-3 rounded-lg bg-amber-50 text-amber-800 text-sm dark:bg-amber-900/20 dark:text-amber-200">
        Simpan <strong>10 kode cadangan</strong> ini di tempat aman (password manager / dicetak). Dipakai bila HP hilang. <strong>Kode tidak akan ditampilkan lagi.</strong>
      </div>
      <div className="grid grid-cols-2 gap-2 font-mono text-sm">
        {codes.map((c) => <div key={c} className="px-3 py-2 rounded bg-slate-100 dark:bg-slate-700 text-center tracking-wider">{c}</div>)}
      </div>
      <div className="flex gap-2">
        <button type="button" className={btnSecondary} onClick={() => navigator.clipboard?.writeText(text)}><Copy className="w-4 h-4" /> Salin</button>
        <button type="button" className={btnSecondary} onClick={download}><Download className="w-4 h-4" /> Unduh .txt</button>
      </div>
      <button type="button" className={`${btnPrimary} w-full justify-center`} onClick={onDone}><CheckCircle className="w-4 h-4" /> {doneLabel}</button>
    </div>
  );
};

/** Aktivasi Google Authenticator: QR -> kode 6 digit -> kode cadangan. */
export const TotpSetup: React.FC<{ onDone: (user?: AuthUser) => void; intro?: React.ReactNode }> = ({ onDone, intro }) => {
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ backupCodes: string[]; user?: AuthUser } | null>(null);

  useEffect(() => {
    api.post<{ secret: string; uri: string }>('/auth/totp/setup')
      .then(async (r) => { setSecret(r.secret); setQr(await QRCode.toDataURL(r.uri, { width: 220, margin: 1 })); })
      .catch((e) => setError((e as ApiError).message));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true); setError(null);
    try { setResult(await api.post<{ backupCodes: string[]; user?: AuthUser }>('/auth/totp/enable', { code })); }
    catch (err) { setError((err as ApiError).message); setCode(''); }
    finally { setSaving(false); }
  };

  if (result) return <BackupCodes codes={result.backupCodes} onDone={() => onDone(result.user)} />;
  return (
    <form onSubmit={submit} className="space-y-4">
      {intro}
      <ErrorBox message={error} />
      <ol className="text-sm text-slate-600 dark:text-slate-300 space-y-1 list-decimal pl-5">
        <li>Pasang <strong>Google Authenticator</strong> (atau Microsoft Authenticator / Authy) di HP.</li>
        <li>Ketuk <strong>+</strong> → <strong>Pindai kode QR</strong>, arahkan ke gambar di bawah.</li>
        <li>Masukkan kode 6 digit yang muncul di aplikasi.</li>
      </ol>
      <div className="flex justify-center">
        {qr ? <img src={qr} alt="QR Google Authenticator" className="w-52 h-52 rounded-lg border border-slate-200 bg-white p-1" /> : <Loader2 className="w-6 h-6 animate-spin text-masri-primary my-20" />}
      </div>
      {secret && (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">Tidak bisa memindai? Masukkan kunci manual</summary>
          <code className="block mt-1 p-2 rounded bg-slate-100 dark:bg-slate-700 break-all tracking-wider">{secret.match(/.{1,4}/g)?.join(' ')}</code>
        </details>
      )}
      <div>
        <label className={labelCls}>Kode 6 digit dari aplikasi</label>
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className={`${inputCls} text-center text-xl tracking-[0.5em] font-mono`}
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      </div>
      <button type="submit" className={`${btnPrimary} w-full justify-center`} disabled={saving || code.length !== 6}>
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} Aktifkan
      </button>
    </form>
  );
};

type TotpStatus = { enabled: boolean; enabledAt: string | null; backupCodesLeft: number; required: boolean };

/** Kartu keamanan: status Authenticator, aktifkan, buat ulang kode cadangan, matikan (bila tidak wajib). */
export const TotpManager: React.FC = () => {
  const [st, setSt] = useState<TotpStatus | null>(null);
  const [mode, setMode] = useState<'view' | 'setup' | 'regen' | 'disable'>('view');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.get<TotpStatus>('/auth/totp').then(setSt).catch((e) => setError((e as ApiError).message));
  useEffect(() => { load(); }, []);
  const reset = () => { setMode('view'); setCode(''); setPassword(''); setError(null); load(); };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };

  if (!st) return <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-masri-primary" /></div>;
  if (codes) return <BackupCodes codes={codes} onDone={() => { setCodes(null); reset(); }} doneLabel="Selesai" />;
  if (mode === 'setup') return <TotpSetup onDone={reset} />;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <Smartphone className={`w-8 h-8 flex-shrink-0 ${st.enabled ? 'text-green-600' : 'text-slate-400'}`} />
        <div className="text-sm">
          <p className="font-semibold text-slate-800 dark:text-white">Google Authenticator {st.enabled ? 'aktif' : 'belum aktif'}</p>
          <p className="text-slate-500">
            {st.enabled ? `Sisa kode cadangan: ${st.backupCodesLeft} dari 10.` : 'Lapisan keamanan kedua saat login: kode 6 digit dari HP Anda.'}
            {st.required && ' Wajib untuk peran Anda.'}
          </p>
        </div>
      </div>
      <ErrorBox message={error} />
      {!st.enabled && <button className={btnPrimary} onClick={() => setMode('setup')}><ShieldCheck className="w-4 h-4" /> Aktifkan</button>}
      {st.enabled && mode === 'view' && (
        <div className="flex flex-wrap gap-2">
          <button className={btnSecondary} onClick={() => setMode('regen')}>Buat ulang kode cadangan</button>
          {!st.required && <button className={btnSecondary} onClick={() => setMode('disable')}>Matikan</button>}
        </div>
      )}
      {(mode === 'regen' || mode === 'disable') && (
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            if (mode === 'regen') setCodes((await api.post<{ backupCodes: string[] }>('/auth/totp/backup-codes', { code })).backupCodes);
            else { await api.post('/auth/totp/disable', { password, code }); reset(); }
          });
        }}>
          {mode === 'disable' && <div><label className={labelCls}>Password</label><input type="password" required autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} /></div>}
          <div>
            <label className={labelCls}>Kode 6 digit dari aplikasi{mode === 'disable' ? ' (atau kode cadangan)' : ''}</label>
            <input required autoComplete="one-time-code" className={`${inputCls} font-mono`} value={code} onChange={(e) => setCode(e.target.value.trim())} />
          </div>
          <div className="flex gap-2">
            <button type="submit" className={btnPrimary} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{mode === 'regen' ? 'Buat kode baru' : 'Matikan Authenticator'}</button>
            <button type="button" className={btnSecondary} onClick={reset}>Batal</button>
          </div>
        </form>
      )}
    </div>
  );
};
