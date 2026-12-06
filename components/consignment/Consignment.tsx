import React, { useCallback, useEffect, useState } from 'react';
import { FileText, PackageOpen, Plus, Undo2 } from 'lucide-react';
import { api, ApiError, qs } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { Card, ErrorBox, Modal, PageHeader, Spinner, inputCls, labelCls, btnPrimary, btnSecondary } from '../superadmin/ui';
import { LinesEditor, Line } from '../inventory/LinesEditor';

interface Lot {
  id: string; lotNo: string; supplierId: string; supplierCode: string; supplier: string; sku: string; product: string; branchCode: string; branch: string;
  unitCost: number; qtyIn: number; qtySold: number; qtyReturned: number; qtyOpen: number; openValue: number; unbilled: number;
  returnBy: string | null; overdueReturn: boolean; supplierRef: string | null; receivedAt: string;
}
interface Unbilled { supplierId: string; code: string; name: string; units: number; amount: number; firstAt: string; lastAt: string; lines: number }
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const d = (v: string | null) => (v ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' }).format(new Date(v.length === 10 ? `${v}T00:00:00+07:00` : v)) : '—');

/**
 * Barang konsinyasi (titipan pemasok): ikut stok fisik tetapi bukan milik Masri-M sampai terjual.
 * Gudang / Admin Cabang menerima & meretur; Bookkeeping menagihkan titipan yang terjual.
 */
export const ConsignmentModule: React.FC<{ canOperate: boolean; canBill: boolean }> = ({ canOperate, canBill }) => {
  const [tab, setTab] = useState(canBill && !canOperate ? 'bill' : 'lots');
  const tabs: [string, string][] = [['lots', 'Titipan'], ...(canBill ? [['bill', 'Tagihan Pemasok'] as [string, string]] : [])];
  return (
    <div className="space-y-4">
      <PageHeader icon={<PackageOpen className="w-6 h-6" />} title="Barang Konsinyasi" subtitle="Titipan pemasok: dijual Masri-M, dibayar ke pemasok hanya yang terjual, sisanya boleh diretur. Stok milik sendiri terjual lebih dulu." />
      {tabs.length > 1 && <div className="flex gap-2">{tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${tab === k ? 'bg-masri-primary text-white border-masri-primary' : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300'}`}>{l}</button>)}</div>}
      {tab === 'lots' ? <LotsPanel canOperate={canOperate} /> : <BillingPanel />}
    </div>
  );
};

const LotsPanel: React.FC<{ canOperate: boolean }> = ({ canOperate }) => {
  const [all, setAll] = useState(false);
  const [data, setData] = useState<{ currency: string; lots: Lot[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [returning, setReturning] = useState<Lot | null>(null);
  const load = useCallback(() => { api.get<{ currency: string; lots: Lot[] }>(`/consignment/lots${qs({ status: all ? 'all' : 'open' })}`).then(setData).catch((e) => setError((e as ApiError).message)); }, [all]);
  useEffect(() => { load(); }, [load]);
  const cur = data?.currency ?? 'IDR';
  const open = data?.lots.reduce((t, l) => t + l.openValue, 0) ?? 0;
  const unbilled = data?.lots.reduce((t, l) => t + l.unbilled, 0) ?? 0;
  const overdue = data?.lots.filter((l) => l.overdueReturn).length ?? 0;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Tampilkan juga lot yang sudah habis</label>
        {canOperate && <button className={btnPrimary} onClick={() => setReceiving(true)}><Plus className="w-4 h-4" />Terima Titipan</button>}
      </div>
      <ErrorBox message={error} onClose={() => setError(null)} />
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card className="p-4"><p className="text-xs text-slate-500">Nilai titipan di gudang (bukan aset Masri-M)</p><p className="text-xl font-bold mt-1">{formatMoney(open, cur)}</p></Card>
          <Card className="p-4"><p className="text-xs text-slate-500">Sudah terjual, belum ditagih pemasok</p><p className="text-xl font-bold mt-1 text-amber-700">{formatMoney(unbilled, cur)}</p></Card>
          <Card className="p-4"><p className="text-xs text-slate-500">Lewat batas retur (masih ada sisa)</p><p className={`text-xl font-bold mt-1 ${overdue ? 'text-red-700' : 'text-green-700'}`}>{overdue} lot</p></Card>
        </div>
      )}
      <Card className="overflow-x-auto">
        {!data ? <Spinner /> : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/40 text-xs uppercase text-slate-500"><tr>
              <th className="px-3 py-2 text-left">Lot</th><th className="px-3 py-2 text-left">Pemasok</th><th className="px-3 py-2 text-left">Barang</th>
              <th className="px-3 py-2 text-right">Harga titip</th><th className="px-3 py-2 text-right">Masuk / Terjual / Retur</th><th className="px-3 py-2 text-right">Sisa titipan</th>
              <th className="px-3 py-2 text-left">Batas retur</th>{canOperate && <th className="px-3 py-2" />}</tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {data.lots.map((l) => (
                <tr key={l.id} className={l.overdueReturn ? 'bg-red-50 dark:bg-red-900/10' : ''}>
                  <td className="px-3 py-2 font-mono text-xs">{l.lotNo}<p className="font-sans text-slate-500">{l.branchCode} · {d(l.receivedAt)}</p></td>
                  <td className="px-3 py-2">{l.supplier}<p className="text-xs text-slate-500">{l.supplierCode}{l.supplierRef ? ` · ${l.supplierRef}` : ''}</p></td>
                  <td className="px-3 py-2">{l.product}<p className="text-xs text-slate-500 font-mono">{l.sku}</p></td>
                  <td className="px-3 py-2 text-right">{formatMoney(l.unitCost, cur)}</td>
                  <td className="px-3 py-2 text-right">{l.qtyIn} / {l.qtySold} / {l.qtyReturned}</td>
                  <td className="px-3 py-2 text-right font-semibold">{l.qtyOpen}<p className="text-xs font-normal text-slate-500">{formatMoney(l.openValue, cur)}</p></td>
                  <td className={`px-3 py-2 text-xs ${l.overdueReturn ? 'text-red-700 font-semibold' : ''}`}>{d(l.returnBy)}{l.overdueReturn ? ' · lewat' : ''}</td>
                  {canOperate && <td className="px-3 py-2 text-right">{l.qtyOpen > 0 && <button className={btnSecondary} onClick={() => setReturning(l)}><Undo2 className="w-4 h-4" />Retur</button>}</td>}
                </tr>
              ))}
              {!data.lots.length && <tr><td colSpan={8} className="px-3 py-8 text-center text-slate-500">Belum ada barang titipan.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>
      {receiving && <ReceiveModal onClose={() => setReceiving(false)} onSaved={() => { setReceiving(false); load(); }} />}
      {returning && <ReturnModal lot={returning} onClose={() => setReturning(null)} onSaved={() => { setReturning(null); load(); }} />}
    </div>
  );
};

const ReceiveModal: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const [suppliers, setSuppliers] = useState<{ id: string; code: string; name: string }[] | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [ref, setRef] = useState('');
  const [returnBy, setReturnBy] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<{ suppliers: { id: string; code: string; name: string }[] }>('/suppliers').then((r) => setSuppliers(r.suppliers)).catch((e) => setError((e as ApiError).message)); }, []);
  const missing = lines.some((l) => !(Number(costs[l.productId]) > 0));
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      await api.post('/consignment/receipts', { supplierId, supplierRef: ref || null, note: note || null, returnBy: returnBy || null,
        items: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitCost: Number(costs[l.productId]) })) });
      onSaved();
    } catch (e) { setError((e as ApiError).message); } finally { setSaving(false); }
  };
  return (
    <Modal title="Terima Barang Titipan (Konsinyasi)" onClose={onClose} wide>
      <div className="space-y-4">
        <ErrorBox message={error} onClose={() => setError(null)} />
        <p className="text-sm text-slate-600 dark:text-slate-300 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20">Barang titipan langsung bisa dijual, tetapi tetap milik pemasok: tidak menambah persediaan & hutang. Masri-M baru membeli (dan berhutang) per unit yang terjual, dengan harga titip di bawah.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div><label className={labelCls}>Pemasok (status mitra Aktif)</label>
            <select className={inputCls} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">{suppliers ? '— pilih pemasok —' : 'Memuat...'}</option>{suppliers?.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </select></div>
          <div><label className={labelCls}>No. surat jalan / perjanjian</label><input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} /></div>
          <div><label className={labelCls}>Batas retur barang tak laku</label><input type="date" min={today()} className={inputCls} value={returnBy} onChange={(e) => setReturnBy(e.target.value)} /></div>
        </div>
        <LinesEditor lines={lines} onChange={setLines} qtyLabel="Jumlah dititipkan" />
        {lines.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2">
            <p className="text-sm font-semibold">Harga titip per unit (yang dibayar ke pemasok bila terjual)</p>
            {lines.map((l) => (
              <div key={l.productId} className="flex items-center gap-3 text-sm">
                <span className="flex-1">{l.sku} · {l.name} <span className="text-slate-500">× {l.qty}</span></span>
                <input type="number" min={0} className={`${inputCls.replace('w-full', '')} w-40`} value={costs[l.productId] ?? ''} onChange={(e) => setCosts({ ...costs, [l.productId]: e.target.value })} placeholder="harga / unit" />
              </div>
            ))}
          </div>
        )}
        <div><label className={labelCls}>Catatan</label><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="flex justify-end gap-2">
          <button className={btnSecondary} onClick={onClose}>Batal</button>
          <button className={btnPrimary} disabled={saving || !supplierId || !lines.length || missing} onClick={submit}>{saving ? 'Menyimpan...' : 'Simpan & Tambah Stok'}</button>
        </div>
      </div>
    </Modal>
  );
};

