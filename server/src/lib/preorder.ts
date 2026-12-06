/**
 * Pre-order tunai: produk yang membuka pre-order tetap bisa dibeli saat stok habis.
 *
 *   checkout     : stok yang ada langsung dipesan (reserve); kekurangannya = backorder_qty per baris order
 *   lunas        : order berstatus `paid` (menunggu barang). Dana dibukukan sebagai uang muka penjualan (2202),
 *                  belum pendapatan — jual-beli baru terjadi saat barang tersedia & diserahkan (DPS: lihat docs).
 *   barang datang: alokasi otomatis FIFO (yang membayar lebih dulu dilayani dulu) dari cabang/gudang di negara yang sama.
 *                  Ambil sendiri: hanya stok di cabang pengambilan. Semua terpenuhi -> `fulfilling` + pengiriman dibuat.
 *   batal        : lewat refund (Helpdesk/cabang) seperti order lunas yang belum dikirim; reservasi parsial dilepas.
 *
 * Alokasi dijalankan: setelah order lunas, setelah penerimaan barang / transfer / penyesuaian stok, tiap 5 menit, dan manual.
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { branches, notifications, orderItems, orders, products, stockLevels, users, type Order } from '../db/schema.js';
import { HttpError } from './http.js';
import { createOrderShipments, type Allocation } from './orders.js';
import { customerContact, links, notifyCustomer } from './notify.js';
import { reserveStock, type Tx } from './stock.js';
import type { AuthUser } from '../middleware/auth.js';

const fmtDate = (ymd: string | null) => (ymd ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`)) : '-');

async function notifyStaff(tx: Tx, where: ReturnType<typeof and>, title: string, body: string) {
  const rows = await tx.select({ id: users.id }).from(users).where(and(eq(users.status, 'active'), where));
  if (rows.length) await tx.insert(notifications).values(rows.map((r) => ({ userId: r.id, title, body })));
}

/** Order pre-order baru lunas: kabari pengadaan, lalu coba alokasikan (stok mungkin sudah datang). */
export async function onPreorderPaid(tx: Tx, o: Order, _actor: AuthUser | null) {
  const back = await tx.select({ name: orderItems.name, qty: orderItems.backorderQty }).from(orderItems)
    .where(and(eq(orderItems.orderId, o.id), sql`${orderItems.backorderQty} > 0`));
  const [b] = await tx.select({ countryCode: branches.countryCode }).from(branches).where(eq(branches.id, o.branchId)).limit(1);
  const ho = b ? (await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.type, 'head_office'), eq(branches.countryCode, b.countryCode))).limit(1))[0] : undefined;
  await notifyStaff(tx, and(inArray(users.roleCode, ['warehouse', 'biz-mgr']), ho ? sql`(${users.roleCode} = 'biz-mgr' or ${users.branchId} = ${ho.id})` : sql`true`),
    `Pre-order ${o.orderNo} lunas — siapkan barang`, `${back.map((x) => `${x.name} × ${x.qty}`).join(', ')} · estimasi dijanjikan ${fmtDate(o.preorderEta)}`);
  await allocateOrder(tx, o.id);
}

/** Lokasi stok yang boleh dipakai untuk satu order (urutan prioritas). */
async function locationsFor(tx: Tx, o: Order) {
  if (o.deliveryMode === 'pickup') return [o.fulfillBranchId];
  const [b] = await tx.select().from(branches).where(eq(branches.id, o.branchId)).limit(1);
  const rows = await tx.select({ id: branches.id, type: branches.type, buffer: branches.hasBufferStock }).from(branches)
    .where(and(eq(branches.countryCode, b.countryCode), eq(branches.isActive, true)));
  const ho = rows.find((r) => r.type === 'head_office')?.id;
  const others = rows.filter((r) => r.buffer && r.id !== ho).map((r) => r.id);
  return [...new Set([o.fulfillBranchId, o.branchId, ...(ho ? [ho] : []), ...others])];
}

/**
 * Alokasikan stok ke satu order pre-order (dipanggil di dalam transaksi). Mengembalikan:
 * ready = seluruh barang sudah ada (order diproses & pengiriman dibuat), partial = sebagian, none = belum ada stok.
 */
export async function allocateOrder(tx: Tx, orderId: string): Promise<'ready' | 'partial' | 'none' | 'skip'> {
  const [o] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update').limit(1);
  if (!o || o.status !== 'paid') return 'skip';
  const items = await tx.select().from(orderItems).where(and(eq(orderItems.orderId, o.id), sql`${orderItems.backorderQty} > 0`));
  if (!items.length) return finishOrder(tx, o);
  const locs = await locationsFor(tx, o);
  const alloc: Allocation[] = [...(o.allocation ?? [])];
  let got = 0;
  for (const it of items) {
    let need = it.backorderQty;
    for (const loc of locs) {
      if (need <= 0) break;
      const [lvl] = await tx.select({ onHand: stockLevels.onHand, reserved: stockLevels.reserved }).from(stockLevels)
        .where(and(eq(stockLevels.productId, it.productId), eq(stockLevels.branchId, loc))).limit(1);
      const take = Math.min(need, lvl ? lvl.onHand - lvl.reserved : 0);
      if (take <= 0) continue;
      await reserveStock(tx, it.productId, loc, take, { refType: 'order', refId: o.id, refNo: o.orderNo });
      alloc.push({ productId: it.productId, branchId: loc, qty: take });
      need -= take; got += take;
    }
    if (need !== it.backorderQty) await tx.update(orderItems).set({ backorderQty: need }).where(and(eq(orderItems.orderId, o.id), eq(orderItems.productId, it.productId)));
  }
  if (!got) return 'none';
  const [after] = await tx.update(orders).set({ allocation: alloc, updatedAt: new Date() }).where(eq(orders.id, o.id)).returning();
  const { rows: [{ left }] } = await tx.execute<{ left: number }>(sql`select coalesce(sum(backorder_qty), 0)::int left from order_items where order_id = ${o.id}`);
  return Number(left) > 0 ? 'partial' : finishOrder(tx, after);
}

