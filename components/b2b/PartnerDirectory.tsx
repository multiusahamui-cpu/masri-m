import React, { useEffect, useState } from 'react';
import { BadgeCheck, Download, ExternalLink, Handshake, Loader2, Pencil, Plus, Search } from 'lucide-react';
import { api, ApiError, qs } from '../../lib/api';
import { Card, ErrorBox, Modal, PageHeader, inputCls, labelCls, btnPrimary, btnSecondary } from '../superadmin/ui';

type Partner = {
  id: string; code: string; name: string; partnerType: string; brands: string[]; region: string; city: string; address: string; phone: string | null; whatsapp: string | null;
  email: string | null; website: string | null; contactName: string | null; schemes: string[]; partnerStatus: string; nextFollowUp: string | null; verified: boolean;
  sourceUrl: string | null; notes: string; isActive: boolean; paymentTermsDays: number;
};

const TYPE: Record<string, string> = { principal: 'Principal (merek)', distributor: 'Distributor', wholesaler: 'Grosir', retailer: 'Ritel' };
const STATUS: Record<string, [string, string]> = {
  prospect: ['Prospek', 'bg-slate-100 text-slate-700'], contacted: ['Dihubungi', 'bg-blue-100 text-blue-700'], negotiating: ['Negosiasi', 'bg-amber-100 text-amber-700'],
  active: ['Aktif', 'bg-green-100 text-green-700'], rejected: ['Ditolak', 'bg-red-100 text-red-700'],
};
const SCHEME: Record<string, string> = { preorder: 'Pre-order', dropship: 'Dropship', consignment: 'Konsinyasi', affiliate: 'Afiliasi', stock: 'Stok beli putus' };

