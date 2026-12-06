import React, { useEffect, useState } from 'react';
import { Ban, Banknote, CheckCircle2, ClipboardList, FileCheck2, PackageCheck, Paperclip, Plus, Printer, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { printDocument } from '../../lib/print';
import { Card, ErrorBox, Modal, PageHeader, Spinner, inputCls, labelCls, btnPrimary, btnSecondary } from '../superadmin/ui';
import { Chip, Empty, Flash, Pill, Th, errMsg, money, tbody, thead, today, useLoad } from '../common/kit';
import { LinesEditor, Line } from '../inventory/LinesEditor';

export interface POItem { productId: string; sku: string; name: string; qty: number; qtyReceived: number; unitCost: number }
interface Approval { decision: string; note: string | null; at: string; name: string }
export interface PO {
  id: string; poNo: string; supplierId: string; supplier: string; supplierCode: string; branch: string; branchId: string; currency: string; status: string; expectedDate: string | null;
  subtotal: number; requiredApprovals: number; note: string | null; decisionNote: string | null; creator: string; createdBy: string; createdAt: string; items: POItem[]; approvals: Approval[];
}
export interface SPB {
  id: string; spbNo: string; supplier: string; supplierCode: string; branch: string; currency: string; amount: number; method: 'transfer' | 'cash'; status: string; requiredApprovals: number;
  note: string | null; decisionNote: string | null; bankName: string | null; accountNo: string | null; accountName: string | null; creator: string; createdAt: string; paidAt: string | null; paidRef: string | null;
  items: { invoiceId: string; invoiceNo: string; supplierInvoiceNo: string; dueDate: string; amount: number; total: number; matchStatus: string | null; matchNote: string | null; hasAttachment: boolean }[];
  approvals: Approval[];
}
export const PO_STATUS: Record<string, [string, string]> = {
  submitted: ['Menunggu persetujuan', 'amber'], approved: ['Disetujui', 'blue'], partially_received: ['Diterima sebagian', 'purple'], received: ['Diterima lengkap', 'green'],
  rejected: ['Ditolak', 'red'], cancelled: ['Dibatalkan', 'slate'], closed: ['Ditutup', 'slate'],
};
export const SPB_STATUS: Record<string, [string, string]> = {
  submitted: ['Menunggu persetujuan BM', 'amber'], approved: ['Disetujui — siap dibayar', 'blue'], paid: ['Dibayar', 'green'], rejected: ['Ditolak', 'red'], cancelled: ['Dibatalkan', 'slate'],
};
const MATCH: Record<string, [string, string]> = { matched: ['Cocok PO', 'green'], variance: ['Selisih PO', 'red'], no_po: ['Tanpa PO', 'slate'] };
const apprText = (n: number) => (n === 0 ? 'otomatis (≤ batas)' : n === 1 ? '1 persetujuan BM' : `${n} persetujuan BM`);
const trail = (list: Approval[]) => list.map((a) => `${a.decision === 'approve' ? '✓' : '✗'} ${a.name}`).join(', ');

// ===========================================================================
// PURCHASE ORDER (Gudang Pusat, System Admin, Business Manager)
// ===========================================================================
export const PurchaseOrdersPage: React.FC<{ canCreate: boolean; canReceive: boolean; canDecide: boolean }> = ({ canCreate, canReceive, canDecide }) => {
  const [status, setStatus] = useState('open');
  const { data, error, setError, reload } = useLoad<{ purchaseOrders: PO[] }>(`/purchase-orders?status=${status}`);
  const [creating, setCreating] = useState(false);
  const [receiving, setReceiving] = useState<PO | null>(null);
  const [deciding, setDeciding] = useState<PO | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const act = async (po: PO, kind: 'cancel' | 'close') => {
    const reason = window.prompt(kind === 'cancel' ? `Alasan membatalkan ${po.poNo}?` : `Alasan menutup sisa ${po.poNo}?`); if (!reason) return;
    try { await api.post(`/purchase-orders/${po.id}/${kind}`, { reason }); setFlash(`${po.poNo} ${kind === 'cancel' ? 'dibatalkan' : 'ditutup'}.`); reload(); } catch (e) { setError(errMsg(e)); }
  };
  return (
    <div className="space-y-4">
      <PageHeader icon={<ClipboardList className="w-6 h-6" />} title="Purchase Order"
        subtitle="Pesanan resmi ke pemasok. Di atas batas Parameter Bisnis wajib disetujui Business Manager; barang hanya diterima atas PO yang disetujui, dengan harga PO."
        actions={canCreate ? <button className={btnPrimary} onClick={() => setCreating(true)}><Plus className="w-4 h-4" />Buat PO</button> : undefined} />
      <Flash msg={flash} onClose={() => setFlash(null)} />
      <ErrorBox message={error} onClose={() => setError(null)} />
      <Card className="p-4 flex flex-wrap gap-2">{[['open', 'Berjalan'], ['submitted', 'Menunggu persetujuan'], ['received', 'Diterima lengkap'], ['closed', 'Ditutup'], ['', 'Semua']].map(([k, v]) => <Chip key={k} on={status === k} onClick={() => setStatus(k)}>{v}</Chip>)}</Card>
      <Card className="overflow-x-auto">{!data ? <Spinner /> : (
        <table className="w-full text-sm">
          <thead className={thead}><tr><Th>PO</Th><Th>Pemasok</Th><Th>Barang (diterima / dipesan)</Th><Th right>Nilai</Th><Th>Status</Th><Th /></tr></thead>
          <tbody className={tbody}>
            {data.purchaseOrders.length === 0 && <Empty cols={6}>Tidak ada PO.</Empty>}
            {data.purchaseOrders.map((po) => (
              <tr key={po.id}>
                <td className="px-4 py-3 font-mono text-xs">{po.poNo}<span className="block font-sans text-slate-500">{po.branch} · {po.creator}</span></td>
                <td className="px-4 py-3">{po.supplier}<span className="block text-xs text-slate-500">{po.expectedDate ? `kirim ${po.expectedDate}` : po.supplierCode}</span></td>
                <td className="px-4 py-3 text-xs">{po.items.map((i) => <div key={i.productId}>{i.name} <span className="text-slate-500">{i.qtyReceived}/{i.qty}</span></div>)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">{money(po.subtotal)}<span className="block text-xs text-slate-500">{apprText(po.requiredApprovals)}</span></td>
                <td className="px-4 py-3"><Pill map={PO_STATUS} s={po.status} />{po.approvals.length > 0 && <span className="block text-xs text-slate-500 mt-1">{trail(po.approvals)}</span>}{po.decisionNote && <span className="block text-xs text-slate-500">{po.decisionNote}</span>}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                  {canDecide && po.status === 'submitted' && <button className={`${btnPrimary} inline-flex`} onClick={() => setDeciding(po)}><FileCheck2 className="w-4 h-4" />Putuskan</button>}
                  {canReceive && ['approved', 'partially_received'].includes(po.status) && <button className={`${btnPrimary} inline-flex`} onClick={() => setReceiving(po)}><PackageCheck className="w-4 h-4" />Terima barang</button>}
                  <button className={`${btnSecondary} inline-flex`} onClick={() => printDocument('po', po.id).catch((e) => setError(errMsg(e)))} title="Cetak / PDF"><Printer className="w-4 h-4" /></button>
                  {['submitted', 'approved'].includes(po.status) && (canCreate || canDecide) && <button className="text-xs text-red-600 hover:underline" onClick={() => act(po, 'cancel')}>Batal</button>}
                  {po.status === 'partially_received' && (canReceive || canDecide) && <button className="text-xs text-slate-600 hover:underline" onClick={() => act(po, 'close')}>Tutup sisa</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>)}
      </Card>
      {creating && <POCreateModal onClose={() => setCreating(false)} onDone={(m) => { setCreating(false); setFlash(m); reload(); }} />}
      {receiving && <ReceivePOModal po={receiving} onClose={() => setReceiving(null)} onDone={(m) => { setReceiving(null); setFlash(m); reload(); }} />}
      {deciding && <DecideModal docType="po" id={deciding.id} title={`${deciding.poNo} · ${deciding.supplier}`} amount={deciding.subtotal}
        detail={<ul className="text-sm list-disc pl-5">{deciding.items.map((i) => <li key={i.productId}>{i.name} × {i.qty} @ {money(i.unitCost)}</li>)}</ul>}
        onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); setFlash(m); reload(); }} />}
    </div>
  );
};

const POCreateModal: React.FC<{ onClose: () => void; onDone: (m: string) => void }> = ({ onClose, onDone }) => {
  const { data: sup } = useLoad<{ suppliers: { id: string; code: string; name: string }[] }>('/suppliers');
  const [supplierId, setSupplierId] = useState('');
  const [expectedDate, setExpected] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const total = lines.reduce((t, l) => t + l.qty * (Number(costs[l.productId]) || 0), 0);
  const missing = lines.some((l) => !(Number(costs[l.productId]) > 0));
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      const r = await api.post<{ purchaseOrder: PO }>('/purchase-orders', { supplierId, expectedDate: expectedDate || null, note: note || null, items: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitCost: Number(costs[l.productId]) })) });
      onDone(`${r.purchaseOrder.poNo} dibuat — ${r.purchaseOrder.status === 'approved' ? 'disetujui otomatis (tidak melebihi batas), siap dikirim ke pemasok' : 'menunggu persetujuan Business Manager'}.`);
    } catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  };
  return (
    <Modal title="Buat Purchase Order" onClose={onClose} wide>
      <div className="space-y-4">
        <ErrorBox message={error} onClose={() => setError(null)} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className={labelCls}>Pemasok (aktif)</label><select className={inputCls} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">{sup ? '— pilih pemasok —' : 'Memuat...'}</option>{sup?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></div>
          <div><label className={labelCls}>Tanggal kirim diharapkan</label><input type="date" min={today()} className={inputCls} value={expectedDate} onChange={(e) => setExpected(e.target.value)} /></div>
        </div>
        <LinesEditor lines={lines} onChange={setLines} qtyLabel="Jumlah dipesan" />
        {lines.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2">
            <p className="text-sm font-semibold">Harga beli per unit (sesuai penawaran pemasok)</p>
            {lines.map((l) => (
              <div key={l.productId} className="flex items-center gap-3 text-sm"><span className="flex-1">{l.sku} · {l.name} <span className="text-slate-500">× {l.qty}</span></span>
                <input type="number" min={0} className={`${inputCls.replace('w-full', '')} w-40`} value={costs[l.productId] ?? ''} onChange={(e) => setCosts({ ...costs, [l.productId]: e.target.value })} placeholder="harga / unit" /></div>
            ))}
            <p className="text-sm">Total PO: <b>{money(total)}</b></p>
          </div>
        )}
        <div><label className={labelCls}>Catatan untuk pemasok / persetujuan</label><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="flex justify-end gap-2"><button className={btnSecondary} onClick={onClose}>Batal</button>
          <button className={btnPrimary} disabled={saving || !supplierId || !lines.length || missing} onClick={submit}>{saving ? 'Menyimpan...' : 'Simpan PO'}</button></div>
      </div>
    </Modal>
  );
};

