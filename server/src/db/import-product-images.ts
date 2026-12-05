/**
 * Unduh foto resmi produk fokus (data/katalog-awal-2026-12.ts) dan simpan di penyimpanan Masri-M (CDN R2 bila aktif).
 * Hanya produk yang BELUM punya foto — foto yang sudah diatur admin tidak disentuh. Aman diulang.
 *   Server: docker compose exec api node dist/db/import-product-images.js
 */
import { eq, sql } from 'drizzle-orm';
import { db, pool } from './client.js';
import { products } from './schema.js';
import { IMPORT_PRODUCT_IMAGES } from '../data/katalog-awal-2026-12.js';
import { downloadImage, putProductImage } from '../lib/product-media.js';

export async function importProductImages() {
  const out: { sku: string; result: string }[] = [];
  for (const it of IMPORT_PRODUCT_IMAGES) {
    const [p] = await db.select({ id: products.id, images: products.images }).from(products).where(eq(products.sku, it.sku)).limit(1);
    if (!p) { out.push({ sku: it.sku, result: 'produk tidak ada' }); continue; }
    if (p.images.length) { out.push({ sku: it.sku, result: 'sudah punya foto, dilewati' }); continue; }
    try {
      const url = await putProductImage(p.id, await downloadImage(it.image));
      await db.update(products).set({ images: sql`${JSON.stringify([url])}::jsonb`, updatedAt: new Date() }).where(eq(products.id, p.id));
      out.push({ sku: it.sku, result: url });
    } catch (e) { out.push({ sku: it.sku, result: `GAGAL: ${(e as Error).message}` }); }
  }
  return out;
}

if (/import-product-images\.(js|ts)$/.test(process.argv[1] ?? '')) {
  importProductImages().then((r) => { for (const x of r) console.log(`${x.sku}: ${x.result}`); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
