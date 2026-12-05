/**
 * Dompet Masri-M — dompet TERTUTUP (closed-loop): top-up lewat payment gateway, saldo hanya untuk membayar
 * pesanan & angsuran Masri-M. Tidak ada tarik tunai / transfer antar nasabah.
 *  - Wajib KYC dompet (KTP + selfie memegang KTP, diverifikasi Business Manager) sebelum aktif.
 *  - Batas saldo (default Rp20 juta) & top-up bulanan (default Rp40 juta) — Parameter Bisnis finance.wallet_*.
 *  - Bayar dari saldo wajib PIN transaksi (5x salah -> terkunci 30 menit). Tidak memakai MFA (keputusan pemilik).
 *  - Setiap perubahan saldo tercatat di wallet_transactions; jurnal: top-up Dr Gateway / Cr 2204, bayar Dr 2204 / Cr piutang.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { branches, creditApplications, customers, notificationOutbox, notifications, orders, payments, users, walletKyc, walletTransactions, wallets } from '../db/schema.js';
import { HttpError } from './http.js';
import { getConfig } from './config.js';
import { getPaymentGateway, type VaBank } from './gateways.js';
import { confirmPayment, creditPosition, nextPaymentNo, onWalletTopupPaid } from './payments.js';
import { processOutbox, webUrl } from './notify.js';
import { verifyPassword } from './security.js';
import { e164 } from './region.js';
import type { AuthUser } from '../middleware/auth.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const r2 = (n: number) => Math.round(n * 100) / 100;
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MIN = 30;

export const walletConfig = async () => ({
  enabled: (await getConfig<boolean>('finance.wallet_enabled')) !== false,
  maxBalance: Number(await getConfig<number>('finance.wallet_max_balance')),
  monthlyTopupLimit: Number(await getConfig<number>('finance.wallet_monthly_topup_limit')),
  minTopup: Number(await getConfig<number>('finance.wallet_min_topup')),
});

export async function walletOf(customerId: string, tx: Tx | typeof db = db) {
  const [w] = await tx.select().from(wallets).where(eq(wallets.customerId, customerId)).limit(1);
  return w ?? null;
}

/** Top-up yang sudah dibayar + yang masih menunggu bulan ini (untuk batas bulanan & batas saldo). */
async function topupUsage(walletId: string) {
  const monthStart = sql`date_trunc('month', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta'`;
  const { rows: [r] } = await db.execute<{ month_total: string | null; pending_total: string | null }>(sql`
    select sum(amount) filter (where status in ('paid','pending') and created_at >= ${monthStart}) as month_total,
           sum(amount) filter (where status = 'pending') as pending_total
    from payments where kind = 'wallet_topup' and ref_id = ${walletId}`);
  return { month: Number(r?.month_total ?? 0), pending: Number(r?.pending_total ?? 0) };
}

/** Ringkasan dompet untuk Akun Saya. */
export async function walletSummary(customerId: string) {
  const cfg = await walletConfig();
  const w = await walletOf(customerId);
  const [kyc] = await db.select().from(walletKyc).where(eq(walletKyc.customerId, customerId)).orderBy(desc(walletKyc.createdAt)).limit(1);
  const [c] = await db.select({ pinHash: customers.pinHash }).from(customers).where(eq(customers.id, customerId));
  const usage = w ? await topupUsage(w.id) : { month: 0, pending: 0 };
  const tx = w ? await db.select().from(walletTransactions).where(eq(walletTransactions.walletId, w.id)).orderBy(desc(walletTransactions.id)).limit(50) : [];
  const pendingTopups = w ? await db.select({ paymentNo: payments.paymentNo, amount: payments.amount, method: payments.method, bank: payments.bank, vaNumber: payments.vaNumber, qrString: payments.qrString, qrUrl: payments.qrUrl, payUrl: payments.payUrl, expiresAt: payments.expiresAt })
    .from(payments).where(and(eq(payments.kind, 'wallet_topup'), eq(payments.refId, w.id), eq(payments.status, 'pending'))).orderBy(desc(payments.createdAt)) : [];
  return {
    enabled: cfg.enabled, hasPin: !!c?.pinHash,
    wallet: w && { walletNo: w.walletNo, status: w.status, balance: w.balance, currency: w.currency, frozenReason: w.frozenReason },
    kyc: kyc && { status: kyc.status, submittedAt: kyc.submittedAt, rejectReason: kyc.rejectReason, hasIdPhoto: !!kyc.idPhotoKey, hasSelfie: !!kyc.selfieKey, nik: kyc.nik ? `${kyc.nik.slice(0, 4)}••••••••${kyc.nik.slice(-4)}` : null, fullName: kyc.fullName, birthDate: kyc.birthDate },
    limits: { maxBalance: cfg.maxBalance, monthlyTopupLimit: cfg.monthlyTopupLimit, monthlyTopupUsed: usage.month, minTopup: cfg.minTopup },
    pendingTopups,
    transactions: tx.map((t) => ({ id: t.id, type: t.type, amount: t.amount, balanceAfter: t.balanceAfter, description: t.description, createdAt: t.createdAt })),
  };
}

