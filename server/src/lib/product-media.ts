/**
 * Foto produk: disimpan di penyimpanan Masri-M (bukan tautan ke situs lain), disajikan publik lewat
 * /api/public/media/product/<produk>/<file> dengan cache panjang. Hanya awalan "product/" yang publik —
 * file nasabah (KTP, selfie) tetap privat.
 */
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { HttpError } from './http.js';
import { getPublicMediaStorage, getStorage, sniffType } from './storage.js';

export const PRODUCT_IMAGE_MAX = 5 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MEDIA_PREFIX = '/api/public/media/';
/** Path foto produk milik Masri-M (selain URL https eksternal lama). */
export const MEDIA_PATH_RE = /^\/api\/public\/media\/product\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

export async function putProductImage(productId: string, data: unknown) {
  if (!Buffer.isBuffer(data) || data.length === 0) throw new HttpError(400, 'File gambar kosong');
  if (data.length > PRODUCT_IMAGE_MAX) throw new HttpError(413, 'Ukuran gambar maksimal 5 MB');
  const type = sniffType(data);
  if (!type || !EXT[type]) throw new HttpError(400, 'Format gambar harus JPG, PNG, atau WEBP');
  const key = `product/${productId}/${crypto.randomUUID()}.${EXT[type]}`;
  // CDN Cloudflare R2 (bucket publik) bila dikonfigurasi; selain itu penyimpanan utama + /api/public/media
  const cdn = getPublicMediaStorage();
  if (cdn) { await cdn.storage.put(key, data, type); return `${cdn.baseUrl}/${cdn.prefix}${key}`; }
  await getStorage().put(key, data, type);
  return `${MEDIA_PREFIX}${key}`;
}

/** Alamat IP yang tidak boleh dihubungi server (jaringan internal, loopback, metadata cloud, dll.). */
function privateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:') && privateIp(v.slice(7));
}

/**
 * Unduh gambar dari URL publik (https saja) untuk disimpan sebagai foto produk.
 * Pengaman SSRF: host di-resolve dulu & alamat internal ditolak; redirect diikuti manual (maks. 3) dengan cek yang sama.
 */
export async function downloadImage(rawUrl: string): Promise<Buffer> {
  let url = rawUrl;
  for (let hop = 0; hop < 4; hop++) {
    let u: URL;
    try { u = new URL(url); } catch { throw new HttpError(400, 'URL tidak valid'); }
    if (u.protocol !== 'https:') throw new HttpError(400, 'Hanya URL https yang diizinkan');
    const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => []);
    if (!addrs.length) throw new HttpError(400, 'Alamat situs tidak ditemukan');
    if (addrs.some((a) => privateIp(a.address))) throw new HttpError(400, 'Alamat tidak diizinkan');
    const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; MasriM-ProductImage/1.0)', accept: 'image/*' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location')!, u).toString(); continue; }
    if (!res.ok) throw new HttpError(400, `Gambar tidak bisa diunduh (HTTP ${res.status})`);
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > PRODUCT_IMAGE_MAX) throw new HttpError(413, 'Ukuran gambar maksimal 5 MB');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > PRODUCT_IMAGE_MAX) throw new HttpError(413, 'Ukuran gambar maksimal 5 MB');
    return buf;
  }
  throw new HttpError(400, 'Terlalu banyak pengalihan (redirect)');
}
