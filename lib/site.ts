// Info website nasabah (jam layanan, status Buka/Tutup, cabang, konten) — satu panggilan /api/public/site, di-cache per negara & bahasa.
import { useEffect, useState } from 'react';
import { api } from './api';
import { useLocale } from './i18n';

export type WeeklyHours = Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', string | null>;
export interface ServiceStatus { open: boolean; today: string | null; todayDate: string; holiday: string | null; closesAt: string | null; nextOpen: { date: string; day: string; time: string } | null }
export interface SiteBranch { id: string; name: string; type: 'head_office' | 'branch'; city: string; address: string; postalCode: string | null; phone: string | null; whatsapp: string | null; mapsUrl: string | null; hours: WeeklyHours; ownHours: boolean; status: ServiceStatus }
export interface ContentBlock { title?: string; body?: string; items?: Record<string, string>[] }
export interface SiteInfo {
  country: string; lang: string;
  service: { timezone: string; hours: WeeklyHours; status: ServiceStatus; holidays: { date: string; name: string }[]; contact: { whatsapp: string | null; email: string | null; legalName: string | null; legalAddress: string | null } };
  branches: SiteBranch[];
  content: Record<string, ContentBlock>;
}

const cache = new Map<string, Promise<SiteInfo>>();
export function useSite(): SiteInfo | null {
  const { country, lang } = useLocale();
  const k = `${country}:${lang}`;
  const [data, setData] = useState<SiteInfo | null>(null);
  useEffect(() => {
    let alive = true;
    if (!cache.has(k)) cache.set(k, api.get<SiteInfo>(`/public/site?country=${country}&lang=${lang}`).catch((e) => { cache.delete(k); throw e; }));
    cache.get(k)!.then((d) => alive && setData(d)).catch(() => undefined);
    // Status Buka/Tutup diperbarui tiap 5 menit selama halaman terbuka
    const t = setInterval(() => { cache.delete(k); api.get<SiteInfo>(`/public/site?country=${country}&lang=${lang}`).then((d) => { cache.set(k, Promise.resolve(d)); if (alive) setData(d); }).catch(() => undefined); }, 5 * 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [k, country, lang]);
  return data;
}

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const waLink = (phone: string, text?: string) => `https://wa.me/${phone.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
export const fmtHours = (h: string | null) => (h ? h.replace('-', '–').replace(/:/g, '.') : null);

/** Ringkas jam mingguan: hari berurutan dengan jam sama digabung, mis. "Sen–Jum 08.00–17.00". */
export function groupHours(hours: WeeklyHours, dayLabel: (d: string) => string) {
  const out: { days: string; hours: string | null }[] = [];
  let start = 0;
  for (let i = 1; i <= DAY_KEYS.length; i++) {
    if (i === DAY_KEYS.length || hours[DAY_KEYS[i]] !== hours[DAY_KEYS[start]]) {
      const a = dayLabel(DAY_KEYS[start]), b = dayLabel(DAY_KEYS[i - 1]);
      out.push({ days: start === i - 1 ? a : `${a}–${b}`, hours: fmtHours(hours[DAY_KEYS[start]]) });
      start = i;
    }
  }
  return out;
}