const ReceivePOModal: React.FC<{ po: PO; onClose: () => void; onDone: (m: string) => void }> = ({ po, onClose, onDone }) => {
  const open = po.items.filter((i) => i.qty > i.qtyReceived);
  const [qty, setQty] = useState<Record<string, string>>(Object.fromEntries(open.map((i) => [i.productId, String(i.qty - i.qtyReceived)])));
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true); setError(null);
    try {
      const items = open.map((i) => ({ productId: i.productId, qty: Number(qty[i.productId]) || 0 })).filter((i) => i.qty > 0);
      const r = await api.post<{ receipt: { grNo: string; id: string } }>('/inventory/receipts', { purchaseOrderId: po.id, supplierRef: ref || null, note: note || null, items });
      printDocument('grn', r.receipt.id).catch(() => undefined);
      onDone(`${r.receipt.grNo} dicatat atas ${po.poNo}. Bukti Penerimaan Barang dibuka untuk dicetak / disimpan PDF.`);
    } catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  };
  return (
    <Modal title={`Terima barang · ${po.poNo}`} onClose={onClose} wide>
      <div className="space-y-3">
        <ErrorBox message={error} onClose={() => setError(null)} />
        <p className="text-sm text-slate-600 dark:text-slate-300">{po.supplier}. Isi jumlah yang benar-benar diterima (maksimal sisa PO). Harga mengikuti PO.</p>
        <table className="w-full text-sm"><thead className={thead}><tr><Th>Barang</Th><Th right>Dipesan</Th><Th right>Sudah diterima</Th><Th right>Diterima sekarang</Th></tr></thead>
          <tbody className={tbody}>{open.map((i) => <tr key={i.productId}><td className="px-4 py-2">{i.sku} · {i.name}</td><td className="px-4 py-2 text-right">{i.qty}</td><td className="px-4 py-2 text-right">{i.qtyReceived}</td>
            <td className="px-4 py-2 text-right"><input type="number" min={0} max={i.qty - i.qtyReceived} className={`${inputCls.replace('w-full', '')} w-24 text-right`} value={qty[i.productId] ?? ''} onChange={(e) => setQty({ ...qty, [i.productId]: e.target.value })} /></td></tr>)}</tbody></table>
        <div className="grid grid-cols-2 gap-3"><div><label className={labelCls}>No. surat jalan pemasok</label><input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} /></div>
          <div><label className={labelCls}>Catatan (kondisi barang, dll.)</label><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></div></div>
        <div className="flex justify-end gap-2"><button className={btnSecondary} onClick={onClose}>Batal</button><button className={btnPrimary} disabled={saving} onClick={submit}>{saving ? 'Menyimpan...' : 'Simpan & Tambah Stok'}</button></div>
      </div>
    </Modal>
  );
};

