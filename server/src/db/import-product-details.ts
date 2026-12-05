/**
 * Lengkapi harga, berat, dimensi & garansi produk fokus dari data situs resmi (data/katalog-awal-2026-12.ts).
 * Hanya mengisi yang MASIH KOSONG (perubahan admin tidak ditimpa). Produk draft yang sudah punya foto, harga
 * Indonesia, dan berat (untuk ongkir) otomatis diaktifkan. Aman diulang.
 *   Server: docker compose exec api node dist/db/import-product-details.js
 */
import { and, eq } from 'drizzle-orm';
import { db, pool } from './client.js';
import { productPrices, products } from './schema.js';
import { IMPORT_PRODUCT_DETAILS } from '../data/katalog-awal-2026-12.js';

export async function importProductDetails() {
  const out: string[] = [];
  for (const d of IMPORT_PRODUCT_DETAILS) {
    const [p] = await db.select().from(products).where(eq(products.sku, d.sku)).limit(1);
    if (!p) { out.push(`${d.sku}: produk tidak ada`); continue; }
    const set: Partial<typeof products.$inferInsert> = {};
    if (d.weightKg && !p.weightKg) set.weightKg = d.weightKg;
    if (d.lengthCm && !p.lengthCm) Object.assign(set, { lengthCm: d.lengthCm, widthCm: d.widthCm ?? 0, heightCm: d.heightCm ?? 0 });
    if (d.warrantyMonths && !p.warrantyMonths) set.warrantyMonths = d.warrantyMonths;
    if (d.warrantyText && !p.specs.some((s) => /garansi/i.test(s))) set.specs = [...p.specs, d.warrantyText];
    let priced = false;
    const [price] = await db.select().from(productPrices).where(and(eq(productPrices.productId, p.id), eq(productPrices.countryCode, 'ID'))).limit(1);
    if (price) priced = true;
    else if (d.priceIdr) { await db.insert(productPrices).values({ productId: p.id, countryCode: 'ID', cashPrice: d.priceIdr }); priced = true; }
    const weight = set.weightKg ?? p.weightKg;
    if (p.status === 'draft' && priced && weight > 0 && p.images.length > 0) set.status = 'active';
    if (Object.keys(set).length) await db.update(products).set({ ...set, updatedAt: new Date() }).where(eq(products.id, p.id));
    out.push(`${d.sku}: ${Object.keys(set).join(', ') || 'tidak ada perubahan'}${priced && !price ? ', harga' : ''}${set.status === 'active' ? ' -> AKTIF' : ''}`);
  }
  return out;
}

if (/import-product-details\.(js|ts)$/.test(process.argv[1] ?? '')) {
  importProductDetails().then((r) => { r.forEach((x) => console.log(x)); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