// ======================= Mutasi saldo (selalu di dalam transaksi DB) =======================
async function mutate(tx: Tx, walletId: string, delta: number, type: string, paymentId: string | null, description: string, actorId?: string | null) {
  // Kunci baris dompet: mutasi paralel diproses bergantian, saldo tidak pernah minus (juga dijaga CHECK constraint)
  const [w] = await tx.select().from(wallets).where(eq(wallets.id, walletId)).for('update').limit(1);
  if (!w) throw new HttpError(404, 'Dompet tidak ditemukan');
  const balance = r2(w.balance + delta);
  if (balance < 0) throw new HttpError(409, `Saldo tidak cukup (saldo ${w.balance.toLocaleString('id-ID')})`);
  await tx.update(wallets).set({ balance, updatedAt: new Date() }).where(eq(wallets.id, w.id));
  await tx.insert(walletTransactions).values({ walletId: w.id, type, amount: r2(delta), balanceAfter: balance, paymentId, description, createdBy: actorId ?? null });
  return { before: w.balance, after: balance, wallet: w };
}

// ======================= Top-up =======================
export async function createTopup(customerId: string, amount: number, method: 'va' | 'qris', bank: VaBank | null) {
  const cfg = await walletConfig();
  if (!cfg.enabled) throw new HttpError(403, 'Dompet sedang tidak tersedia');
  const w = await walletOf(customerId);
  if (!w) throw new HttpError(409, 'Dompet belum aktif. Selesaikan KYC dompet terlebih dahulu');
  if (w.status !== 'active') throw new HttpError(423, 'Dompet dibekukan. Hubungi Helpdesk');
  if (!Number.isInteger(amount) || amount < cfg.minTopup) throw new HttpError(400, `Top-up minimal ${cfg.minTopup.toLocaleString('id-ID')}`);
  const usage = await topupUsage(w.id);
  if (w.balance + usage.pending + amount > cfg.maxBalance) throw new HttpError(409, `Melebihi saldo maksimum ${cfg.maxBalance.toLocaleString('id-ID')} (saldo ${w.balance.toLocaleString('id-ID')}, top-up menunggu ${usage.pending.toLocaleString('id-ID')})`);
  if (usage.month + amount > cfg.monthlyTopupLimit) throw new HttpError(409, `Melebihi batas top-up bulan ini (${cfg.monthlyTopupLimit.toLocaleString('id-ID')}; terpakai ${usage.month.toLocaleString('id-ID')})`);
  const [c] = await db.select().from(customers).where(eq(customers.id, customerId));
  const [ho] = await db.select({ id: branches.id }).from(branches).where(eq(branches.type, 'head_office')).limit(1);
  const paymentNo = await nextPaymentNo(db);
  const charge = await getPaymentGateway('ID').createCharge({ paymentNo, amount, method, bank, customerName: c.fullName, customerPhone: c.phone ? e164(c.phone, 'ID') : null, customerEmail: c.email, currency: 'IDR', returnUrl: `${webUrl()}/?akun=dompet` });
  const [p] = await db.insert(payments).values({
    paymentNo, kind: 'wallet_topup', refId: w.id, refNo: w.walletNo, branchId: ho.id, amount, method, status: 'pending', channel: 'gateway',
    vaNumber: charge.vaNumber, bank: charge.bank, qrString: charge.qrString, qrUrl: charge.qrUrl, payUrl: charge.payUrl ?? null, gatewayRef: charge.gatewayRef, expiresAt: charge.expiresAt,
  }).returning();
  return p;
}

