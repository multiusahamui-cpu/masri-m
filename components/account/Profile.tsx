import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, MapPin, RefreshCw, Trash2, Upload, User } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { customerSession } from '../../lib/customer';
import { useLocale } from '../../lib/i18n';
import { ErrorBox, inputCls, labelCls, btnPrimary, btnSecondary } from '../superadmin/ui';

type Profile = {
  avatarUrl: string | null; gender: 'male' | 'female' | null; birthPlace: string | null; birthDate: string | null; maritalStatus: string | null;
  occupation: string | null; employer: string | null; address: string; city: string; kycLocked: boolean;
  domicile: { sameAsId: boolean; address: string | null; village: string | null; district: string | null; city: string | null; province: string | null; postalCode: string | null };
  geo: { lat: number; lng: number; accuracyM: number | null; capturedAt: string } | null;
};

/** Gambar -> JPEG 512x512 (potong tengah). Sekaligus membuang metadata EXIF/GPS dari foto asli. */
async function toSquareJpeg(src: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const size = 512, s = Math.min(w, h);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  c.getContext('2d')!.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.85));
}

async function uploadAvatar(blob: Blob): Promise<string> {
  const res = await fetch('/api/customer/profile/avatar', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, j.error ?? `Gagal (${res.status})`);
  return j.avatarUrl;
}

/** Foto profil: selfie dari kamera depan (atau pilih file), disimpan privat. */
export const AvatarEditor: React.FC<{ url: string | null; onChange: (url: string | null) => void }> = ({ url, onChange }) => {
  const { t } = useLocale();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const [cam, setCam] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stop = () => { stream.current?.getTracks().forEach((tr) => tr.stop()); stream.current = null; setCam(false); };
  useEffect(() => stop, []);

  const start = async () => {
    setError(null);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } }, audio: false });
      setCam(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => undefined); } });
    } catch { setError(t('prof.cameraDenied')); file.current?.click(); }
  };
  const save = async (blob: Blob) => {
    setBusy(true); setError(null);
    try { onChange(await uploadAvatar(blob)); await customerSession.refresh(); } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  const capture = async () => {
    const v = video.current!;
    const blob = await toSquareJpeg(v, v.videoWidth, v.videoHeight);
    stop(); await save(blob);
  };
  const pick = (f: File | undefined) => {
    if (!f) return;
    const img = new Image();
    img.onload = async () => { URL.revokeObjectURL(img.src); await save(await toSquareJpeg(img, img.naturalWidth, img.naturalHeight)); };
    img.onerror = () => setError(t('prof.badImage'));
    img.src = URL.createObjectURL(f);
  };
  const remove = async () => { await api.post('/customer/profile/avatar/remove'); onChange(null); await customerSession.refresh(); };

  return (
    <div className="flex items-center gap-4">
      <div className="w-24 h-24 rounded-full overflow-hidden bg-slate-100 dark:bg-slate-700 flex items-center justify-center flex-shrink-0 border-2 border-masri-primary/30">
        {cam ? <video ref={video} playsInline muted className="w-full h-full object-cover -scale-x-100" />
          : url ? <img src={url} alt={t('prof.photo')} className="w-full h-full object-cover" /> : <User className="w-10 h-10 text-slate-400" />}
      </div>
      <div className="space-y-2">
        <ErrorBox message={error} />
        <div className="flex flex-wrap gap-2">
          {cam ? <>
            <button className={btnPrimary} disabled={busy} onClick={capture}><Camera className="w-4 h-4" />{t('prof.capture')}</button>
            <button className={btnSecondary} onClick={stop}>{t('common.cancel')}</button>
          </> : <>
            <button className={btnPrimary} disabled={busy} onClick={start}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}{url ? t('prof.retake') : t('prof.takeSelfie')}</button>
            <button className={btnSecondary} disabled={busy} onClick={() => file.current?.click()}><Upload className="w-4 h-4" />{t('prof.upload')}</button>
            {url && <button className="p-2 rounded-lg text-red-600 hover:bg-red-50" title={t('prof.removePhoto')} onClick={remove}><Trash2 className="w-4 h-4" /></button>}
          </>}
        </div>
        <p className="text-[11px] text-slate-500">{t('prof.photoNote')}</p>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" capture="user" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
    </div>
  );
};

