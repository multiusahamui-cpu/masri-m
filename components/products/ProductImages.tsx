import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Link2, Loader2, Star, Trash2, UploadCloud } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { ErrorBox, inputCls, btnSecondary } from '../superadmin/ui';

/** Gambar -> JPEG maks. 1600 px, latar putih (PNG transparan tidak jadi hitam), metadata EXIF dibuang. */
async function prepare(file: File): Promise<Blob> {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try { await img.decode(); } finally { URL.revokeObjectURL(img.src); }
  const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.88));
}

/**
 * Foto produk: seret & lepas / pilih file / ambil dari URL. Disimpan di penyimpanan Masri-M (CDN R2 bila aktif).
 * productId null (produk baru) -> file ditahan dulu dan diunggah setelah produk disimpan (lihat uploadPending).
 */
export const ProductImages: React.FC<{
  productId: string | null; images: string[]; onChange: (images: string[]) => void;
  pending: File[]; onPending: (files: File[]) => void;
}> = ({ productId, images, onChange, pending, onPending }) => {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(0);
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = async (files: File[]) => {
    const imgs = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    if (imgs.length < files.length) setError('Hanya JPG, PNG, atau WEBP');
    if (!productId) { onPending([...pending, ...imgs].slice(0, 10 - images.length)); return; }
    let current = images;
    for (const f of imgs) {
      setBusy((n) => n + 1); setError(null);
      try { current = (await uploadOne(productId, f)).images; onChange(current); }
      catch (e) { setError((e as ApiError).message); }
      finally { setBusy((n) => n - 1); }
    }
  };
  const fromUrl = async () => {
    if (!productId || !url) return;
    setBusy((n) => n + 1); setError(null);
    try { const r = await api.post<{ images: string[] }>(`/products/${productId}/images/from-url`, { url }); onChange(r.images); setUrl(''); }
    catch (e) { setError((e as ApiError).message); } finally { setBusy((n) => n - 1); }
  };
  const move = (i: number, d: number) => { const a = [...images]; const [x] = a.splice(i, 1); a.splice(i + d, 0, x); onChange(a); };

  return (
    <div className="space-y-2">
      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); add(Array.from(e.dataTransfer.files)); }}
        onClick={() => input.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && input.current?.click()}
        className={`flex flex-col items-center justify-center gap-1 p-5 rounded-xl border-2 border-dashed cursor-pointer text-sm transition-colors ${drag ? 'border-masri-primary bg-masri-light/40' : 'border-slate-300 dark:border-slate-600 hover:border-masri-primary'}`}>
        {busy ? <Loader2 className="w-6 h-6 animate-spin text-masri-primary" /> : <UploadCloud className="w-6 h-6 text-masri-primary" />}
        <span className="font-semibold">Seret foto ke sini atau klik untuk memilih</span>
        <span className="text-xs text-slate-500">JPG/PNG/WEBP, diperkecil otomatis · maks. 10 foto · foto pertama = foto utama</span>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      </div>
      {productId && (
        <div className="flex gap-2">
          <div className="relative flex-1"><Link2 className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className={`${inputCls} pl-9`} placeholder="Atau tempel URL gambar (https://…) — diunduh & disimpan di Masri-M" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && fromUrl()} /></div>
          <button type="button" className={btnSecondary} disabled={!url || busy > 0} onClick={fromUrl}>Ambil</button>
        </div>
      )}
      <ErrorBox message={error} />
      {(images.length > 0 || pending.length > 0) && (
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {images.map((src, i) => (
            <div key={src} className="relative group rounded-lg overflow-hidden border border-slate-200 dark:border-slate-600 bg-white aspect-square">
              <img src={src} alt="" className="w-full h-full object-contain" />
              {i === 0 && <span className="absolute top-1 left-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-masri-primary text-white inline-flex items-center gap-0.5"><Star className="w-3 h-3" />Utama</span>}
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                <button type="button" className="p-1 text-white disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} title="Geser kiri"><ArrowLeft className="w-4 h-4" /></button>
                <button type="button" className="p-1 text-white" onClick={() => onChange(images.filter((_, j) => j !== i))} title="Hapus"><Trash2 className="w-4 h-4" /></button>
                <button type="button" className="p-1 text-white disabled:opacity-30" disabled={i === images.length - 1} onClick={() => move(i, 1)} title="Geser kanan"><ArrowRight className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
          {pending.map((f, i) => (
            <div key={`p${i}`} className="relative rounded-lg overflow-hidden border border-dashed border-amber-400 aspect-square bg-white">
              <img src={URL.createObjectURL(f)} alt="" className="w-full h-full object-contain opacity-70" />
              <span className="absolute bottom-1 left-1 text-[10px] px-1.5 rounded bg-amber-100 text-amber-800">diunggah saat disimpan</span>
            </div>
          ))}
        </div>
      )}
      {images.length > 0 && productId && <p className="text-[11px] text-slate-500">Urutan & penghapusan foto berlaku setelah klik Simpan.</p>}
    </div>
  );
};

async function uploadOne(productId: string, f: File) {
  const blob = await prepare(f);
  const res = await fetch(`/api/products/${productId}/images`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, j.error ?? `Gagal (${res.status})`);
  return j as { url: string; images: string[] };
}

/** Unggah foto yang ditahan untuk produk baru (dipanggil setelah produk tersimpan). */
export async function uploadPending(productId: string, files: File[]) {
  for (const f of files) await uploadOne(productId, f);
}
