import React, { useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, PackageSearch, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { Card, ErrorBox, PageHeader, Spinner, btnSecondary } from '../superadmin/ui';

interface QProduct { productId: string; sku: string; name: string; paidUnits: number; unpaidUnits: number; orders: number; oldestPaidAt: string | null; earliestEta: string | null; availableNow: number }
interface QOrder { orderId: string; orderNo: string; status: string; paidAt: string | null; createdAt: string; eta: string | null; customer: string; phone: string; branch: string; mode: string; sku: string; name: string; qty: number; backorder: number; late: boolean }
const dt = (v: string | null) => (v ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' }).format(new Date(v.length === 10 ? `${v}T00:00:00+07:00` : v)) : '—');
const MODE: Record<string, string> = { internal: 'Armada', partner: 'Kurir', pickup: 'Ambil sendiri' };
void formatMoney;

/** Antrean pre-order: barang yang harus diadakan + order yang menunggu stok (FIFO menurut waktu bayar). */
export const PreorderQueue: React.FC<{ canRun: boolean }> = ({ canRun }) => {
  const [d, setD] = useState<{ products: QProduct[]; orders: QOrder[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.get<{ products: QProduct[]; orders: QOrder[] }>('/preorders').then(setD).catch((e) => setError((e as ApiError).message));
  useEffect(() => { load(); }, []);
  const run = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api.post<{ ready: number; partial: number }>('/preorders/allocate');
      setMsg(r.ready || r.partial ? `${r.ready} order siap dikirim${r.partial ? `, ${r.partial} baru sebagian` : ''}.` : 'Belum ada stok baru untuk pre-order yang menunggu.');
      load();
    } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  const late = d?.orders.filter((o) => o.late).length ?? 0;
  return (
    <div className="space-y-4">
      <PageHeader icon={<PackageSearch className="w-6 h-6" />} title="Antrean Pre-order" subtitle="Barang yang sudah dibeli nasabah tetapi stoknya belum ada. Barang yang datang dialokasikan otomatis ke pembeli yang membayar lebih dulu."
        actions={canRun ? <button className={btnSecondary} disabled={busy} onClick={run}><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />Alokasikan stok sekarang</button> : undefined} />
      <ErrorBox message={error} onClose={() => setError(null)} />
      {msg && <Card className="p-3 text-sm text-green-800 bg-green-50 border-green-200">{msg}</Card>}
      {!d ? <Spinner /> : <>
        {late > 0 && <Card className="p-3 text-sm text-red-800 bg-red-50 border-red-200 flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{late} order melewati estimasi yang dijanjikan — hubungi nasabah (tawarkan menunggu atau batal dengan refund penuh).</Card>}
        <Card className="overflow-x-auto">
          <p className="px-4 pt-4 font-semibold">Kebutuhan barang</p>
          <table className="w-full text-sm mt-2">
            <thead className="bg-slate-50 dark:bg-slate-900/40 text-xs uppercase text-slate-500"><tr>
              <th className="px-3 py-2 text-left">Produk</th><th className="px-3 py-2 text-right">Sudah dibayar (unit)</th><th className="px-3 py-2 text-right">Belum dibayar</th>
              <th className="px-3 py-2 text-right">Stok bebas sekarang</th><th className="px-3 py-2 text-left">Bayar paling awal</th><th className="px-3 py-2 text-left">Estimasi terdekat</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {d.products.map((p) => (
                <tr key={p.productId}>
                  <td className="px-3 py-2"><p className="font-semibold">{p.name}</p><p className="text-xs text-slate-500 font-mono">{p.sku} · {p.orders} order</p></td>
                  <td className="px-3 py-2 text-right font-bold text-amber-700">{p.paidUnits}</td><td className="px-3 py-2 text-right text-slate-500">{p.unpaidUnits}</td>
                  <td className={`px-3 py-2 text-right ${p.availableNow > 0 ? 'text-green-700 font-semibold' : 'text-slate-500'}`}>{p.availableNow}</td>
                  <td className="px-3 py-2">{dt(p.oldestPaidAt)}</td><td className="px-3 py-2 flex items-center gap-1"><CalendarClock className="w-3.5 h-3.5 text-slate-400" />{dt(p.earliestEta)}</td>
                </tr>
              ))}
              {!d.products.length && <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-500">Tidak ada pre-order yang menunggu barang.</td></tr>}
            </tbody>
          </table>
        </Card>
        {d.orders.length > 0 && (
          <Card className="overflow-x-auto">
            <p className="px-4 pt-4 font-semibold">Order menunggu barang (urut waktu bayar)</p>
            <table className="w-full text-sm mt-2">
              <thead className="bg-slate-50 dark:bg-slate-900/40 text-xs uppercase text-slate-500"><tr>
                <th className="px-3 py-2 text-left">Order</th><th className="px-3 py-2 text-left">Nasabah</th><th className="px-3 py-2 text-left">Barang</th>
                <th className="px-3 py-2 text-right">Menunggu</th><th className="px-3 py-2 text-left">Status</th><th className="px-3 py-2 text-left">Estimasi</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {d.orders.map((o) => (
                  <tr key={`${o.orderId}-${o.sku}`} className={o.late ? 'bg-red-50 dark:bg-red-900/10' : ''}>
                    <td className="px-3 py-2 font-mono text-xs">{o.orderNo}<p className="text-slate-500 font-sans">{o.branch} · {MODE[o.mode] ?? o.mode}</p></td>
                    <td className="px-3 py-2">{o.customer}<p className="text-xs text-slate-500">{o.phone}</p></td>
                    <td className="px-3 py-2">{o.name} × {o.qty}</td><td className="px-3 py-2 text-right font-semibold">{o.backorder}</td>
                    <td className="px-3 py-2 text-xs">{o.status === 'paid' ? <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">Lunas {dt(o.paidAt)}</span> : <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">Belum dibayar</span>}</td>
                    <td className={`px-3 py-2 text-xs ${o.late ? 'text-red-700 font-semibold' : ''}`}>{dt(o.eta)}{o.late ? ' · terlambat' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </>}
    </div>
  );
};
