import React, { useMemo, useState } from 'react';
import { BadgeCheck, Banknote, CalendarDays, Clock, CreditCard, HeartHandshake, Mail, MapPin, MessageCircle, Phone, Search, ShieldAlert, ShieldCheck, Sparkles, UserCheck, Zap, ChevronDown } from 'lucide-react';
import { useLocale } from '../../lib/i18n';
import { groupHours, useSite, waLink, type ServiceStatus, type SiteBranch, type WeeklyHours } from '../../lib/site';

const useDay = () => { const { t } = useLocale(); return (d: string) => t(`site.day.${d}`); };

/** "● Buka sekarang · tutup 17.00" / "○ Tutup · buka Senin 08.00". */
export const StatusBadge: React.FC<{ s: ServiceStatus; light?: boolean }> = ({ s, light }) => {
  const { t } = useLocale();
  const day = useDay();
  const next = s.nextOpen && (s.nextOpen.date === s.todayDate ? t('site.todayAt', { time: s.nextOpen.time.replace(':', '.') }) : `${day(s.nextOpen.day)} ${s.nextOpen.time.replace(':', '.')}`);
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${s.open ? (light ? 'text-emerald-200' : 'text-emerald-700') : (light ? 'text-amber-200' : 'text-amber-700')}`}>
      <span className={`w-2.5 h-2.5 rounded-full ${s.open ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
      {s.open ? t('site.openNow', { time: s.closesAt!.replace(':', '.') }) : s.holiday ? t('site.closedHoliday', { name: s.holiday, next: next ?? '—' }) : t('site.closedNow', { next: next ?? '—' })}
    </span>
  );
};

export const HoursList: React.FC<{ hours: WeeklyHours; compact?: boolean }> = ({ hours, compact }) => {
  const { t } = useLocale();
  const day = useDay();
  return (
    <ul className={compact ? 'text-xs space-y-0.5' : 'text-sm space-y-1'}>
      {groupHours(hours, day).map((g) => <li key={g.days} className="flex justify-between gap-4"><span>{g.days}</span><span className={g.hours ? 'font-semibold' : 'text-slate-400'}>{g.hours ?? t('site.closed')}</span></li>)}
    </ul>
  );
};

/** Strip ringkas di bawah hero: status, jam, tombol WhatsApp. */
export const ServiceStrip: React.FC = () => {
  const site = useSite();
  const { t } = useLocale();
  const day = useDay();
  if (!site) return null;
  const { status, hours, contact } = site.service;
  return (
    <div className="bg-masri-dark text-white">
      <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <StatusBadge s={status} light />
        <span className="flex items-center gap-1.5 text-masri-light"><Clock className="w-4 h-4" />{groupHours(hours, day).filter((g) => g.hours).map((g) => `${g.days} ${g.hours}`).join(' · ')}</span>
        {contact.whatsapp && (
          <a href={waLink(contact.whatsapp, t('site.waGreeting'))} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-600 font-semibold">
            <MessageCircle className="w-4 h-4" />{t('site.chatWa')}</a>
        )}
      </div>
    </div>
  );
};

