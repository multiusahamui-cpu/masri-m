// Negara yang sedang dilayani (diaktifkan Super Admin → Parameter Bisnis). Pilihan negara di website & dashboard
// hanya menampilkan negara ini; bila hanya satu, pilihan negara disembunyikan. Pilihan bahasa tidak terpengaruh.
import { useEffect, useState } from 'react';
import { api } from './api';
import { locale, type Country } from './i18n';

let active: string[] = ['ID'];
let loaded = false;
const listeners = new Set<() => void>();

export function loadActiveCountries() {
  if (loaded) return;
  loaded = true;
  api.get<{ countries: { code: string }[] }>('/countries/active').then((r) => {
    const list = r.countries.map((c) => c.code);
    active = list.length ? ['ID', 'MY', 'BN'].filter((c) => list.includes(c)) : ['ID'];
    // Negara tersimpan di browser sudah tidak dilayani -> kembali ke negara pertama yang aktif
    if (!active.includes(locale.get().country)) locale.setCountry(active[0] as Country);
    listeners.forEach((f) => f());
  }).catch(() => { loaded = false; });
}

export const activeCountries = () => active;

/** Hook daftar kode negara aktif (urutan: ID, MY, BN). */
export function useActiveCountries() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const f = () => setTick((x) => x + 1);
    listeners.add(f); loadActiveCountries();
    return () => { listeners.delete(f); };
  }, []);
  return active;
}