/** Top-up lunas (dipanggil confirmPayment di dalam transaksinya) -> saldo bertambah. Idempoten per pembayaran. */
onWalletTopupPaid(async (tx, p) => {
  const [dup] = await tx.select({ id: walletTransactions.id }).from(walletTransactions).where(and(eq(walletTransactions.paymentId, p.id), eq(walletTransactions.type, 'topup'))).limit(1);
  if (dup) return;
  const { after, wallet } = await mutate(tx, p.refId, p.amount, 'topup', p.id, `Top-up ${p.paymentNo} (${p.method.toUpperCase()})`);
  const cfg = await walletConfig();
  // Dana sudah masuk: tetap dikreditkan (milik nasabah), tetapi ditandai bila melewati batas / dompet beku
  if (after > cfg.maxBalance || wallet.status !== 'active') {
    await tx.update(payments).set({ note: `PERLU DICEK: saldo dompet ${after.toLocaleString('id-ID')} ${wallet.status !== 'active' ? '(dompet dibekukan)' : `melebihi batas ${cfg.maxBalance.toLocaleString('id-ID')}`} — kembalikan kelebihan` }).where(eq(payments.id, p.id));
  }
  await notifyWallet(tx, wallet.customerId, `Top-up dompet Masri-M ${p.amount.toLocaleString('id-ID')} berhasil (${p.paymentNo}). Saldo sekarang ${after.toLocaleString('id-ID')}.`);
});

async function notifyWallet(tx: Tx, customerId: string, text: string) {
  const [c] = await tx.select({ phone: customers.phone }).from(customers).where(eq(customers.id, customerId));
  if (c?.phone) await tx.insert(notificationOutbox).values({ channel: 'whatsapp', recipient: c.phone.replace(/\D/g, ''), template: 'wallet', subject: 'Dompet Masri-M', body: text, refType: 'wallet', refId: customerId });
}

// ======================= PIN =======================
export async function checkPin(customerId: string, pin: string) {
  const [c] = await db.select().from(customers).where(eq(customers.id, customerId));
  if (!c.pinHash) throw new HttpError(409, 'Buat PIN transaksi terlebih dahulu (Akun Saya → Keamanan)');
  if (c.pinLockedUntil && c.pinLockedUntil > new Date()) throw new HttpError(429, `PIN terkunci. Coba lagi dalam ${Math.ceil((c.pinLockedUntil.getTime() - Date.now()) / 60_000)} menit, atau atur ulang PIN di menu Keamanan`);
  if (!/^\d{6}$/.test(pin) || !(await verifyPassword(pin, c.pinHash))) {
    const [a] = await db.update(customers).set({ pinFailedCount: sql`${customers.pinFailedCount} + 1` }).where(eq(customers.id, c.id)).returning({ n: customers.pinFailedCount });
    if ((a?.n ?? 0) >= PIN_MAX_FAILS) {
      await db.update(customers).set({ pinFailedCount: 0, pinLockedUntil: new Date(Date.now() + PIN_LOCK_MIN * 60_000) }).where(eq(customers.id, c.id));
      throw new HttpError(429, `PIN salah ${PIN_MAX_FAILS} kali. PIN terkunci ${PIN_LOCK_MIN} menit`);
    }
    throw new HttpError(400, `PIN salah. Sisa percobaan ${PIN_MAX_FAILS - (a?.n ?? 0)}`);
  }
  if (c.pinFailedCount) await db.update(customers).set({ pinFailedCount: 0 }).where(eq(customers.id, c.id));
}

// ======================= Bayar dari dompet =======================
type PayTarget = { kind: 'order'; orderId: string } | { kind: 'installment'; creditId: string; amount: number };

/**
 * Bayar pesanan / angsuran dari saldo: saldo dipotong & pembayaran dikonfirmasi lewat jalur yang sama dengan
 * VA/QRIS (alokasi angsuran, status pesanan, jurnal) — semuanya dalam SATU transaksi database.
 */
