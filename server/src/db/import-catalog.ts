/**
 * Impor data strategi pengadaan (kategori, produk fokus DRAFT, mitra B2B) — aman diulang:
 * baris yang sudah ada TIDAK ditimpa, sehingga perubahan admin (harga, foto, status) tetap utuh.
 *   Lokal:  pnpm --filter masrim-server exec tsx src/db/import-catalog.ts
 *   Server: docker compose exec api node dist/db/import-catalog.js
 */
import { eq } from 'drizzle-orm';
import { db, pool } from './client.js';
import { productCategories, products, suppliers } from './schema.js';
import { IMPORT_CATEGORIES, IMPORT_PARTNERS, IMPORT_PRODUCTS } from '../data/katalog-awal-2026-12.js';

export async function importCatalog() {
  const cat: Record<string, string> = {};
  let order = (await db.select({ id: productCategories.id }).from(productCategories)).length;
  for (const [code, name, group] of IMPORT_CATEGORIES) {
    const [ex] = await db.select().from(productCategories).where(eq(productCategories.code, code)).limit(1);
    cat[code] = ex?.id ?? (await db.insert(productCategories).values({ code, name, group, sortOrder: order++ }).returning())[0].id;
  }
  let newProducts = 0, newPartners = 0;
  for (const p of IMPORT_PRODUCTS) {
    const r = await db.insert(products).values({
      sku: p.sku, name: p.name, brand: p.brand, categoryId: cat[p.category], description: p.description, specs: p.specs,
      isBulky: p.isBulky ?? false, requiresInstallation: p.requiresInstallation ?? false, status: 'draft',
    }).onConflictDoNothing({ target: products.sku }).returning({ id: products.id });
    newProducts += r.length;
  }
  for (const m of IMPORT_PARTNERS) {
    const r = await db.insert(suppliers).values({
      code: m.code, name: m.name, countryCode: 'ID', phone: m.phone ?? null, email: m.email ?? null, address: m.address ?? '',
      partnerType: m.partnerType, brands: m.brands, region: m.region, city: m.city, schemes: m.schemes, whatsapp: m.whatsapp ?? null,
      website: m.website ?? null, verified: m.verified, sourceUrl: m.sourceUrl, notes: m.notes, partnerStatus: 'prospect',
      // Belum ada transaksi: pemasok aktif hanya setelah kerja sama disepakati
      isActive: false,
    }).onConflictDoNothing({ target: suppliers.code }).returning({ id: suppliers.id });
    newPartners += r.length;
  }
  return { categories: IMPORT_CATEGORIES.length, newProducts, newPartners, totalProducts: IMPORT_PRODUCTS.length, totalPartners: IMPORT_PARTNERS.length };
}

// Dijalankan langsung (bukan diimpor tes)
if (/import-catalog\.(js|ts)$/.test(process.argv[1] ?? '')) {
  importCatalog().then((r) => { console.log('Impor selesai:', JSON.stringify(r)); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
