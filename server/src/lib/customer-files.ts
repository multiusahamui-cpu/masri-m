/**
 * File milik nasabah (selfie/avatar, dokumen KYC dompet) — selalu di bucket PRIVAT, disajikan lewat API
 * setelah cek kepemilikan / peran staf. Tipe dicek dari isi file (bukan nama/header).
 */
import crypto from 'node:crypto';
import type { Response } from 'express';
import { HttpError } from './http.js';
import { getStorage, sniffType } from './storage.js';

export const CUSTOMER_IMAGE_MAX = 5 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Simpan gambar nasabah; kembalikan storage key. Hanya JPG/PNG/WEBP, maks. 5 MB. */
export async function putCustomerImage(customerId: string, kind: string, data: unknown) {
  if (!Buffer.isBuffer(data) || data.length === 0) throw new HttpError(400, 'File gambar kosong');
  if (data.length > CUSTOMER_IMAGE_MAX) throw new HttpError(413, 'Ukuran gambar maksimal 5 MB');
  const type = sniffType(data);
  if (!type || !EXT[type]) throw new HttpError(400, 'Format gambar harus JPG, PNG, atau WEBP');
  const key = `customer/${customerId}/${kind}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${EXT[type]}`;
  await getStorage().put(key, data, type);
  return { key, type };
}

/** Kirim gambar privat ke browser (tidak di-cache bersama, tidak bisa disematkan situs lain). */
export async function sendCustomerImage(res: Response, key: string) {
  const data = await getStorage().get(key);
  res.set({
    'Content-Type': sniffType(data) ?? 'application/octet-stream', 'Content-Length': String(data.length),
    'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.end(data);
}