const ReturnModal: React.FC<{ lot: Lot; onClose: () => void; onSaved: () => void }> = ({ lot, onClose, onSaved }) => {
  const [qty, setQty] = useState(String(lot.qtyOpen));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true); setError(null);
    try { await api.post(`/consignment/lots/${lot.id}/return`, { qty: Number(qty), note: note || null }); onSaved(); }
    catch (e) { setError((e as ApiError).message); } finally { setSaving(false); }
  };
  return (
    <Modal title={`Retur ke ${lot.supplier}`} onClose={onClose}>
      <div className="space-y-3">
        <ErrorBox message={error} onClose={() => setError(null)} />
        <p className="text-sm">{lot.lotNo} · {lot.product} — sisa titipan <b>{lot.qtyOpen}</b> unit. Barang diambil dari stok lokasi Anda.</p>
        <div><label className={labelCls}>Jumlah diretur</label><input type="number" min={1} max={lot.qtyOpen} className={inputCls} value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <div><label className={labelCls}>Catatan (mis. diambil sales pemasok, no. tanda terima)</label><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="flex justify-end gap-2"><button className={btnSecondary} onClick={onClose}>Batal</button><button className={btnPrimary} disabled={saving || !(Number(qty) > 0)} onClick={submit}>Simpan Retur</button></div>
      </div>
    </Modal>
  );
};