/** Keputusan Business Manager atas PO / SPB. */
const DecideModal: React.FC<{ docType: 'po' | 'spb'; id: string; title: string; amount: number; detail: React.ReactNode; onClose: () => void; onDone: (m: string) => void }> = ({ docType, id, title, amount, detail, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const go = async (decision: 'approve' | 'reject') => {
    setError(null);
    try {
      const r = await api.post<{ status: string; approvals: number; required: number }>(`/approvals/${docType}/${id}`, { decision, note: note || null });
      onDone(r.status === 'approved' ? `${title}: disetujui.` : r.status === 'rejected' ? `${title}: ditolak.` : `${title}: persetujuan ${r.approvals}/${r.required} — menunggu Business Manager lain.`);
    } catch (e) { setError(errMsg(e)); }
  };
  return (
    <Modal title={`Persetujuan ${docType === 'po' ? 'Purchase Order' : 'Surat Perintah Bayar'}`} onClose={onClose}>
      <div className="space-y-3">
        <ErrorBox message={error} onClose={() => setError(null)} />
        <p className="font-semibold">{title}</p><p className="text-2xl font-bold">{money(amount)}</p>{detail}
        <div><label className={labelCls}>Catatan (wajib bila menolak)</label><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="flex justify-end gap-2"><button className={`${btnSecondary} text-red-600`} onClick={() => go('reject')}><XCircle className="w-4 h-4" />Tolak</button><button className={btnPrimary} onClick={() => go('approve')}><CheckCircle2 className="w-4 h-4" />Setujui</button></div>
      </div>
    </Modal>
  );
};

// ===========================================================================
// SURAT PERINTAH BAYAR (Bookkeeping; dipakai di modul Hutang Pemasok)
// ===========================================================================
export const PaymentOrdersPanel: React.FC<{ country: string; onFlash: (m: string) => void; readOnly?: boolean }> = ({ country, onFlash, readOnly }) => {
  const [status, setStatus] = useState('open');
  const { data, error, setError, reload } = useLoad<{ paymentOrders: SPB[] }>(`/payment-orders?country=${country}&status=${status}`);
  const [paying, setPaying] = useState<SPB | null>(null);
  const [ref, setRef] = useState('');
  const cancel = async (s: SPB) => { const reason = window.prompt(`Alasan membatalkan ${s.spbNo}?`); if (!reason) return; try { await api.post(`/payment-orders/${s.id}/cancel`, { reason }); onFlash(`${s.spbNo} dibatalkan.`); reload(); } catch (e) { setError(errMsg(e)); } };
  const pay = async () => {
    try {
      const r = await api.post<{ payments: { id: string }[] }>(`/payment-orders/${paying!.id}/pay`, { bankRef: ref });
      // Bukti Pembayaran Pemasok dibuka otomatis (sama seperti pembayaran tunai di Kasir) untuk disimpan PDF / dikirim ke pemasok
      r.payments?.forEach((p) => printDocument('ap_payment', p.id).catch(() => undefined));
      onFlash(`${paying!.spbNo} dibayar (ref ${ref}). Bukti Pembayaran Pemasok dibuka untuk dicetak / disimpan PDF.`); setPaying(null); setRef(''); reload();
    } catch (e) { setError(errMsg(e)); }
  };
  return (
    <>
      <ErrorBox message={error} onClose={() => setError(null)} />
      <Card className="p-4 flex flex-wrap gap-2">{[['open', 'Berjalan'], ['submitted', 'Menunggu BM'], ['approved', 'Siap dibayar'], ['paid', 'Dibayar'], ['', 'Semua']].map(([k, v]) => <Chip key={k} on={status === k} onClick={() => setStatus(k)}>{v}</Chip>)}</Card>
      <Card className="overflow-x-auto">{!data ? <Spinner /> : <SpbTable rows={data.paymentOrders} country={country} onPrint={(s) => printDocument('spb', s.id).catch((e) => setError(errMsg(e)))}
        actions={(s) => readOnly ? null : <>
          {s.status === 'approved' && s.method === 'transfer' && <button className={`${btnPrimary} inline-flex`} onClick={() => { setPaying(s); setRef(''); }}><Banknote className="w-4 h-4" />Transfer</button>}
          {s.status === 'approved' && s.method === 'cash' && <span className="text-xs text-slate-500">dibayar Kasir</span>}
          {['submitted', 'approved'].includes(s.status) && <button className="ml-2 text-xs text-red-600 hover:underline inline-flex items-center gap-1" onClick={() => cancel(s)}><Ban className="w-3 h-3" />Batal</button>}
        </>} />}
      </Card>
      {paying && (
        <Modal title={`Transfer ${paying.spbNo}`} onClose={() => setPaying(null)}>
          <div className="space-y-3 text-sm"><ErrorBox message={error} onClose={() => setError(null)} />
            <p>{paying.supplier} · {paying.bankName} {paying.accountNo} a.n. {paying.accountName}</p><p className="text-2xl font-bold">{money(paying.amount, country)}</p>
            <div><label className={labelCls}>No. referensi transfer bank</label><input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} /></div>
            <div className="flex justify-end"><button className={btnPrimary} disabled={ref.trim().length < 3} onClick={pay}>Konfirmasi sudah ditransfer</button></div></div>
        </Modal>
      )}
    </>
  );
};

