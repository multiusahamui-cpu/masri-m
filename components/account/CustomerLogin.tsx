import React, { useState } from 'react';
import { Smartphone, KeyRound, ShieldCheck, Loader2, Lock, Sparkles } from 'lucide-react';
import { useDemoLogin } from '../../lib/demo-login';
import { api, ApiError } from '../../lib/api';
import { customerSession } from '../../lib/customer';
import { Modal, ErrorBox, inputCls, labelCls, btnPrimary, btnSecondary } from '../superadmin/ui';
import { COUNTRIES, useLocale, type Country } from '../../lib/i18n';
import { useActiveCountries } from '../../lib/active-countries';
import { ConsentText } from '../legal/LegalPages';
import { ChallengeHint, CodeInput, passwordOk } from './Security';

type Challenge = { mfaToken: string; channel: 'whatsapp' | 'email' | 'totp'; sentTo: string | null; devCode?: string };
type Mode = 'password' | 'mfa' | 'otp' | 'forgot' | 'forgot-code' | 'forgot-new';

/**
 * Masuk Akun Saya:
 *  - No. HP + password; perangkat baru wajib kode MFA (WhatsApp / email / Authenticator sesuai pilihan nasabah).
 *  - Belum punya password: masuk dengan kode WhatsApp, lalu wajib membuat password.
 *  - Lupa password: kode WhatsApp + faktor pilihan (bila email/Authenticator), lalu password baru.
 */