/** Cara memesan: tab Tunai / Cicilan + perbandingan + peringatan penipuan. */
export const HowToOrder: React.FC<{ onCatalog?: () => void; onApply?: () => void }> = ({ onCatalog, onApply }) => {
  const site = useSite();
  const { t } = useLocale();
  const [tab, setTab] = useState<'credit' | 'cash'>('credit');
  if (!site) return null;
  const block = site.content[tab === 'cash' ? 'order.cash' : 'order.credit'];
  const cmp = site.content.compare;
  return (
    <section id="cara-pesan" className="py-20 bg-white dark:bg-slate-800 scroll-mt-28">
      <div className="max-w-6xl mx-auto px-4 space-y-10">
        <div className="text-center space-y-3">
          <h2 className="text-3xl md:text-4xl font-bold text-masri-dark dark:text-white">{t('site.howTitle')}</h2>
          <p className="text-lg text-slate-600 dark:text-slate-400 max-w-3xl mx-auto">{t('site.howLead')}</p>
          <div className="inline-flex p-1 rounded-full bg-slate-100 dark:bg-slate-700">
            {(['credit', 'cash'] as const).map((k) => (
              <button key={k} onClick={() => setTab(k)} className={`px-5 py-2 rounded-full text-sm font-bold inline-flex items-center gap-2 ${tab === k ? 'bg-masri-primary text-white shadow' : 'text-slate-600 dark:text-slate-300'}`}>
                {k === 'credit' ? <CreditCard className="w-4 h-4" /> : <Banknote className="w-4 h-4" />}{site.content[k === 'cash' ? 'order.cash' : 'order.credit'].title}</button>
            ))}
          </div>
        </div>
        <ol className={`grid gap-6 ${block.items!.length > 4 ? 'md:grid-cols-5' : 'md:grid-cols-4'}`}>
          {block.items!.map((s, i) => (
            <li key={i} className="relative p-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
              <span className="absolute -top-3 -left-3 w-8 h-8 rounded-full bg-masri-gold text-white font-bold flex items-center justify-center shadow">{i + 1}</span>
              <h3 className="font-bold text-slate-900 dark:text-white mb-2">{s.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{s.desc}</p>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-center gap-3">
          <button onClick={onCatalog} className="px-6 py-3 rounded-full bg-masri-primary text-white font-bold">{t('site.seeCatalog')}</button>
          {tab === 'credit' && <button onClick={onApply} className="px-6 py-3 rounded-full border-2 border-masri-primary text-masri-primary font-bold">{t('cta.apply')}</button>}
        </div>
        {cmp?.items?.length ? (
          <div className="overflow-x-auto">
            <h3 className="text-xl font-bold text-center mb-4 text-masri-dark dark:text-white">{cmp.title}</h3>
            <table className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
              <thead className="bg-masri-light dark:bg-emerald-900/30"><tr><th className="p-3 text-left" /><th className="p-3 text-left">{site.content['order.cash'].title}</th><th className="p-3 text-left">{site.content['order.credit'].title}</th></tr></thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {cmp.items.map((r, i) => <tr key={i}><td className="p-3 font-semibold">{r.aspect}</td><td className="p-3">{r.cash}</td><td className="p-3">{r.credit}</td></tr>)}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="flex items-start gap-2 p-4 rounded-xl bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300"><ShieldAlert className="w-5 h-5 flex-shrink-0" />{t('site.fraudWarn')}</p>
      </div>
    </section>
  );
};

const PROMISE_ICONS = [HeartHandshake, Zap, UserCheck, BadgeCheck, Sparkles, ShieldCheck];

/** Janji layanan (service excellence). */
export const Promises: React.FC = () => {
  const site = useSite();
  if (!site) return null;
  const p = site.content.promises;
  return (
    <section className="py-20 bg-masri-light/40 dark:bg-slate-900">
      <div className="max-w-6xl mx-auto px-4">
        <h2 className="text-3xl md:text-4xl font-bold text-center text-masri-dark dark:text-white mb-10">{p.title}</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {p.items?.map((it, i) => { const Icon = PROMISE_ICONS[i % PROMISE_ICONS.length]; return (
            <div key={i} className="p-6 rounded-2xl bg-white dark:bg-slate-800 shadow-sm border border-slate-100 dark:border-slate-700">
              <Icon className="w-8 h-8 text-masri-primary mb-3" />
              <h3 className="font-bold text-slate-900 dark:text-white mb-1">{it.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">{it.desc}</p>
            </div>
          ); })}
        </div>
      </div>
    </section>
  );
};

/** Tanya jawab: kategori, pencarian, akordeon. limit = jumlah yang tampil di beranda. */
export const Faq: React.FC<{ limit?: number; onMore?: () => void }> = ({ limit, onMore }) => {
  const site = useSite();
  const { t } = useLocale();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(0);
  const items = useMemo(() => site?.content.faq.items ?? [], [site]);
  if (!site) return null;
  const cats = [...new Set(items.map((i) => i.cat))];
  const needle = q.trim().toLowerCase();
  let shown = items.map((it, i) => ({ ...it, i })).filter((it) => (!cat || it.cat === cat) && (!needle || `${it.q} ${it.a}`.toLowerCase().includes(needle)));
  const more = limit && !needle && !cat && shown.length > limit;
  if (more) shown = shown.slice(0, limit);
  return (
    <section id="faq" className="py-20 bg-white dark:bg-slate-800 scroll-mt-28">
      <div className="max-w-4xl mx-auto px-4 space-y-6">
        <h2 className="text-3xl md:text-4xl font-bold text-center text-masri-dark dark:text-white">{site.content.faq.title}</h2>
        <div className="relative"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="w-full pl-9 pr-3 py-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700" placeholder={t('site.faqSearch')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setCat(null)} className={`px-3 py-1 rounded-full text-xs font-semibold border ${!cat ? 'bg-masri-primary text-white border-masri-primary' : 'border-slate-300'}`}>{t('site.all')}</button>
          {cats.map((c) => <button key={c} onClick={() => setCat(c)} className={`px-3 py-1 rounded-full text-xs font-semibold border ${cat === c ? 'bg-masri-primary text-white border-masri-primary' : 'border-slate-300'}`}>{c}</button>)}
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-700 rounded-2xl border border-slate-200 dark:border-slate-700">
          {shown.map((it) => (
            <div key={it.i}>
              <button className="w-full flex items-center justify-between gap-4 p-4 text-left font-semibold" onClick={() => setOpen(open === it.i ? null : it.i)} aria-expanded={open === it.i}>
                <span>{it.q}</span><ChevronDown className={`w-5 h-5 flex-shrink-0 transition-transform ${open === it.i ? 'rotate-180' : ''}`} /></button>
              {open === it.i && <p className="px-4 pb-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">{it.a}</p>}
            </div>
          ))}
          {!shown.length && <p className="p-6 text-center text-sm text-slate-500">{t('site.faqNone')}</p>}
        </div>
        {more && onMore && <div className="text-center"><button onClick={onMore} className="px-5 py-2 rounded-full border-2 border-masri-primary text-masri-primary font-bold">{t('site.faqAll')}</button></div>}
      </div>
    </section>
  );
};

const BranchCard: React.FC<{ b: SiteBranch }> = ({ b }) => {
  const { t } = useLocale();
  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-3">
      <div className="flex justify-between gap-2"><div><p className="font-bold text-slate-900 dark:text-white">{b.name}</p><p className="text-xs text-slate-500">{b.type === 'head_office' ? t('site.headOffice') : b.city}</p></div><StatusBadge s={b.status} /></div>
      {b.address && <p className="text-sm text-slate-600 dark:text-slate-300 flex gap-2"><MapPin className="w-4 h-4 flex-shrink-0 mt-0.5" />{b.address}{b.city ? `, ${b.city}` : ''}{b.postalCode ? ` ${b.postalCode}` : ''}</p>}
      <HoursList hours={b.hours} compact />
      <div className="flex flex-wrap gap-2 text-xs">
        {b.whatsapp && <a className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-emerald-500 text-white font-semibold" href={waLink(b.whatsapp, t('site.waGreeting'))} target="_blank" rel="noopener noreferrer"><MessageCircle className="w-3.5 h-3.5" />WhatsApp</a>}
        {b.phone && <a className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-slate-300 font-semibold" href={`tel:${b.phone.replace(/[^\d+]/g, '')}`}><Phone className="w-3.5 h-3.5" />{b.phone}</a>}
        {b.mapsUrl && <a className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-slate-300 font-semibold" href={b.mapsUrl} target="_blank" rel="noopener noreferrer"><MapPin className="w-3.5 h-3.5" />{t('site.map')}</a>}
      </div>
    </div>
  );
};

/** Jam layanan, kontak, hari libur, dan daftar cabang. */
export const ContactSection: React.FC<{ maxBranches?: number; onAll?: () => void }> = ({ maxBranches, onAll }) => {
  const site = useSite();
  const { t, date } = useLocale();
  if (!site) return null;
  const { status, hours, holidays, contact } = site.service;
  const list = maxBranches ? site.branches.slice(0, maxBranches) : site.branches;
  return (
    <section id="kontak" className="py-20 bg-slate-50 dark:bg-slate-900 scroll-mt-28">
      <div className="max-w-6xl mx-auto px-4 space-y-10">
        <h2 className="text-3xl md:text-4xl font-bold text-center text-masri-dark dark:text-white">{t('site.contactTitle')}</h2>
        <div className="grid md:grid-cols-3 gap-5">
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-3">
            <p className="font-bold flex items-center gap-2"><Clock className="w-5 h-5 text-masri-primary" />{t('site.hoursTitle')}</p>
            <StatusBadge s={status} />
            <HoursList hours={hours} />
            <p className="text-xs text-slate-500">{t('site.tzNote', { tz: site.service.timezone })}</p>
          </div>
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-3">
            <p className="font-bold flex items-center gap-2"><MessageCircle className="w-5 h-5 text-masri-primary" />{t('site.reachUs')}</p>
            {contact.whatsapp && <a className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500 text-white font-bold justify-center" href={waLink(contact.whatsapp, t('site.waGreeting'))} target="_blank" rel="noopener noreferrer"><MessageCircle className="w-5 h-5" />{contact.whatsapp}</a>}
            <p className="text-xs text-slate-500">{status.open ? t('site.waOpen') : t('site.waClosed')}</p>
            {contact.email && <a className="flex items-center gap-2 text-sm text-masri-primary" href={`mailto:${contact.email}`}><Mail className="w-4 h-4" />{contact.email}</a>}
            {contact.legalAddress && <p className="flex gap-2 text-xs text-slate-500"><MapPin className="w-4 h-4 flex-shrink-0" />{contact.legalName ? `${contact.legalName} — ` : ''}{contact.legalAddress}</p>}
          </div>
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-3">
            <p className="font-bold flex items-center gap-2"><CalendarDays className="w-5 h-5 text-masri-primary" />{t('site.holidaysTitle')}</p>
            {holidays.length ? <ul className="text-sm space-y-1">{holidays.map((h) => <li key={h.date} className="flex justify-between gap-3"><span>{h.name}</span><span className="text-slate-500">{date(h.date)}</span></li>)}</ul>
              : <p className="text-sm text-slate-500">{t('site.noHolidays')}</p>}
          </div>
        </div>
        {list.length > 0 && <>
          <h3 className="text-2xl font-bold text-center text-masri-dark dark:text-white">{t('site.branchesTitle')}</h3>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">{list.map((b) => <BranchCard key={b.id} b={b} />)}</div>
          {maxBranches && site.branches.length > maxBranches && onAll && <div className="text-center"><button onClick={onAll} className="px-5 py-2 rounded-full border-2 border-masri-primary text-masri-primary font-bold">{t('site.allBranches', { n: site.branches.length })}</button></div>}
        </>}
      </div>
    </section>
  );
};

/** Kebijakan (pembayaran, pengiriman, garansi, retur) — teks sederhana, baris "- " jadi butir. */
export const Policies: React.FC = () => {
  const site = useSite();
  const { t } = useLocale();
  if (!site) return null;
  return (
    <section className="py-16 bg-white dark:bg-slate-800">
      <div className="max-w-5xl mx-auto px-4">
        <h2 className="text-3xl font-bold text-center text-masri-dark dark:text-white mb-8">{t('site.policiesTitle')}</h2>
        <div className="grid md:grid-cols-2 gap-5">
          {['policy.payment', 'policy.shipping', 'policy.warranty', 'policy.returns'].map((k) => {
            const b = site.content[k];
            if (!b) return null;
            const lines = (b.body ?? '').split('\n');
            return (
              <div key={k} className="p-6 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                <h3 className="font-bold text-lg text-slate-900 dark:text-white">{b.title}</h3>
                <div className="text-sm text-slate-600 dark:text-slate-300 space-y-1">
                  {lines.map((l, i) => l.startsWith('- ') ? <p key={i} className="flex gap-2"><span className="text-masri-primary">•</span><span>{l.slice(2)}</span></p> : l.trim() ? <p key={i}>{l}</p> : null)}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

/** Tombol WhatsApp melayang (kiri bawah; kanan bawah dipakai Asisten Virtual) dengan titik status. */
export const FloatingWhatsApp: React.FC = () => {
  const site = useSite();
  const { t } = useLocale();
  const wa = site?.service.contact.whatsapp;
  if (!wa) return null;
  return (
    <a href={waLink(wa, t('site.waGreeting'))} target="_blank" rel="noopener noreferrer" title={site!.service.status.open ? t('site.waOpen') : t('site.waClosed')}
      className="fixed bottom-6 left-6 z-40 w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white shadow-xl flex items-center justify-center" aria-label={t('site.chatWa')}>
      <MessageCircle className="w-7 h-7" />
      <span className={`absolute top-1 right-1 w-3.5 h-3.5 rounded-full border-2 border-white ${site!.service.status.open ? 'bg-lime-300' : 'bg-amber-400'}`} />
    </a>
  );
};