export const SpbTable: React.FC<{ rows: SPB[]; country?: string; onPrint: (s: SPB) => void; actions?: (s: SPB) => React.ReactNode }> = ({ rows, country = 'ID', onPrint, actions }) => (
  <table className="w-full text-sm">
    <thead className={thead}><tr><Th>SPB</Th><Th>Pemasok</Th><Th>Faktur</Th><Th right>Jumlah</Th><Th>Status</Th><Th /></tr></thead>
    <tbody className={tbody}>
      {rows.length === 0 && <Empty cols={6}>Tidak ada Surat Perintah Bayar.</Empty>}
      {rows.map((s) => (
        <tr key={s.id}>
          <td className="px-4 py-3 font-mono text-xs">{s.spbNo}<span className="block font-sans text-slate-500">{s.method === 'cash' ? 'Tunai (kasir)' : 'Transfer'} · {s.creator}</span></td>
          <td className="px-4 py-3">{s.supplier}<span className="block text-xs text-slate-500">{s.method === 'transfer' ? `${s.bankName ?? '-'} ${s.accountNo ?? ''}` : s.branch}</span></td>
          <td className="px-4 py-3 text-xs">{s.items.map((i) => <div key={i.invoiceId}>{i.invoiceNo} · {money(i.amount, country)} {i.matchStatus && <Pill map={MATCH} s={i.matchStatus} />}{i.hasAttachment && <a className="ml-1 text-masri-primary inline-flex items-center" href={`/api/payables/invoices/${i.invoiceId}/attachment`} target="_blank" rel="noreferrer"><Paperclip className="w-3 h-3" />scan</a>}</div>)}
            {s.note && <span className="block text-slate-500 italic">{s.note}</span>}</td>
          <td className="px-4 py-3 text-right whitespace-nowrap font-semibold">{money(s.amount, country)}<span className="block text-xs font-normal text-slate-500">{apprText(s.requiredApprovals)}</span></td>
          <td className="px-4 py-3"><Pill map={SPB_STATUS} s={s.status} />{s.approvals.length > 0 && <span className="block text-xs text-slate-500 mt-1">{trail(s.approvals)}</span>}{s.paidRef && <span className="block text-xs text-slate-500">ref {s.paidRef}</span>}</td>
          <td className="px-4 py-3 text-right whitespace-nowrap">{actions?.(s)}<button className={`${btnSecondary} inline-flex ml-1`} onClick={() => onPrint(s)} title="Cetak SPB"><Printer className="w-4 h-4" /></button></td>
        </tr>
      ))}
    </tbody>
  </table>
);