export const CustomerLogin: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const L = useLocale();
  const { t } = L;
  const [mode, setMode] = useState<Mode>('password');
  const [country, setCountry] = useState<Country>(L.country);
  const active = useActiveCountries();
  const ci = COUNTRIES.find((c) => c.code === country)!;
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [trust, setTrust] = useState(false);
  const [ch, setCh] = useState<Challenge | null>(null);
  const [second, setSecond] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [pw, setPw] = useState(''), [cf, setCf] = useState('');
  const [otpSent, setOtpSent] = useState<{ sentTo: string; devCode?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const go = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError((e as ApiError).message); setCode(''); } finally { setBusy(false); }
  };
  const finish = async () => { await customerSession.refresh(); onDone(); };
  // Saklar DEMO_LOGIN di server: nasabah contoh bisa langsung masuk tanpa No. HP/password/kode
  const demo = useDemoLogin();
  const demoLogin = (customerId: string) => go(async () => { await api.post('/auth/demo/customer', { customerId }); await finish(); });
  const switchTo = (m: Mode) => { setMode(m); setError(null); setInfo(null); setCode(''); setCh(null); setSecond(false); setOtpSent(null); };

  const loginPassword = () => go(async () => {
    const r = await api.post<{ ok?: boolean; mfaRequired?: boolean } & Partial<Challenge>>('/customer/auth/login', { phone, password, country });
    setPassword('');
    if (r.mfaRequired) { setCh(r as Challenge); setMode('mfa'); return; }
    await finish();
  });
  const verifyMfa = () => go(async () => { await api.post('/customer/auth/login/mfa', { mfaToken: ch!.mfaToken, code, trustDevice: trust }); await finish(); });
  const resend = (viaWhatsapp = false) => go(async () => {
    setCh(await api.post<Challenge>('/customer/auth/mfa/resend', { mfaToken: ch!.mfaToken, purpose: 'login', viaWhatsapp }));
  });

  const requestOtp = () => go(async () => setOtpSent(await api.post('/customer/auth/request-otp', { phone, country, lang: L.lang })));
  const verifyOtp = () => go(async () => {
    try { await api.post('/customer/auth/verify', { phone, code, country, lang: L.lang }); await finish(); }
    catch (e) {
      if ((e as ApiError).status === 409) { switchTo('password'); setInfo(t('sec.usePassword')); return; }
      throw e;
    }
  });

  const forgotStart = () => go(async () => { setCh(await api.post<Challenge>('/customer/auth/forgot', { phone, country })); setSecond(false); setMode('forgot-code'); });
  const forgotVerify = () => go(async () => {
    const r = await api.post<{ resetToken?: string; secondFactor?: string } & Partial<Challenge>>('/customer/auth/forgot/verify', { mfaToken: ch!.mfaToken, code, step: second ? 'reset2' : 'reset' });
    setCode('');
    if (r.resetToken) { setResetToken(r.resetToken); setMode('forgot-new'); return; }
    setCh(r as Challenge); setSecond(true);
  });
  const forgotComplete = () => go(async () => { await api.post('/customer/auth/forgot/complete', { resetToken, newPassword: pw, trustDevice: trust }); await finish(); });

  const phoneField = (onEnter: () => void) => (
    <div><label className={labelCls}>{t('common.phone')}</label>
      <div className="flex gap-2"><select className={`${inputCls.replace('w-full', '')} w-28 shrink-0`} value={country} onChange={(e) => setCountry(e.target.value as Country)} aria-label={t('locale.country')}>{COUNTRIES.filter((c) => active.includes(c.code)).map((c) => <option key={c.code} value={c.code}>{c.flag} {c.dial}</option>)}</select>
        <div className="relative flex-1"><Smartphone className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input autoFocus className={`${inputCls} pl-9`} inputMode="tel" autoComplete="tel" placeholder={ci.phoneHint} value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onEnter()} /></div></div></div>
  );
  const trustBox = (
    <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
      <input type="checkbox" className="w-4 h-4 mt-0.5" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
      <span>{t('sec.trust')}<span className="block text-[11px] text-slate-500">{t('sec.trustWarn')}</span></span>
    </label>
  );
  const phoneOk = phone.replace(/\D/g, '').length >= 7;
  const title = mode === 'mfa' ? t('sec.codeTitle') : mode.startsWith('forgot') ? t('sec.forgotTitle') : t('login.title');

  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        <ErrorBox message={error} />
        {info && <p className="text-sm p-2 rounded bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-200">{info}</p>}

        {mode === 'password' && demo.enabled && !!demo.customers?.length && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-700/60 dark:bg-amber-900/20">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-200"><Sparkles className="w-4 h-4" /> MODE DEMO — masuk sebagai nasabah contoh</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {demo.customers.map((c) => (
                <button key={c.id} disabled={busy} onClick={() => demoLogin(c.id)}
                  className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-left text-sm hover:border-masri-primary hover:bg-masri-light dark:border-amber-800/60 dark:bg-slate-800 dark:hover:bg-emerald-900/30">
                  <span className="block font-semibold text-slate-800 dark:text-slate-100">{c.fullName}</span>
                  <span className="block text-[11px] text-slate-500">{c.customerNo}{c.city ? ` · ${c.city}` : ''}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">Atau masuk dengan No. HP & password di bawah.</p>
          </div>
        )}

        {mode === 'password' && <>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('sec.loginLead')}</p>
          {phoneField(() => password && loginPassword())}
          <div><label className={labelCls}>{t('sec.password')}</label>
            <div className="relative"><Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="password" autoComplete="current-password" className={`${inputCls} pl-9`} value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && phoneOk && password && loginPassword()} /></div></div>
          <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || !phoneOk || !password} onClick={loginPassword}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('nav.signin')}</button>
          <div className="flex flex-col items-center gap-2 text-xs">
            <button className="underline text-slate-500" onClick={() => switchTo('forgot')}>{t('sec.forgot')}</button>
            <button className="underline text-masri-primary font-semibold" onClick={() => switchTo('otp')}>{t('sec.otpLink')}</button>
          </div>
          <p className="text-xs text-slate-500 text-center"><ConsentText textKey="legal.consentLogin" /></p>
        </>}

        {mode === 'mfa' && ch && <>
          <ChallengeHint ch={ch} />
          <div><label className={labelCls}>{t('sec.code')}</label><CodeInput value={code} onChange={setCode} onEnter={verifyMfa} allowBackup={ch.channel === 'totp'} /></div>
          {trustBox}
          <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || code.length < 6} onClick={verifyMfa}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('sec.verify')}</button>
          <div className="flex justify-between text-xs">
            {ch.channel !== 'totp' ? <button className="underline text-slate-500" disabled={busy} onClick={() => resend(false)}>{t('sec.resend')}</button> : <span />}
            {ch.channel !== 'whatsapp' && <button className="underline text-slate-500" disabled={busy} onClick={() => resend(true)}>{t('sec.viaWa')}</button>}
          </div>
        </>}

        {mode === 'otp' && (!otpSent ? <>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('login.lead')}</p>
          {phoneField(requestOtp)}
          <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || !phoneOk} onClick={requestOtp}>{t('login.send')}</button>
          <button className="w-full text-xs underline text-masri-primary font-semibold" onClick={() => switchTo('password')}>{t('sec.passwordLink')}</button>
          <p className="text-xs text-slate-500 text-center"><ConsentText textKey="legal.consentLogin" /></p>
        </> : <>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('login.sent', { to: otpSent.sentTo })}</p>
          {otpSent.devCode && <p className="text-xs p-2 rounded bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{t('login.dev')} <b className="font-mono">{otpSent.devCode}</b></p>}
          <div><label className={labelCls}>{t('login.code')}</label>
            <div className="relative"><KeyRound className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input autoFocus className={`${inputCls} pl-9 font-mono text-lg tracking-[0.5em]`} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && verifyOtp()} /></div></div>
          <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || code.length !== 6} onClick={verifyOtp}>{t('nav.signin')}</button>
          <div className="flex justify-between text-xs"><button className="underline text-slate-500" onClick={() => { setOtpSent(null); setCode(''); }}>{t('login.change')}</button><button className="underline text-slate-500" disabled={busy} onClick={requestOtp}>{t('login.resend')}</button></div>
        </>)}

        {mode === 'forgot' && <>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('sec.forgotLead')}</p>
          {phoneField(forgotStart)}
          <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || !phoneOk} onClick={forgotStart}>{t('sec.sendCode')}</button>
          <button className="w-full text-xs underline text-slate-500" onClick={() => switchTo('password')}>{t('common.back')}</button>
        </>}

        {mode === 'forgot-code' && ch && <>
          <ChallengeHint ch={ch} second={second} />
          <div><label className={labelCls}>{t('sec.code')}</label><CodeInput value={code} onChange={setCode} onEnter={forgotVerify} allowBackup={ch.channel === 'totp'} /></div>
          <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || code.length < 6} onClick={forgotVerify}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('sec.verify')}</button>
        </>}

        {mode === 'forgot-new' && <>
          <div><label className={labelCls}>{t('sec.newPassword')}</label><input type="password" autoComplete="new-password" className={inputCls} value={pw} onChange={(e) => setPw(e.target.value)} />
            <p className="text-[11px] text-slate-500 mt-1">{t('sec.pwRule')}</p></div>
          <div><label className={labelCls}>{t('sec.confirmPassword')}</label><input type="password" autoComplete="new-password" className={inputCls} value={cf} onChange={(e) => setCf(e.target.value)} />
            {cf && cf !== pw && <p className="text-xs text-red-500 mt-1">{t('sec.mismatch')}</p>}</div>
          {trustBox}
          <button className={`${btnPrimary} w-full justify-center py-3`} disabled={busy || !passwordOk(pw, cf)} onClick={forgotComplete}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('sec.savePassword')}</button>
        </>}

        <p className="text-[11px] text-slate-400 flex items-start gap-1"><ShieldCheck className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />{t('login.warn')}</p>
        <button className={`${btnSecondary} w-full justify-center`} onClick={onClose}>{t('common.cancel')}</button>
      </div>
    </Modal>
  );
};