/** Data pribadi umum + alamat KTP & domisili + lokasi. */
export const ProfileDetails: React.FC = () => {
  const { t, date } = useLocale();
  const [p, setP] = useState<Profile | null>(null);
  const [f, setF] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get<Profile>('/customer/profile').then((r) => { setP(r); setF(r); }).catch((e) => setError((e as ApiError).message)); }, []);
  if (!p || !f) return error ? <ErrorBox message={error} /> : <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-masri-primary" /></div>;

  const d = f.domicile;
  const setD = (patch: Partial<Profile['domicile']>) => setF({ ...f, domicile: { ...d, ...patch } });
  const patch = async (body: Record<string, unknown>, ok = t('acct.saved')) => {
    setBusy(true); setError(null); setMsg(null);
    try { const r = await api.patch<Profile>('/customer/profile', body); setP(r); setF(r); setMsg(ok); } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  const save = () => patch({
    gender: f.gender, birthPlace: f.birthPlace, birthDate: f.birthDate || null, maritalStatus: f.maritalStatus, occupation: f.occupation, employer: f.employer,
    address: f.address, city: f.city, domicile: d.sameAsId ? { sameAsId: true } : { ...d, sameAsId: false },
  });
  const locate = () => {
    setError(null);
    if (!navigator.geolocation) { setError(t('prof.geoUnsupported')); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => patch({ geo: { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy } }, t('prof.geoSaved')),
      () => { setBusy(false); setError(t('prof.geoDenied')); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  const locked = p.kycLocked;
  const field = (label: string, el: React.ReactNode, cls = '') => <div className={cls}><label className={labelCls}>{label}</label>{el}</div>;
  const txt = (k: keyof Profile, dis = false) => <input className={inputCls} disabled={dis} value={(f[k] as string | null) ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />;

  return (
    <div className="space-y-6">
      <ErrorBox message={error} />
      {msg && <p className="text-sm text-green-700">{msg}</p>}

      <section className="space-y-3">
        <h4 className="font-semibold text-slate-800 dark:text-white">{t('prof.personal')}</h4>
        {locked && <p className="text-xs text-slate-500">{t('prof.kycLocked')}</p>}
        <div className="grid sm:grid-cols-2 gap-3">
          {field(t('prof.gender'), <select className={inputCls} disabled={locked} value={f.gender ?? ''} onChange={(e) => setF({ ...f, gender: (e.target.value || null) as Profile['gender'] })}>
            <option value="">—</option><option value="male">{t('prof.male')}</option><option value="female">{t('prof.female')}</option></select>)}
          {field(t('apply.marital'), <select className={inputCls} value={f.maritalStatus ?? ''} onChange={(e) => setF({ ...f, maritalStatus: e.target.value || null })}>
            <option value="">—</option><option value="single">{t('apply.marital.single')}</option><option value="married">{t('apply.marital.married')}</option>
            <option value="divorced">{t('prof.divorced')}</option><option value="widowed">{t('apply.marital.widowed')}</option></select>)}
          {field(t('prof.birthPlace'), txt('birthPlace', locked))}
          {field(t('apply.birthDate'), <input type="date" className={inputCls} disabled={locked} value={f.birthDate ?? ''} onChange={(e) => setF({ ...f, birthDate: e.target.value })} />)}
          {field(t('apply.occupation'), txt('occupation'))}
          {field(t('apply.employer'), txt('employer'))}
        </div>
      </section>

      <section className="space-y-3">
        <h4 className="font-semibold text-slate-800 dark:text-white">{t('prof.idAddress')}</h4>
        <div className="grid sm:grid-cols-3 gap-3">
          {field(t('apply.address'), txt('address'), 'sm:col-span-2')}
          {field(t('apply.city'), txt('city'))}
        </div>
      </section>

      <section className="space-y-3">
        <h4 className="font-semibold text-slate-800 dark:text-white">{t('prof.domicile')}</h4>
        <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="w-4 h-4" checked={d.sameAsId} onChange={(e) => setD({ sameAsId: e.target.checked })} />{t('prof.domicileSame')}</label>
        {!d.sameAsId && (
          <div className="grid sm:grid-cols-3 gap-3">
            {field(t('apply.address'), <input className={inputCls} value={d.address ?? ''} onChange={(e) => setD({ address: e.target.value })} />, 'sm:col-span-3')}
            {field(t('prof.village'), <input className={inputCls} value={d.village ?? ''} onChange={(e) => setD({ village: e.target.value })} />)}
            {field(t('prof.district'), <input className={inputCls} value={d.district ?? ''} onChange={(e) => setD({ district: e.target.value })} />)}
            {field(t('apply.city'), <input className={inputCls} value={d.city ?? ''} onChange={(e) => setD({ city: e.target.value })} />)}
            {field(t('prof.province'), <input className={inputCls} value={d.province ?? ''} onChange={(e) => setD({ province: e.target.value })} />)}
            {field(t('common.postal'), <input className={inputCls} inputMode="numeric" value={d.postalCode ?? ''} onChange={(e) => setD({ postalCode: e.target.value })} />)}
          </div>
        )}
      </section>

      <button className={btnPrimary} disabled={busy} onClick={save}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{t('common.save')}</button>

      <section className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-700">
        <h4 className="font-semibold text-slate-800 dark:text-white flex items-center gap-2"><MapPin className="w-4 h-4 text-masri-primary" />{t('prof.location')}</h4>
        <p className="text-xs text-slate-500">{t('prof.locationLead')}</p>
        {p.geo && (
          <p className="text-sm">
            {p.geo.lat.toFixed(5)}, {p.geo.lng.toFixed(5)} · ±{p.geo.accuracyM ?? '?'} m · {date(p.geo.capturedAt, true)} ·{' '}
            <a className="underline text-masri-primary" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${p.geo.lat}&mlon=${p.geo.lng}#map=17/${p.geo.lat}/${p.geo.lng}`}>{t('prof.viewMap')}</a>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button className={btnSecondary} disabled={busy} onClick={locate}>{p.geo ? <RefreshCw className="w-4 h-4" /> : <MapPin className="w-4 h-4" />}{p.geo ? t('prof.updateLocation') : t('prof.useLocation')}</button>
          {p.geo && <button className={`${btnSecondary} text-red-600`} disabled={busy} onClick={() => patch({ geo: null })}>{t('prof.removeLocation')}</button>}
        </div>
      </section>
    </div>
  );
};