/** Buat SPB dari faktur yang belum lunas (satu pemasok, satu kantor). */
export const CreateSpbModal: React.FC<{ invoices: { id: string; invoiceNo: string; supplierInvoiceNo: string; supplierId: string; supplier: string; branchName: string; dueDate: string; remaining: number; available?: number; matchStatus?: string | null; matchNote?: string | null }[]; first: string; country: string; onClose: () => void; onDone: (m: string) => void }> = ({ invoices, first, country, onClose, onDone }) => {
  const head = invoices.find((i) => i.id === first)!;
  const avail = (i: { remaining: number; available?: number }) => i.available ?? i.remaining;
  const same = invoices.filter((i) => i.supplierId === head.supplierId && i.branchName === head.branchName && avail(i) > 0);
  const [sel, setSel] = useState<Record<string, string>>({ [head.id]: String(avail(head)) });
  const [method, setMethod] = useState<'transfer' | 'cash'>('transfer');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const total = (Object.values(sel) as string[]).reduce((t: number, v) => t + (Number(v) || 0), 0);
  const variance = same.some((i) => sel[i.id] && i.matchStatus === 'variance');
  const submit = async () => {
    setError(null);
    try {
      const r = await api.post<{ paymentOrder: SPB }>('/payment-orders', { method, note: note || null, items: Object.entries(sel).filter(([, v]) => Number(v) > 0).map(([invoiceId, v]) => ({ invoiceId, amount: Number(v) })) });
      onDone(`${r.paymentOrder.spbNo} dibuat — ${r.paymentOrder.status === 'approved' ? (method === 'cash' ? 'disetujui otomatis, dibayarkan Kasir' : 'disetujui otomatis, siap ditransfer') : `menunggu ${apprText(r.paymentOrder.requiredApprovals)}`}.`);
    } catch (e) { setError(errMsg(e)); }
  };
  return (
    <Modal title={`Surat Perintah Bayar · ${head.supplier}`} onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        <ErrorBox message={error} onClose={() => setError(null)} />
        <p className="text-slate-600 dark:text-slate-300">Pilih faktur yang dibayar. Di atas batas Parameter Bisnis, SPB wajib disetujui Business Manager sebelum dibayar.</p>
        <table className="w-full"><thead className={thead}><tr><Th /><Th>Faktur</Th><Th>Jatuh tempo</Th><Th right>Sisa</Th><Th right>Dibayar</Th></tr></thead>
          <tbody className={tbody}>{same.map((i) => (
            <tr key={i.id}><td className="px-4 py-2"><input type="checkbox" checked={i.id in sel} onChange={(e) => { const n = { ...sel }; if (e.target.checked) n[i.id] = String(avail(i)); else delete n[i.id]; setSel(n); }} /></td>
              <td className="px-4 py-2">{i.invoiceNo}<span className="block text-xs text-slate-500">{i.supplierInvoiceNo}{i.matchStatus === 'variance' ? ` · ${i.matchNote}` : ''}</span></td><td className="px-4 py-2">{i.dueDate}</td>
              <td className="px-4 py-2 text-right">{money(avail(i), country)}</td>
              <td className="px-4 py-2 text-right">{i.id in sel && <input type="number" min={1} max={avail(i)} className={`${inputCls.replace('w-full', '')} w-36 text-right`} value={sel[i.id]} onChange={(e) => setSel({ ...sel, [i.id]: e.target.value })} />}</td></tr>))}</tbody></table>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={labelCls}>Cara bayar</label><select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as 'transfer' | 'cash')}><option value="transfer">Transfer bank (Bookkeeping)</option><option value="cash">Tunai (Kasir kantor ini)</option></select></div>
          <div><label className={labelCls}>Catatan{variance ? ' (wajib: ada faktur selisih PO)' : ''}</label><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
        <div className="flex justify-between items-center"><p>Total: <b className="text-lg">{money(total, country)}</b></p><div className="flex gap-2"><button className={btnSecondary} onClick={onClose}>Batal</button><button className={btnPrimary} disabled={total <= 0} onClick={submit}>Ajukan SPB</button></div></div>
      </div>
    </Modal>
  );
};