export async function payFromWallet(customerId: string, customerIds: string[], phone: string, target: PayTarget, pin: string) {
  const cfg = await walletConfig();
  if (!cfg.enabled) throw new HttpError(403, 'Dompet sedang tidak tersedia');
  const w = await walletOf(customerId);
  if (!w) throw new HttpError(409, 'Dompet belum aktif');
  if (w.status !== 'active') throw new HttpError(423, 'Dompet dibekukan. Hubungi Helpdesk');
  await checkPin(customerId, pin);

  return db.transaction(async (tx) => {
    let kind: 'order' | 'installment', refId: string, refNo: string, branchId: string, amount: number;
    if (target.kind === 'order') {
      const [o] = await tx.select().from(orders).where(eq(orders.id, target.orderId)).for('update').limit(1);
      const mine = o && (customerIds.includes(o.customerId ?? '') || (o.recipientPhone ?? '').replace(/\D/g, '') === phone.replace(/\D/g, ''));
      if (!o || !mine) throw new HttpError(404, 'Pesanan tidak ditemukan');
      if (o.status !== 'awaiting_payment') throw new HttpError(409, 'Pesanan tidak sedang menunggu pembayaran');
      if (o.currency !== w.currency) throw new HttpError(409, 'Mata uang pesanan berbeda dengan dompet');
      kind = 'order'; refId = o.id; refNo = o.orderNo; branchId = o.branchId; amount = o.total;
      // Tagihan VA/QRIS lain untuk pesanan ini tidak berlaku lagi
      await tx.update(payments).set({ status: 'cancelled', note: 'Dibayar dari dompet' }).where(and(eq(payments.kind, 'order'), eq(payments.refId, o.id), eq(payments.status, 'pending')));
    } else {
      const [a] = await tx.select().from(creditApplications).where(eq(creditApplications.id, target.creditId)).for('update').limit(1);
      if (!a || !customerIds.includes(a.customerId)) throw new HttpError(404, 'Pembiayaan tidak ditemukan');
      if (a.status !== 'active') throw new HttpError(409, 'Pembiayaan tidak aktif');
      const pos = await creditPosition(a.id, tx);
      const { rows: [pend] } = await tx.execute<{ v: string | null }>(sql`select sum(amount + ibra_amount) v from payments where kind = 'installment' and ref_id = ${a.id} and status = 'pending'`);
      const allowed = r2(pos.outstanding - Number(pend?.v ?? 0));
      if (!(target.amount > 0) || target.amount - allowed > 0.009) throw new HttpError(400, `Nominal harus antara 1 dan ${allowed.toLocaleString('id-ID')}`);
      kind = 'installment'; refId = a.id; refNo = a.contractNo ?? a.appNo; branchId = a.branchId; amount = r2(target.amount);
    }
    const paymentNo = await nextPaymentNo(tx);
    const [p] = await tx.insert(payments).values({ paymentNo, kind, refId, refNo, branchId, amount, method: 'wallet', status: 'pending', channel: 'wallet', gatewayRef: w.walletNo }).returning();
    const { after } = await mutate(tx, w.id, -amount, 'payment', p.id, `Bayar ${kind === 'order' ? 'pesanan' : 'angsuran'} ${refNo} (${paymentNo})`);
    const paid = await confirmPayment(paymentNo, null, w.walletNo, tx);
    if (paid.status !== 'paid' || (paid.note ?? '').startsWith('PERLU DICEK')) throw new HttpError(409, 'Pembayaran tidak dapat diterapkan. Saldo tidak dipotong');
    return { paymentNo, amount, balance: after };
  });
}

// ======================= KYC dompet =======================
export async function kycDraft(customerId: string) {
  const [k] = await db.select().from(walletKyc).where(eq(walletKyc.customerId, customerId)).orderBy(desc(walletKyc.createdAt)).limit(1);
  if (k && (k.status === 'draft' || k.status === 'rejected')) {
    if (k.status === 'rejected') { const [n] = await db.insert(walletKyc).values({ customerId, nik: k.nik, fullName: k.fullName, birthDate: k.birthDate }).returning(); return n; }
    return k;
  }
  if (k && k.status === 'submitted') throw new HttpError(409, 'KYC dompet sedang diperiksa');
  if (k && k.status === 'approved') throw new HttpError(409, 'KYC dompet sudah disetujui');
  const [n] = await db.insert(walletKyc).values({ customerId }).returning();
  return n;
}

