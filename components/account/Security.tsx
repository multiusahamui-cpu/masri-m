import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Copy, KeyRound, Loader2, LogOut, Mail, MessageCircle, MonitorSmartphone, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { customerSession } from '../../lib/customer';
import { useLocale } from '../../lib/i18n';
import { Modal, ErrorBox, inputCls, labelCls, btnPrimary, btnSecondary } from '../superadmin/ui';

type Challenge = { mfaToken: string; channel: 'whatsapp' | 'email' | 'totp'; sentTo: string | null; devCode?: string };
export class StepUpCancelled extends Error { constructor() { super('cancelled'); } }

/** Input kode 6 digit (atau kode cadangan Authenticator XXXX-XXXX). */
export const CodeInput: React.FC<{ value: string; onChange: (v: string) => void; onEnter?: () => void; allowBackup?: boolean }> = ({ value, onChange, onEnter, allowBackup }) => (
  <input autoFocus autoComplete="one-time-code" inputMode={allowBackup ? 'text' : 'numeric'} maxLength={allowBackup ? 9 : 6}
    className={`${inputCls} text-center text-xl tracking-[0.4em] font-mono`} value={value}
    onChange={(e) => onChange(allowBackup ? e.target.value.toUpperCase().replace(/[^0-9A-Z-]/g, '') : e.target.value.replace(/\D/g, ''))}
    onKeyDown={(e) => e.key === 'Enter' && value.length >= 6 && onEnter?.()} />
);

/** Keterangan ke mana kode dikirim. */
export const ChallengeHint: React.FC<{ ch: Challenge; second?: boolean }> = ({ ch, second }) => {
  const { t } = useLocale();
  const text = second ? (ch.channel === 'email' ? t('sec.second.email', { to: ch.sentTo ?? '' }) : t('sec.second.totp'))
    : ch.channel === 'totp' ? t('sec.codeSent.totp') : t(`sec.codeSent.${ch.channel}`, { to: ch.sentTo ?? '' });
  return <>
    <p className="text-sm text-slate-600 dark:text-slate-300">{text}</p>
    {ch.devCode && <p className="text-xs p-2 rounded bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{t('login.dev')} <b className="font-mono">{ch.devCode}</b></p>}
  </>;
};

/** Dialog verifikasi aksi penting (step-up MFA). */
const StepUpModal: React.FC<{ action: string; onDone: (token: string) => void; onCancel: () => void }> = ({ action, onDone, onCancel }) => {
  const { t } = useLocale();
  const [ch, setCh] = useState<Challenge | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => { setError(null); api.post<Challenge>('/customer/security/step-up', { action }).then(setCh).catch((e) => setError((e as ApiError).message)); };
  useEffect(start, [action]);
  const verify = async () => {
    if (!ch) return;
    setBusy(true); setError(null);
    try { onDone((await api.post<{ stepUpToken: string }>('/customer/security/step-up/verify', { mfaToken: ch.mfaToken, action, code })).stepUpToken); }
    catch (e) { setError((e as ApiError).message); setCode(''); } finally { setBusy(false); }
  };
  return (
    <Modal title={<span className="inline-flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-masri-primary" />{t('sec.stepTitle')}</span>} onClose={onCancel}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('sec.stepLead')}</p>
        <ErrorBox message={error} />
        {!ch ? (!error && <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-masri-primary" /></div>) : <>
          <ChallengeHint ch={ch} />
          <CodeInput value={code} onChange={setCode} onEnter={verify} allowBackup={ch.channel === 'totp'} />
          <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || code.length < 6} onClick={verify}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('sec.verify')}</button>
          {ch.channel !== 'totp' && <button className="w-full text-xs underline text-slate-500" disabled={busy} onClick={start}>{t('sec.resend')}</button>}
        </>}
        <button className={`${btnSecondary} w-full justify-center`} onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </Modal>
  );
};

/**
 * Jalankan aksi; bila server membalas 428 (perlu verifikasi), tampilkan dialog kode lalu ulangi aksi.
 * Token verifikasi disimpan ±9 menit agar beberapa perubahan berturut-turut tidak diminta kode lagi.
 */