// ===========================================================================
// PERSETUJUAN BUSINESS MANAGER
// ===========================================================================
export const ProcurementApprovals: React.FC = () => {
  const pos = useLoad<{ purchaseOrders: PO[] }>('/purchase-orders?status=submitted');
  const spbs = useLoad<{ paymentOrders: SPB[] }>('/payment-orders?status=submitted');
  const [deciding, setDeciding] = useState<{ type: 'po'; doc: PO } | { type: 'spb'; doc: SPB } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const reload = () => { pos.reload(); spbs.reload(); };
  useEffect(() => { /* muat ulang saat dibuka */ }, []);
  return (
    <div className="space-y-4">
      <PageHeader icon={<FileCheck2 className="w-6 h-6" />} title="Persetujuan PO & Pembayaran" subtitle="Purchase Order dan Surat Perintah Bayar di atas batas Parameter Bisnis. Pembuat dokumen tidak bisa menyetujui dokumennya sendiri." />
      <Flash msg={flash} onClose={() => setFlash(null)} />
      <ErrorBox message={pos.error ?? spbs.error} onClose={() => { pos.setError(null); spbs.setError(null); }} />
      <Card className="overflow-x-auto"><p className="px-4 pt-4 font-semibold">Surat Perintah Bayar</p>
        {!spbs.data ? <Spinner /> : <SpbTable rows={spbs.data.paymentOrders} onPrint={(s) => printDocument('spb', s.id)} actions={(s) => <button className={`${btnPrimary} inline-flex`} onClick={() => setDeciding({ type: 'spb', doc: s })}><FileCheck2 className="w-4 h-4" />Putuskan</button>} />}
      </Card>
      <Card className="overflow-x-auto"><p className="px-4 pt-4 font-semibold">Purchase Order</p>
        {!pos.data ? <Spinner /> : (
          <table className="w-full text-sm"><thead className={thead}><tr><Th>PO</Th><Th>Pemasok</Th><Th>Barang</Th><Th right>Nilai</Th><Th /></tr></thead>
            <tbody className={tbody}>
              {pos.data.purchaseOrders.length === 0 && <Empty cols={5}>Tidak ada PO yang menunggu.</Empty>}
              {pos.data.purchaseOrders.map((po) => <tr key={po.id}><td className="px-4 py-3 font-mono text-xs">{po.poNo}<span className="block font-sans text-slate-500">{po.creator}</span></td><td className="px-4 py-3">{po.supplier}</td>
                <td className="px-4 py-3 text-xs">{po.items.map((i) => <div key={i.productId}>{i.name} × {i.qty} @ {money(i.unitCost)}</div>)}</td><td className="px-4 py-3 text-right font-semibold">{money(po.subtotal)}<span className="block text-xs font-normal text-slate-500">{trail(po.approvals) || apprText(po.requiredApprovals)}</span></td>
                <td className="px-4 py-3 text-right whitespace-nowrap"><button className={`${btnPrimary} inline-flex`} onClick={() => setDeciding({ type: 'po', doc: po })}><FileCheck2 className="w-4 h-4" />Putuskan</button><button className={`${btnSecondary} inline-flex ml-1`} onClick={() => printDocument('po', po.id)}><Printer className="w-4 h-4" /></button></td></tr>)}
            </tbody></table>)}
      </Card>
      {deciding?.type === 'po' && <DecideModal docType="po" id={deciding.doc.id} title={`${deciding.doc.poNo} · ${deciding.doc.supplier}`} amount={deciding.doc.subtotal}
        detail={<ul className="text-sm list-disc pl-5">{deciding.doc.items.map((i) => <li key={i.productId}>{i.name} × {i.qty} @ {money(i.unitCost)}</li>)}</ul>} onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); setFlash(m); reload(); }} />}
      {deciding?.type === 'spb' && <DecideModal docType="spb" id={deciding.doc.id} title={`${deciding.doc.spbNo} · ${deciding.doc.supplier}`} amount={deciding.doc.amount}
        detail={<div className="text-sm space-y-1">{deciding.doc.items.map((i) => <p key={i.invoiceId}>{i.invoiceNo} / {i.supplierInvoiceNo} · {money(i.amount)} {i.matchStatus && <Pill map={MATCH} s={i.matchStatus} />}{i.matchStatus === 'variance' && <span className="block text-xs text-red-700">{i.matchNote}</span>}{i.hasAttachment && <a className="ml-1 text-masri-primary underline text-xs" href={`/api/payables/invoices/${i.invoiceId}/attachment`} target="_blank" rel="noreferrer">lihat scan faktur</a>}</p>)}
          {deciding.doc.note && <p className="italic text-slate-600">Catatan Bookkeeping: {deciding.doc.note}</p>}<p className="text-slate-500">{deciding.doc.method === 'cash' ? 'Dibayar tunai oleh Kasir' : `Transfer ke ${deciding.doc.bankName} ${deciding.doc.accountNo} a.n. ${deciding.doc.accountName}`}</p></div>}
        onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); setFlash(m); reload(); }} />}
    </div>
  );
};