export async function submitKyc(customerId: string, data: { nik: string; fullName: string; birthDate: string }) {
  const k = await kycDraft(customerId);
  if (!k.idPhotoKey || !k.selfieKey) throw new HttpError(400, 'Unggah foto KTP dan selfie memegang KTP');
  // NIK yang sama tidak boleh dipakai akun (nomor HP) lain — cegah pengambilalihan identitas
  const others = await db.select({ id: customers.id, phone: customers.phone }).from(customers).where(eq(customers.nik, data.nik));
  const [me] = await db.select({ phone: customers.phone }).from(customers).where(eq(customers.id, customerId));
  const digits = (s: string | null) => (s ?? '').replace(/\D/g, '').replace(/^0/, '62');
  if (others.some((o) => o.id !== customerId && digits(o.phone) !== digits(me.phone))) throw new HttpError(409, 'NIK sudah terdaftar pada nomor HP lain. Hubungi cabang');
  const [dup] = await db.select({ id: walletKyc.id }).from(walletKyc).where(and(eq(walletKyc.nik, data.nik), inArray(walletKyc.status, ['submitted', 'approved']), sql`${walletKyc.customerId} <> ${customerId}`)).limit(1);
  if (dup) throw new HttpError(409, 'NIK sudah dipakai untuk dompet lain');
  await db.update(walletKyc).set({ ...data, status: 'submitted', submittedAt: new Date() }).where(eq(walletKyc.id, k.id));
  const reviewers = await db.select({ id: users.id }).from(users).where(and(eq(users.status, 'active'), eq(users.roleCode, 'biz-mgr')));
  if (reviewers.length) await db.insert(notifications).values(reviewers.map((u) => ({ userId: u.id, title: 'KYC dompet baru', body: `${data.fullName} mengajukan aktivasi dompet. Periksa di menu KYC Dompet.` })));
}

/** Nomor dompet = turunan nomor nasabah (unik, tidak bentrok saat disetujui bersamaan). */
const walletNoFor = (customerNo: string) => `DMP-${customerNo.replace(/[^A-Za-z0-9]/g, '')}`.slice(0, 24);

export async function reviewKyc(actor: AuthUser, id: string, decision: 'approve' | 'reject', reason?: string) {
  return db.transaction(async (tx) => {
    const [k] = await tx.select().from(walletKyc).where(eq(walletKyc.id, id)).for('update').limit(1);
    if (!k) throw new HttpError(404, 'Pengajuan tidak ditemukan');
    if (k.status !== 'submitted') throw new HttpError(409, `Pengajuan berstatus ${k.status}`);
    if (decision === 'reject') {
      if (!reason?.trim()) throw new HttpError(400, 'Isi alasan penolakan');
      await tx.update(walletKyc).set({ status: 'rejected', reviewedBy: actor.id, reviewedAt: new Date(), rejectReason: reason.trim() }).where(eq(walletKyc.id, id));
      await notifyWallet(tx, k.customerId, `Pengajuan dompet Masri-M belum dapat disetujui: ${reason.trim()}. Silakan perbaiki & ajukan ulang di Akun Saya → Dompet.`);
      return { status: 'rejected' };
    }
    await tx.update(walletKyc).set({ status: 'approved', reviewedBy: actor.id, reviewedAt: new Date(), rejectReason: null }).where(eq(walletKyc.id, id));
    const [c] = await tx.select().from(customers).where(eq(customers.id, k.customerId));
    if (!(await walletOf(k.customerId, tx))) await tx.insert(wallets).values({ customerId: k.customerId, walletNo: walletNoFor(c.customerNo) });
    // Lengkapi data identitas nasabah bila masih kosong (tidak menimpa data KYC pembiayaan)
    await tx.update(customers).set({
      nik: c.nik ?? k.nik, birthDate: c.birthDate ?? k.birthDate, fullName: c.fullName === 'Nasabah Masri-M' ? k.fullName! : c.fullName,
    }).where(eq(customers.id, k.customerId));
    await notifyWallet(tx, k.customerId, 'Selamat, dompet Masri-M Anda sudah aktif. Top-up dan bayar pesanan/angsuran dari Akun Saya → Dompet.');
    return { status: 'approved' };
  }).finally(() => { processOutbox(10).catch(() => undefined); });
}

export async function setWalletFrozen(actor: AuthUser, walletNo: string, frozen: boolean, reason?: string) {
  const [w] = await db.update(wallets).set({ status: frozen ? 'frozen' : 'active', frozenReason: frozen ? (reason ?? 'Dibekukan petugas') : null, updatedAt: new Date() })
    .where(eq(wallets.walletNo, walletNo)).returning();
  if (!w) throw new HttpError(404, 'Dompet tidak ditemukan');
  void actor;
  return w;
}

