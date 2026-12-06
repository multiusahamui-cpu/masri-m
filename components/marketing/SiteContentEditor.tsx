import React, { useEffect, useState } from 'react';
import { useActiveCountries } from '../../lib/active-countries';
import { ArrowDown, ArrowUp, Globe, Loader2, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { api, ApiError, qs } from '../../lib/api';
import { Card, ErrorBox, PageHeader, inputCls, labelCls, btnPrimary, btnSecondary } from '../superadmin/ui';

type Item = Record<string, string>;
type Block = { key: string; label: string; kind: 'steps' | 'faq' | 'promises' | 'compare' | 'text'; fields: string[];
  default: { title?: string; body?: string; items?: Item[] }; override: { title: string | null; body: string | null; items: Item[] | null; updatedAt: string } | null };

const FIELD_LABEL: Record<string, string> = { title: 'Judul', desc: 'Keterangan', cat: 'Kategori', q: 'Pertanyaan', a: 'Jawaban', aspect: 'Aspek', cash: 'Tunai', credit: 'Cicilan' };
const LONG = new Set(['desc', 'a']);
const PLACEHOLDERS = '{cs_whatsapp} {company_name} {min_dp_pct} {max_financing} {ibra_pct} {free_shipping_min} {payment_expiry_hours} {pickup_hold_days} {return_report_days} {sla_normal_hours}';

/** Marketing: ubah konten website (cara memesan, FAQ, janji layanan, kebijakan) per negara & bahasa. */
export const SiteContentEditor: React.FC<{ readOnly?: boolean }> = ({ readOnly }) => {
  const [country, setCountry] = useState('ID');
  const active = useActiveCountries();
  const [lang, setLang] = useState('id');
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [sel, setSel] = useState('faq');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => api.get<{ blocks: Block[] }>(`/marketing/site-content${qs({ country, lang })}`).then((r) => setBlocks(r.blocks)).catch((e) => setError((e as ApiError).message));
  useEffect(() => { setBlocks(null); load(); }, [country, lang]);
  const block = blocks?.find((b) => b.key === sel);
  useEffect(() => {
    if (!block) return;
    const src = block.override ?? { title: null, body: null, items: null };
    setTitle(src.title ?? block.default.title ?? '');
    setBody(src.body ?? block.default.body ?? '');
    setItems((src.items ?? block.default.items ?? []).map((x) => ({ ...x })));
    setMsg(null); setError(null);
  }, [block?.key, blocks]);

  const save = async () => {
    if (!block) return;
    setBusy(true); setError(null); setMsg(null);
    try {
      await api.put(`/marketing/site-content/${block.key}`, { country, lang, title, ...(block.kind === 'text' ? { body } : { items }) });
      setMsg('Tersimpan — website langsung memakai isi baru (dalam ±1 menit).'); load();
    } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  const reset = async () => {
    if (!block || !window.confirm('Kembalikan ke isi bawaan? Perubahan untuk negara & bahasa ini dihapus.')) return;
    setBusy(true);
    try { await api.delete(`/marketing/site-content/${block.key}${qs({ country, lang })}`); setMsg('Dikembalikan ke isi bawaan.'); load(); }
    catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  const move = (i: number, d: number) => { const a = [...items]; const [x] = a.splice(i, 1); a.splice(i + d, 0, x); setItems(a); };

  return (
    <div className="space-y-6">
      <PageHeader icon={<Globe className="w-6 h-6" />} title="Konten Website" subtitle="Cara memesan, perbandingan tunai/cicilan, janji layanan, FAQ, dan kebijakan yang tampil di website nasabah." />
      <div className="flex flex-wrap gap-3 items-end">
        {active.length > 1 && <div><label className={labelCls}>Negara</label><select className={inputCls} value={country} onChange={(e) => setCountry(e.target.value)}>{active.map((k) => <option key={k} value={k}>{({ ID: 'Indonesia', MY: 'Malaysia', BN: 'Brunei' } as Record<string, string>)[k]}</option>)}</select></div>}
        <div><label className={labelCls}>Bahasa</label><select className={inputCls} value={lang} onChange={(e) => setLang(e.target.value)}><option value="id">Bahasa Indonesia</option><option value="ms">Bahasa Melayu</option><option value="en">English</option></select></div>
      </div>
      {!blocks ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-masri-primary" /></div> : (
        <div className="grid lg:grid-cols-[260px_1fr] gap-5">
          <Card className="p-2 h-fit">
            {blocks.map((b) => (
              <button key={b.key} onClick={() => setSel(b.key)} className={`w-full text-left px-3 py-2 rounded-lg text-sm flex justify-between gap-2 ${sel === b.key ? 'bg-masri-primary text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-700'}`}>
                <span>{b.label}</span>{b.override && <span className={`text-[10px] px-1.5 rounded ${sel === b.key ? 'bg-white/20' : 'bg-amber-100 text-amber-700'}`}>diubah</span>}
              </button>
            ))}
          </Card>
          {block && (
            <Card className="p-5 space-y-4">
              <div className="flex justify-between items-start gap-3">
                <div><h3 className="font-bold text-lg">{block.label}</h3><p className="text-xs text-slate-500">{block.override ? `Diubah ${new Date(block.override.updatedAt).toLocaleString('id-ID')}` : 'Memakai isi bawaan'}</p></div>
                {!readOnly && block.override && <button className={btnSecondary} disabled={busy} onClick={reset}><RotateCcw className="w-4 h-4" />Isi bawaan</button>}
              </div>
              <ErrorBox message={error} />
              {msg && <p className="text-sm text-green-700">{msg}</p>}
              <div><label className={labelCls}>Judul bagian</label><input className={inputCls} disabled={readOnly} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              {block.kind === 'text' ? (
                <div><label className={labelCls}>Isi (baris diawali "- " tampil sebagai butir)</label>
                  <textarea rows={12} className={`${inputCls} font-mono text-xs`} disabled={readOnly} value={body} onChange={(e) => setBody(e.target.value)} /></div>
              ) : (
                <div className="space-y-3">
                  {items.map((it, i) => (
                    <div key={i} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2">
                      <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-500">#{i + 1}</span>
                        {!readOnly && <div className="flex gap-1">
                          <button className="p-1 rounded hover:bg-slate-100" disabled={i === 0} onClick={() => move(i, -1)} title="Naik"><ArrowUp className="w-4 h-4" /></button>
                          <button className="p-1 rounded hover:bg-slate-100" disabled={i === items.length - 1} onClick={() => move(i, 1)} title="Turun"><ArrowDown className="w-4 h-4" /></button>
                          <button className="p-1 rounded hover:bg-red-50 text-red-600" onClick={() => setItems(items.filter((_, j) => j !== i))} title="Hapus"><Trash2 className="w-4 h-4" /></button>
                        </div>}</div>
                      {block.fields.map((f) => (
                        <div key={f}><label className="text-xs text-slate-500">{FIELD_LABEL[f] ?? f}</label>
                          {LONG.has(f) ? <textarea rows={3} className={inputCls} disabled={readOnly} value={it[f] ?? ''} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, [f]: e.target.value } : x)))} />
                            : <input className={inputCls} disabled={readOnly} value={it[f] ?? ''} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, [f]: e.target.value } : x)))} />}
                        </div>
                      ))}
                    </div>
                  ))}
                  {!readOnly && <button className={btnSecondary} onClick={() => setItems([...items, Object.fromEntries(block.fields.map((f) => [f, '']))])}><Plus className="w-4 h-4" />Tambah butir</button>}
                </div>
              )}
              <p className="text-[11px] text-slate-500">Angka otomatis dari Parameter Bisnis (selalu sesuai sistem): <code>{PLACEHOLDERS}</code></p>
              {!readOnly && <button className={btnPrimary} disabled={busy} onClick={save}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Simpan</button>}
            </Card>
          )}
        </div>
      )}
    </div>
  );
};