/** Direktori mitra B2B (distributor, grosir, principal) untuk pengadaan tanpa modal besar. */
export const PartnerDirectory: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const [f, setF] = useState({ q: '', status: '', type: '', region: '' });
  const [data, setData] = useState<{ partners: Partner[]; summary: Record<string, number> } | null>(null);
  const [editing, setEditing] = useState<Partner | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = qs({ q: f.q || undefined, status: f.status || undefined, type: f.type || undefined, region: f.region || undefined });
  const load = () => api.get<typeof data>(`/partners${query}`).then(setData).catch((e) => setError((e as ApiError).message));
  useEffect(() => { load(); }, [f.status, f.type]);

  return (
    <div className="space-y-6">
      <PageHeader icon={<Handshake className="w-6 h-6" />} title="Mitra B2B & Distributor"
        subtitle="Principal, distributor & grosir untuk skema pre-order, dropship, konsinyasi & afiliasi. Mitra berstatus Aktif otomatis menjadi pemasok untuk penerimaan barang & faktur."
        actions={<div className="flex gap-2">
          <a className={btnSecondary} href={`/api/partners/export.csv${query}`}><Download className="w-4 h-4" />Unduh tabel (CSV)</a>
          {canEdit && <button className={btnPrimary} onClick={() => setEditing('new')}><Plus className="w-4 h-4" />Tambah mitra</button>}
        </div>} />
      {data && <div className="flex flex-wrap gap-2">{Object.entries(STATUS).map(([k, [l, c]]) => (
        <button key={k} onClick={() => setF({ ...f, status: f.status === k ? '' : k })} className={`px-3 py-1.5 rounded-full text-xs font-semibold ${c} ${f.status === k ? 'ring-2 ring-masri-primary' : ''}`}>{l}: {data.summary[k] ?? 0}</button>))}</div>}
      <div className="flex flex-wrap gap-2">
        <div className="relative"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${inputCls} pl-9 !w-64`} placeholder="Cari nama / kode / merek" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && load()} /></div>
        <input className={`${inputCls} !w-48`} placeholder="Wilayah, mis. Sumatera" value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && load()} />
        <select className={`${inputCls} !w-48`} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">Semua jenis</option>{Object.entries(TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className={btnSecondary} onClick={load}>Terapkan</button>
      </div>
      <ErrorBox message={error} />
      <Card className="overflow-x-auto">
        {!data ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-masri-primary" /></div> : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-700/50 text-xs uppercase text-slate-500"><tr>
              <th className="text-left px-4 py-3">Mitra</th><th className="text-left px-4 py-3">Merek</th><th className="text-left px-4 py-3">Wilayah</th>
              <th className="text-left px-4 py-3">Kontak</th><th className="text-left px-4 py-3">Skema</th><th className="text-left px-4 py-3">Status</th>{canEdit && <th />}</tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {data.partners.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className="px-4 py-3"><p className="font-semibold flex items-center gap-1">{p.name}{p.verified && <BadgeCheck className="w-4 h-4 text-green-600" aria-label="Terverifikasi" />}</p>
                    <p className="text-xs text-slate-500">{p.code} · {TYPE[p.partnerType] ?? p.partnerType}</p>
                    {p.sourceUrl && <a className="text-[11px] text-masri-primary inline-flex items-center gap-1" href={p.sourceUrl} target="_blank" rel="noopener noreferrer">sumber<ExternalLink className="w-3 h-3" /></a>}</td>
                  <td className="px-4 py-3 text-xs">{p.brands.join(', ')}</td>
                  <td className="px-4 py-3 text-xs">{p.region}{p.city ? ` · ${p.city}` : ''}{p.address && <span className="block text-slate-500">{p.address}</span>}</td>
                  <td className="px-4 py-3 text-xs space-y-0.5">{p.contactName && <p>{p.contactName}</p>}{p.phone && <p>☎ {p.phone}</p>}{p.whatsapp && <p>WA {p.whatsapp}</p>}{p.email && <p>{p.email}</p>}
                    {p.website && <a className="text-masri-primary" href={p.website} target="_blank" rel="noopener noreferrer">{p.website.replace(/^https?:\/\//, '')}</a>}</td>
                  <td className="px-4 py-3 text-xs">{p.schemes.map((s) => SCHEME[s] ?? s).join(', ')}</td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS[p.partnerStatus]?.[1] ?? ''}`}>{STATUS[p.partnerStatus]?.[0] ?? p.partnerStatus}</span>
                    {p.nextFollowUp && <p className="text-[11px] text-slate-500 mt-1">follow-up {p.nextFollowUp}</p>}
                    {!p.verified && <p className="text-[11px] text-amber-600 mt-1">kontak belum diverifikasi</p>}</td>
                  {canEdit && <td className="px-4 py-3"><button className="p-2 rounded-lg hover:bg-slate-100" title="Ubah" onClick={() => setEditing(p)}><Pencil className="w-4 h-4" /></button></td>}
                </tr>
              ))}
              {!data.partners.length && <tr><td colSpan={7} className="text-center py-10 text-slate-500">Tidak ada mitra yang cocok.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>
      {editing && <PartnerForm p={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
};

const PartnerForm: React.FC<{ p: Partner | null; onClose: () => void; onSaved: () => void }> = ({ p, onClose, onSaved }) => {
  const [v, setV] = useState({
    name: p?.name ?? '', partnerType: p?.partnerType ?? 'distributor', brands: p?.brands.join(', ') ?? '', region: p?.region ?? 'Sumatera Barat', city: p?.city ?? '',
    address: p?.address ?? '', phone: p?.phone ?? '', whatsapp: p?.whatsapp ?? '', email: p?.email ?? '', website: p?.website ?? '', contactName: p?.contactName ?? '',
    schemes: p?.schemes ?? [], partnerStatus: p?.partnerStatus ?? 'prospect', nextFollowUp: p?.nextFollowUp ?? '', verified: p?.verified ?? false, notes: p?.notes ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    setBusy(true); setError(null);
    const body = { ...v, brands: v.brands.split(',').map((s) => s.trim()).filter(Boolean), contactName: v.contactName || null };
    try { if (p) await api.patch(`/partners/${p.id}`, body); else await api.post('/partners', body); onSaved(); }
    catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  return (
    <Modal title={p ? `Ubah ${p.name}` : 'Tambah mitra B2B'} onClose={onClose} wide>
      <div className="space-y-3">
        <ErrorBox message={error} />
        <div className="grid sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2"><label className={labelCls}>Nama</label><input className={inputCls} value={v.name} onChange={set('name')} /></div>
          <div><label className={labelCls}>Jenis</label><select className={inputCls} value={v.partnerType} onChange={set('partnerType')}>{Object.entries(TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="sm:col-span-3"><label className={labelCls}>Merek (pisahkan koma)</label><input className={inputCls} value={v.brands} onChange={set('brands')} placeholder="Polytron, Sharp" /></div>
          <div><label className={labelCls}>Wilayah</label><input className={inputCls} value={v.region} onChange={set('region')} /></div>
          <div><label className={labelCls}>Kota</label><input className={inputCls} value={v.city} onChange={set('city')} /></div>
          <div><label className={labelCls}>Nama kontak</label><input className={inputCls} value={v.contactName} onChange={set('contactName')} /></div>
          <div className="sm:col-span-3"><label className={labelCls}>Alamat</label><input className={inputCls} value={v.address} onChange={set('address')} /></div>
          <div><label className={labelCls}>Telepon</label><input className={inputCls} value={v.phone} onChange={set('phone')} /></div>
          <div><label className={labelCls}>WhatsApp</label><input className={inputCls} value={v.whatsapp} onChange={set('whatsapp')} /></div>
          <div><label className={labelCls}>Email</label><input className={inputCls} value={v.email} onChange={set('email')} /></div>
          <div className="sm:col-span-3"><label className={labelCls}>Website</label><input className={inputCls} value={v.website} onChange={set('website')} placeholder="https://" /></div>
        </div>
        <div><label className={labelCls}>Skema kerja sama</label>
          <div className="flex flex-wrap gap-3 text-sm">{Object.entries(SCHEME).map(([k, l]) => (
            <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={v.schemes.includes(k)} onChange={(e) => setV({ ...v, schemes: e.target.checked ? [...v.schemes, k] : v.schemes.filter((x) => x !== k) })} />{l}</label>))}</div></div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={labelCls}>Status</label><select className={inputCls} value={v.partnerStatus} onChange={set('partnerStatus')}>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label className={labelCls}>Follow-up berikutnya</label><input type="date" className={inputCls} value={v.nextFollowUp} onChange={set('nextFollowUp')} /></div>
          <label className="flex items-center gap-2 text-sm mt-6"><input type="checkbox" checked={v.verified} onChange={(e) => setV({ ...v, verified: e.target.checked })} />Kontak sudah diverifikasi</label>
        </div>
        <div><label className={labelCls}>Catatan (hasil pembicaraan, syarat, harga)</label><textarea rows={4} className={inputCls} value={v.notes} onChange={set('notes')} /></div>
        {v.partnerStatus === 'active' && <p className="text-xs text-green-700">Status Aktif = mitra menjadi pemasok aktif (bisa dipilih saat penerimaan barang & faktur).</p>}
        <div className="flex justify-end gap-2"><button className={btnSecondary} onClick={onClose}>Batal</button><button className={btnPrimary} disabled={busy || v.name.trim().length < 3} onClick={save}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Simpan</button></div>
      </div>
    </Modal>
  );
};