/** Semua barang pre-order tersedia -> proses seperti order lunas biasa. */
async function finishOrder(tx: Tx, o: Order): Promise<'ready'> {
  const [after] = await tx.update(orders).set({ status: 'fulfilling', stockReadyAt: new Date(), updatedAt: new Date() }).where(eq(orders.id, o.id)).returning();
  await createOrderShipments(tx, after);
  const c = await customerContact(tx, o.customerId);
  await notifyCustomer(tx, { phone: o.recipientPhone, email: c.email, lang: c.lang }, 'preorder_ready', {
    name: o.recipientName, orderNo: o.orderNo, link: links.order(o.orderNo),
  }, { type: 'order', id: o.id, dedupe: `preorder-ready:${o.id}` });
  return 'ready';
}

let running: Promise<{ ready: number; partial: number }> | null = null;
/** Alokasi semua pre-order lunas, FIFO menurut waktu bayar. Aman dipanggil berulang / bersamaan. */
export function allocatePreorders() {
  if (running) return running;
  running = (async () => {
    const waiting = await db.select({ id: orders.id }).from(orders).where(eq(orders.status, 'paid')).orderBy(asc(orders.paidAt), asc(orders.createdAt));
    let ready = 0, partial = 0;
    for (const w of waiting) {
      try {
        const r = await db.transaction(async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext('preorder:allocate'))`);
          return allocateOrder(tx, w.id);
        });
        if (r === 'ready') ready++; else if (r === 'partial') partial++;
      } catch (e) {
        // Stok berubah di tengah jalan (mis. checkout bersamaan) -> dicoba lagi pada putaran berikutnya
        if (!(e instanceof HttpError)) throw e;
      }
    }
    return { ready, partial };
  })().finally(() => { running = null; });
  return running;
}

let auto = false, timer: NodeJS.Timeout | null = null;
/** Diaktifkan oleh server API (bukan skrip CLI / seed): alokasi otomatis setelah stok bertambah. */
export const enableAutoAllocate = () => { auto = true; };
/** Jalankan alokasi di latar belakang setelah stok bertambah (digabung; berjalan setelah transaksi stok selesai). */
export function allocateSoon() {
  if (!auto || timer) return;
  timer = setTimeout(() => {
    timer = null;
    allocatePreorders().catch((e) => console.error('[pre-order] alokasi gagal', e));
  }, 1500);
  timer.unref?.();
}

/** Antrean pre-order untuk pengadaan: kebutuhan per produk + daftar order (cabang hanya miliknya). */
export async function preorderQueue(scope: { country: string; branchId: string | null }) {
  const where = and(inArray(orders.status, ['awaiting_payment', 'paid']), eq(orders.isPreorder, true),
    scope.branchId ? eq(orders.branchId, scope.branchId) : sql`${orders.branchId} in (select id from branches where country_code = ${scope.country})`);
  const rows = await db.select({
    orderId: orders.id, orderNo: orders.orderNo, status: orders.status, paidAt: orders.paidAt, createdAt: orders.createdAt, eta: orders.preorderEta,
    customer: orders.recipientName, phone: orders.recipientPhone, branchId: orders.branchId, branch: branches.name, mode: orders.deliveryMode,
    productId: orderItems.productId, sku: products.sku, name: orderItems.name, qty: orderItems.qty, backorder: orderItems.backorderQty,
  }).from(orders).innerJoin(orderItems, eq(orderItems.orderId, orders.id)).innerJoin(products, eq(products.id, orderItems.productId))
    .innerJoin(branches, eq(branches.id, orders.branchId)).where(and(where, sql`${orderItems.backorderQty} > 0`)).orderBy(asc(orders.paidAt), asc(orders.createdAt));
  const ids = [...new Set(rows.map((r) => r.productId))];
  const stock = ids.length ? await db.select({ productId: stockLevels.productId, v: sql<number>`sum(${stockLevels.onHand} - ${stockLevels.reserved})::int` }).from(stockLevels)
    .innerJoin(branches, eq(branches.id, stockLevels.branchId)).where(and(inArray(stockLevels.productId, ids), eq(branches.countryCode, scope.country))).groupBy(stockLevels.productId) : [];
  const byProduct = new Map<string, { productId: string; sku: string; name: string; paidUnits: number; unpaidUnits: number; orders: number; oldestPaidAt: Date | null; earliestEta: string | null; availableNow: number }>();
  for (const r of rows) {
    const p = byProduct.get(r.productId) ?? { productId: r.productId, sku: r.sku, name: r.name, paidUnits: 0, unpaidUnits: 0, orders: 0, oldestPaidAt: null, earliestEta: null, availableNow: stock.find((x) => x.productId === r.productId)?.v ?? 0 };
    if (r.status === 'paid') { p.paidUnits += r.backorder; if (r.paidAt && (!p.oldestPaidAt || r.paidAt < p.oldestPaidAt)) p.oldestPaidAt = r.paidAt; } else p.unpaidUnits += r.backorder;
    p.orders++;
    if (r.eta && (!p.earliestEta || r.eta < p.earliestEta)) p.earliestEta = r.eta;
    byProduct.set(r.productId, p);
  }
  const today = new Date().toISOString().slice(0, 10);
  return {
    products: [...byProduct.values()].sort((a, b) => b.paidUnits - a.paidUnits),
    orders: rows.map((r) => ({ ...r, late: r.status === 'paid' && !!r.eta && r.eta < today })),
  };
}