export function useStepUp() {
  const [pending, setPending] = useState<{ action: string; resolve: (t: string) => void; reject: (e: Error) => void } | null>(null);
  const cache = useRef<Record<string, { token: string; until: number }>>({});
  const run = async <T,>(action: string, fn: (headers?: Record<string, string>) => Promise<T>): Promise<T> => {
    const c = cache.current[action];
    try { return await fn(c && c.until > Date.now() ? { 'x-step-up': c.token } : undefined); }
    catch (e) {
      if ((e as ApiError).status !== 428) throw e;
      delete cache.current[action];
      const token = await new Promise<string>((resolve, reject) => setPending({ action, resolve, reject }));
      cache.current[action] = { token, until: Date.now() + 9 * 60_000 };
      return fn({ 'x-step-up': token });
    }
  };
  const modal = pending && <StepUpModal action={pending.action}
    onDone={(tk) => { pending.resolve(tk); setPending(null); }} onCancel={() => { pending.reject(new StepUpCancelled()); setPending(null); }} />;
  return { run, modal };
}
const errMsg = (e: unknown) => (e instanceof StepUpCancelled ? null : (e as ApiError).message);

/** Field password baru + ulangi, dengan petunjuk aturan. */
const NewPassword: React.FC<{ value: string; confirm: string; onChange: (v: string, c: string) => void }> = ({ value, confirm, onChange }) => {
  const { t } = useLocale();
  return <>
    <div><label className={labelCls}>{t('sec.newPassword')}</label><input type="password" autoComplete="new-password" className={inputCls} value={value} onChange={(e) => onChange(e.target.value, confirm)} />
      <p className="text-[11px] text-slate-500 mt-1">{t('sec.pwRule')}</p></div>
    <div><label className={labelCls}>{t('sec.confirmPassword')}</label><input type="password" autoComplete="new-password" className={inputCls} value={confirm} onChange={(e) => onChange(value, e.target.value)} />
      {confirm && confirm !== value && <p className="text-xs text-red-500 mt-1">{t('sec.mismatch')}</p>}</div>
  </>;
};
export const passwordOk = (p: string, c: string) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p) && p === c;

/** Wajib membuat password (nasabah lama yang masuk dengan OTP WhatsApp). */
export const CreatePasswordPanel: React.FC = () => {
  const { t } = useLocale();
  const [pw, setPw] = useState(''), [cf, setCf] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    try { await api.post('/customer/security/password/initial', { newPassword: pw, trustDevice: true }); await customerSession.refresh(); }
    catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  return (
    <div className="max-w-md mx-auto p-6 rounded-2xl border border-masri-primary/40 bg-masri-light/40 dark:bg-emerald-900/10 space-y-4">
      <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2"><KeyRound className="w-5 h-5 text-masri-primary" />{t('sec.createTitle')}</h3>
      <p className="text-sm text-slate-600 dark:text-slate-300">{t('sec.createLead')}</p>
      <ErrorBox message={error} />
      <NewPassword value={pw} confirm={cf} onChange={(a, b) => { setPw(a); setCf(b); }} />
      <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || !passwordOk(pw, cf)} onClick={save}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('sec.savePassword')}</button>
    </div>
  );
};

type SecInfo = {
  hasPassword: boolean; hasPin: boolean; mfaMethod: 'whatsapp' | 'email' | 'totp'; email: string | null; emailVerified: boolean; totpEnabled: boolean; phone: string;
  devices: { id: string; label: string; lastSeenAt: string; createdAt: string; current: boolean }[];
};

const Section: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
  <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
    <h3 className="font-bold text-slate-800 dark:text-white flex items-center gap-2">{icon}{title}</h3>
    {children}
  </section>
);