const BillingPanel: React.FC = () => {
  const [rows, setRows] = useState<Unbilled[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [billing, setBilling] = useState<Unbilled | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const load = () => api.get<{ suppliers: Unbilled[] }>('/consignment/unbilled').then((r) => setRows(r.suppliers)).catch((e) => setError((e as ApiError).message));
  useEffect(() => { load(); }, []);
  return (
    <div className="space-y-3">
      <ErrorBox message={error} onClose={() => setError(null)} />
      {done && <Card className="p-3 text-sm text-green-800 bg-green-50 border-green-200">{done}</Card>}
      <Card className="overflow-x-auto">
        {!rows ? <Spinner /> : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/40 text-xs uppercase text-slate-500"><tr>
              <th className="px-3 py-2 text-left">Pemasok</th><th className="px-3 py-2 text-right">Unit terjual</th><th className="px-3 py-2 text-right">Nilai (harga titip)</th>
              <th className="px-3 py-2 text-left">Periode</th><th className="px-3 py-2" /></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {rows.map((r) => (
                <tr key={r.supplierId}>
                  <td className="px-3 py-2">{r.name}<p className="text-xs text-slate-500">{r.code}</p></td>
                  <td className="px-3 py-2 text-right">{r.units}</td><td className="px-3 py-2 text-right font-semibold">{formatMoney(r.amount)}</td>
                  <td className="px-3 py-2 text-xs">{d(r.firstAt)} – {d(r.lastAt)}</td>
                  <td className="px-3 py-2 text-right"><button className={btnPrimary} onClick={() => setBilling(r)}><FileText className="w-4 h-4" />Buat faktur</button></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-500">Tidak ada titipan terjual yang belum ditagihkan.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>
      <p className="text-xs text-slate-500">Faktur dibuat dari laporan penjualan yang dikirim pemasok (atau dari daftar ini). Setelah dibuat, faktur muncul di menu Hutang Pemasok dan dibayar seperti biasa.</p>
      {billing && <BillModal row={billing} onClose={() => setBilling(null)} onSaved={(m) => { setBilling(null); setDone(m); load(); }} />}
    </div>
  );
};

const BillModal: React.FC<{ row: Unbilled; onClose: () => void; onSaved: (msg: string) => void }> = ({ row, onClose, onSaved }) => {
  const [f, setF] = useState({ supplierInvoiceNo: '', invoiceDate: today(), upTo: today(), tax: '0' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      const r = await api.post<{ invoice: { invoiceNo: string }; units: number; amount: number }>('/consignment/settle', { supplierId: row.supplierId, supplierInvoiceNo: f.supplierInvoiceNo, invoiceDate: f.invoiceDate, upTo: f.upTo, tax: Number(f.tax) || 0 });
      onSaved(`Faktur ${r.invoice.invoiceNo} dibuat: ${r.units} unit, ${formatMoney(r.amount)}. Bayar lewat menu Hutang Pemasok.`);
    } catch (e) { setError((e as ApiError).message); } finally { setSaving(false); }
  };
  return (
    <Modal title={`Tagihan konsinyasi — ${row.name}`} onClose={onClose}>
      <div className="space-y-3">
        <ErrorBox message={error} onClose={() => setError(null)} />
        <p className="text-sm">Belum ditagih: <b>{row.units} unit · {formatMoney(row.amount)}</b>. Hanya penjualan sampai tanggal "s.d." yang masuk faktur.</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className={labelCls}>No. faktur / nota pemasok</label><input className={inputCls} value={f.supplierInvoiceNo} onChange={set('supplierInvoiceNo')} /></div>
          <div><label className={labelCls}>Tanggal faktur</label><input type="date" max={today()} className={inputCls} value={f.invoiceDate} onChange={set('invoiceDate')} /></div>
          <div><label className={labelCls}>Penjualan s.d.</label><input type="date" max={today()} className={inputCls} value={f.upTo} onChange={set('upTo')} /></div>
          <div><label className={labelCls}>PPN masukan (bila ada)</label><input type="number" min={0} className={inputCls} value={f.tax} onChange={set('tax')} /></div>
        </div>
        <div className="flex justify-end gap-2"><button className={btnSecondary} onClick={onClose}>Batal</button><button className={btnPrimary} disabled={saving || f.supplierInvoiceNo.trim().length < 2} onClick={submit}>Buat Faktur</button></div>
      </div>
    </Modal>
  );
};
