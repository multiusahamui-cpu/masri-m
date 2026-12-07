import { useEffect, useState } from 'react';
import { api } from './api';

/** Akun contoh untuk login demo sekali klik (saklar DEMO_LOGIN di server). enabled:false = login biasa. */
export type DemoLogin = {
  enabled: boolean;
  staff?: { roleCode: string; fullName: string; email: string }[];
  customers?: { id: string; fullName: string; customerNo: string; city: string }[];
};

let cache: Promise<DemoLogin> | null = null;
export function useDemoLogin() {
  const [d, setD] = useState<DemoLogin>({ enabled: false });
  useEffect(() => {
    cache ??= api.get<DemoLogin>('/auth/demo').catch(() => ({ enabled: false }));
    let alive = true;
    cache.then((x) => { if (alive) setD(x); });
    return () => { alive = false; };
  }, []);
  return d;
}