/** Tab Keamanan di Akun Saya. */
export const SecuritySettings: React.FC = () => {
  const { t, date } = useLocale();
  const { run, modal } = useStepUp();
  const [info, setInfo] = useState<SecInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => api.get<SecInfo>('/customer/security').then(setInfo).catch((e) => setError((e as ApiError).message));
  useEffect(() => { load(); }, []);
  const act = async (fn: () => Promise<unknown>, ok = t('sec.saved')) => {
    setError(null); setMsg(null);
    try { await fn(); setMsg(ok); await load(); } catch (e) { setError(errMsg(e)); }
  };

  // Password
  const [cur, setCur] = useState(''), [pw, setPw] = useState(''), [cf, setCf] = useState('');
  // PIN
  const [pin, setPin] = useState(''), [pin2, setPin2] = useState('');
  // Email
  const [email, setEmail] = useState('');
  const [emailCh, setEmailCh] = useState<Challenge | null>(null);
  const [emailCode, setEmailCode] = useState('');
  // Authenticator
  const [totp, setTotp] = useState<{ qr: string; secret: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [backup, setBackup] = useState<string[] | null>(null);

  if (!info) return <div className="flex justify-center py-10">{error ? <ErrorBox message={error} /> : <Loader2 className="w-6 h-6 animate-spin text-masri-primary" />}</div>;
  if (!info.hasPassword) return <CreatePasswordPanel />;

  const methods: { k: SecInfo['mfaMethod']; icon: React.ReactNode; title: string; desc: string; ready: boolean }[] = [
    { k: 'whatsapp', icon: <MessageCircle className="w-5 h-5" />, title: t('sec.m.whatsapp'), desc: t('sec.m.whatsappD', { phone: info.phone }), ready: true },
    { k: 'email', icon: <Mail className="w-5 h-5" />, title: t('sec.m.email'), desc: info.emailVerified ? t('sec.emailVerified', { email: info.email ?? '' }) : t('sec.m.emailD'), ready: info.emailVerified },
    { k: 'totp', icon: <Smartphone className="w-5 h-5" />, title: t('sec.m.totp'), desc: t('sec.m.totpD'), ready: info.totpEnabled },
  ];

  return (
    <div className="space-y-5 max-w-2xl">
      {modal}
      <ErrorBox message={error} />
      {msg && <p className="text-sm text-green-700 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" />{msg}</p>}

      <Section title={t('sec.mfa')} icon={<ShieldCheck className="w-5 h-5 text-masri-primary" />}>
        <p className="text-xs text-slate-500">{t('sec.mfaLead')}</p>
        <div className="space-y-2">
          {methods.map((m) => (
            <div key={m.k} className={`p-3 rounded-xl border flex items-center gap-3 ${info.mfaMethod === m.k ? 'border-masri-primary bg-masri-light/40 dark:bg-emerald-900/10' : 'border-slate-200 dark:border-slate-700'}`}>
              <span className="text-masri-primary">{m.icon}</span>
              <div className="flex-1 min-w-0"><p className="font-semibold text-sm text-slate-800 dark:text-white">{m.title}</p><p className="text-xs text-slate-500 truncate">{m.desc}</p></div>
              {info.mfaMethod === m.k ? <span className="text-xs font-semibold text-masri-primary">{t('sec.active')}</span>
                : m.ready ? <button className={btnSecondary} onClick={() => act(() => run('security', (h) => api.post('/customer/security/mfa-method', { method: m.k }, h)))}>{t('sec.use')}</button>
                : m.k === 'totp' ? <button className={btnSecondary} onClick={() => act(async () => {
                    const r = await run('security', (h) => api.post<{ secret: string; uri: string }>('/customer/security/totp/setup', {}, h));
                    setTotp({ secret: r.secret, qr: await QRCode.toDataURL(r.uri, { width: 200, margin: 1 }) });
                  }, '')}>{t('sec.totpSetup')}</button>
                : null}
            </div>
          ))}
        </div>

        {/* Verifikasi email */}
        {!info.emailVerified && (
          <div className="pt-2 space-y-2">
            <label className={labelCls}>{t('sec.emailVerify')}</label>
            {!emailCh ? (
              <div className="flex gap-2"><input type="email" className={inputCls} placeholder={t('sec.emailNew')} value={email} onChange={(e) => setEmail(e.target.value)} />
                <button className={btnSecondary} disabled={!/^\S+@\S+\.\S+$/.test(email)} onClick={() => act(async () => setEmailCh(await run('security', (h) => api.post<Challenge>('/customer/security/email/start', { email }, h))), '')}>{t('sec.sendCode')}</button></div>
            ) : (<>
              <ChallengeHint ch={emailCh} />
              <div className="flex gap-2"><CodeInput value={emailCode} onChange={setEmailCode} />
                <button className={btnPrimary} disabled={emailCode.length !== 6} onClick={() => act(async () => { await api.post('/customer/security/email/verify', { mfaToken: emailCh.mfaToken, code: emailCode }); setEmailCh(null); setEmailCode(''); await customerSession.refresh(); })}>{t('sec.verify')}</button></div>
            </>)}
          </div>
        )}

        {/* Aktivasi Authenticator */}
        {totp && !backup && (
          <div className="pt-2 space-y-3 border-t border-slate-200 dark:border-slate-700">
            <p className="text-sm font-semibold">{t('sec.totpSetup')}</p>
            <p className="text-xs text-slate-500">{t('sec.totpSteps')}</p>
            <img src={totp.qr} alt="QR" className="w-48 h-48 mx-auto rounded-lg border bg-white p-1" />
            <details className="text-xs text-slate-500"><summary className="cursor-pointer">{t('sec.totpManual')}</summary><code className="block mt-1 p-2 rounded bg-slate-100 dark:bg-slate-700 break-all">{totp.secret.match(/.{1,4}/g)?.join(' ')}</code></details>
            <div className="flex gap-2"><CodeInput value={totpCode} onChange={setTotpCode} />
              <button className={btnPrimary} disabled={totpCode.length !== 6} onClick={() => act(async () => { setBackup((await api.post<{ backupCodes: string[] }>('/customer/security/totp/enable', { code: totpCode })).backupCodes); setTotpCode(''); }, '')}>{t('sec.verify')}</button></div>
          </div>
        )}
        {backup && (
          <div className="pt-2 space-y-3">
            <p className="text-sm p-3 rounded-lg bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{t('sec.backupTitle')}</p>
            <div className="grid grid-cols-2 gap-2 font-mono text-sm">{backup.map((c) => <div key={c} className="px-3 py-2 rounded bg-slate-100 dark:bg-slate-700 text-center">{c}</div>)}</div>
            <div className="flex gap-2">
              <button className={btnSecondary} onClick={() => navigator.clipboard?.writeText(backup.join('\n'))}><Copy className="w-4 h-4" />{t('common.copy')}</button>
              <button className={btnPrimary} onClick={() => { setBackup(null); setTotp(null); load(); }}>{t('sec.backupDone')}</button>
            </div>
          </div>
        )}
        {info.totpEnabled && !totp && (
          <button className="text-xs underline text-red-600" onClick={() => act(() => run('security', (h) => api.post('/customer/security/totp/disable', {}, h)))}>{t('sec.totpOff')}</button>
        )}
      </Section>

      <Section title={t('sec.changePassword')} icon={<KeyRound className="w-5 h-5 text-masri-primary" />}>
        <div><label className={labelCls}>{t('sec.currentPassword')}</label><input type="password" autoComplete="current-password" className={inputCls} value={cur} onChange={(e) => setCur(e.target.value)} /></div>
        <NewPassword value={pw} confirm={cf} onChange={(a, b) => { setPw(a); setCf(b); }} />
        <button className={btnPrimary} disabled={!cur || !passwordOk(pw, cf)} onClick={() => act(async () => {
          await run('security', (h) => api.post('/customer/security/password', { currentPassword: cur, newPassword: pw }, h)); setCur(''); setPw(''); setCf('');
        })}>{t('sec.savePassword')}</button>
      </Section>

      <Section title={t('sec.pin')} icon={<KeyRound className="w-5 h-5 text-masri-primary" />}>
        <p className="text-xs text-slate-500">{t('sec.pinLead')}</p>
        <p className={`text-sm font-semibold ${info.hasPin ? 'text-green-700' : 'text-amber-700'}`}>{info.hasPin ? t('sec.pinSet') : t('sec.pinNotSet')}</p>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>{t('sec.newPin')}</label><input type="password" inputMode="numeric" maxLength={6} autoComplete="off" className={`${inputCls} font-mono tracking-[0.4em]`} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></div>
          <div><label className={labelCls}>{t('sec.confirmPin')}</label><input type="password" inputMode="numeric" maxLength={6} autoComplete="off" className={`${inputCls} font-mono tracking-[0.4em]`} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} /></div>
        </div>
        <button className={btnPrimary} disabled={pin.length !== 6 || pin !== pin2} onClick={() => act(async () => {
          await run('security', (h) => api.post('/customer/security/pin', { pin, confirm: pin2 }, h)); setPin(''); setPin2('');
        })}>{t('sec.savePin')}</button>
      </Section>

      <Section title={t('sec.devices')} icon={<MonitorSmartphone className="w-5 h-5 text-masri-primary" />}>
        <p className="text-xs text-slate-500">{t('sec.devicesLead')}</p>
        {info.devices.length === 0 ? <p className="text-sm text-slate-500">{t('sec.noDevices')}</p> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-700">
            {info.devices.map((d) => (
              <li key={d.id} className="py-2 flex items-center gap-3 text-sm">
                <MonitorSmartphone className="w-4 h-4 text-slate-400" />
                <div className="flex-1"><p className="font-medium">{d.label}{d.current && <span className="ml-2 text-xs text-masri-primary">({t('sec.thisDevice')})</span>}</p>
                  <p className="text-xs text-slate-500">{t('sec.lastSeen', { when: date(d.lastSeenAt, true) })}</p></div>
                <button className="p-2 rounded-lg hover:bg-red-50 text-red-600" title={t('sec.revoke')} onClick={() => act(() => api.post(`/customer/security/devices/${d.id}/revoke`))}><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <button className={`${btnSecondary} text-red-600`} onClick={async () => {
          if (!window.confirm(t('sec.logoutAllConfirm'))) return;
          await api.post('/customer/security/logout-all').catch(() => undefined);
          await customerSession.refresh();
        }}><LogOut className="w-4 h-4" />{t('sec.logoutAll')}</button>
      </Section>
    </div>
  );
};