/** Kasir: SPB tunai yang sudah disetujui, dibayar dari kas shift. */
export const CashierSpbSection: React.FC<{ onError: (m: string) => void }> = ({ onError }) => {
  const { data, reload } = useLoad<{ paymentOrders: SPB[] }>('/payment-orders');
  const [paying, setPaying] = useState<SPB | null>(null);
  const pay = async () => {
    try { const r = await api.post<{ payments: { id: string }[] }>(`/payment-orders/${paying!.id}/pay`, {}); r.payments.forEach((p) => printDocument('ap_payment', p.id).catch(() => undefined)); setPaying(null); reload(); }
    catch (e) { onError(errMsg(e)); }
  };
  return (
    <Card className="overflow-x-auto">
      <p className="px-4 pt-4 text-xs font-bold uppercase text-slate-500">Surat Perintah Bayar pemasok (tunai) disetujui</p>
      {!data ? <Spinner /> : <SpbTable rows={data.paymentOrders} onPrint={(s) => printDocument('spb', s.id)} actions={(s) => <button className={`${btnPrimary} inline-flex`} onClick={() => setPaying(s)}>Bayarkan</button>} />}
      {paying && (
        <Modal title={`Bayar ${paying.spbNo}`} onClose={() => setPaying(null)}>
          <div className="space-y-3 text-sm"><p>{paying.supplier}</p><p className="text-2xl font-bold">{money(paying.amount)}</p>
            <p className="text-slate-500">Tunai dari kas shift Anda. Minta penerima (pemasok) menandatangani Bukti Pembayaran yang dicetak otomatis.</p>
            <div className="flex justify-end"><button className={btnPrimary} onClick={pay}>Konfirmasi Dibayar</button></div></div>
        </Modal>
      )}
    </Card>
  );
};
