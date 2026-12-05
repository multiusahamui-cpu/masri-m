/** Konten website: isi bawaan + editan Marketing per negara & bahasa, placeholder diisi dari Parameter Bisnis. */
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { siteContent } from '../db/schema.js';
import { getConfig } from './config.js';
import { CURRENCY } from './region.js';
import { SITE_CONTENT_DEFAULTS, SITE_CONTENT_KEYS, type ContentBlock, type Lang } from '../config/site-content-defaults.js';

const LOCALE: Record<string, string> = { IDR: 'id-ID', MYR: 'ms-MY', BND: 'ms-BN' };
const money = (v: number, cur: string) => new Intl.NumberFormat(LOCALE[cur] ?? 'id-ID', { style: 'currency', currency: cur, maximumFractionDigits: cur === 'IDR' ? 0 : 2 }).format(v);

/** Nilai placeholder {…} dari Parameter Bisnis negara ini. */
export async function contentVars(country: string) {
  const cur = CURRENCY[country] ?? 'IDR';
  const c = <T,>(k: string) => getConfig<T>(k, country);
  const sla = (await c<Record<string, number>>('helpdesk.sla_hours')) ?? {};
  return {
    cs_whatsapp: String((await c<string>('general.support_whatsapp')) ?? ''),
    company_name: String((await c<string>('general.company_name')) ?? 'Masri-M'),
    min_dp_pct: String(await c<number>('credit.min_down_payment_pct')),
    max_financing: money(Number(await c<number>('credit.max_financing_amount')), cur),
    ibra_pct: String(await c<number>('credit.early_settlement_ibra_pct')),
    free_shipping_min: money(Number(await c<number>('shipping.free_shipping_min_order')), cur),
    payment_expiry_hours: String(await c<number>('order.payment_expiry_hours')),
    pickup_hold_days: String(await c<number>('shipping.pickup_hold_days')),
    return_report_days: String(await c<number>('general.return_report_days')),
    sla_normal_hours: String(sla.normal ?? 72),
  } as Record<string, string>;
}

const fill = (s: string | undefined, vars: Record<string, string>) => s?.replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const fillBlock = (b: ContentBlock, vars: Record<string, string>): ContentBlock => ({
  title: fill(b.title, vars), body: fill(b.body, vars),
  items: b.items?.map((it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k, fill(v, vars) ?? '']))),
});

export const defaultBlock = (key: string, lang: Lang): ContentBlock => SITE_CONTENT_DEFAULTS[lang]?.[key] ?? SITE_CONTENT_DEFAULTS.id[key] ?? {};

/** Semua blok konten untuk satu negara & bahasa (editan Marketing menimpa isi bawaan), placeholder sudah diisi. */
export async function siteContentFor(country: string, lang: Lang) {
  const rows = await db.select().from(siteContent).where(and(eq(siteContent.countryCode, country), eq(siteContent.lang, lang)));
  const over = new Map(rows.map((r) => [r.key, r]));
  const vars = await contentVars(country);
  const out: Record<string, ContentBlock> = {};
  for (const key of Object.keys(SITE_CONTENT_KEYS)) {
    const o = over.get(key);
    const base = defaultBlock(key, lang);
    out[key] = fillBlock(o ? { title: o.title ?? base.title, body: o.body ?? base.body, items: o.items ?? base.items } : base, vars);
  }
  return out;
}
