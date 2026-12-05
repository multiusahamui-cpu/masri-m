/**
 * Jam layanan & status Buka/Tutup — dihitung di server dengan zona waktu negara (bukan jam browser),
 * termasuk hari libur. Dipakai website (status, daftar cabang) dan Asisten Virtual.
 */
export type WeeklyHours = Record<string, string | null>;
export type Holiday = { date: string; name: string };
export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** Tanggal, hari & menit-dari-tengah-malam di zona waktu tertentu. */
export function localNow(tz: string, now = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  const day = DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday)];
  return { date: `${p.year}-${p.month}-${p.day}`, day, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const addDays = (date: string, n: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayOf = (date: string) => DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

/**
 * Status layanan saat ini: buka/tutup, jam hari ini, dan kapan buka berikutnya (maks. 14 hari ke depan).
 * holiday = nama hari libur bila hari ini libur.
 */
export function serviceStatus(hours: WeeklyHours, holidays: Holiday[], tz: string, now = new Date()) {
  const n = localNow(tz, now);
  const closedOn = new Map(holidays.map((h) => [h.date, h.name]));
  const today = closedOn.has(n.date) ? null : hours[n.day] ?? null;
  const open = !!today && n.minutes >= toMin(today.slice(0, 5)) && n.minutes < toMin(today.slice(6));
  let nextOpen: { date: string; day: string; time: string } | null = null;
  if (!open) {
    for (let i = 0; i <= 14; i++) {
      const date = addDays(n.date, i), day = dayOf(date), h = closedOn.has(date) ? null : hours[day] ?? null;
      if (!h) continue;
      if (i === 0 && n.minutes >= toMin(h.slice(0, 5))) continue; // hari ini sudah lewat jam buka
      nextOpen = { date, day, time: h.slice(0, 5) };
      break;
    }
  }
  return { open, today, todayDate: n.date, holiday: closedOn.get(n.date) ?? null, closesAt: open ? today!.slice(6) : null, nextOpen };
}

/** Hari libur yang akan datang (untuk ditampilkan), urut tanggal. */
export const upcomingHolidays = (holidays: Holiday[], tz: string, days = 60, now = new Date()) => {
  const today = localNow(tz, now).date, until = addDays(today, days);
  return holidays.filter((h) => h.date >= today && h.date <= until).sort((a, b) => a.date.localeCompare(b.date));
};
