/**
 * Mode demo (staging) — dua pengaman agar demo nyaman TANPA membocorkan apa pun saat penyedia sungguhan aktif.
 *
 * 1. Nomor HP fiktif skenario demo (awalan 0811-0000…) SELALU ditahan di outbox: tidak pernah dikirim ke
 *    WhatsApp/penyedia mana pun, walaupun Fonnte sudah aktif — nomor itu bisa saja milik orang sungguhan.
 * 2. Kode OTP/MFA boleh tampil di layar ("MODE DEMO") hanya bila:
 *      - dev lokal: ENABLE_DEV_SIMULATION=true, atau
 *      - staging:   DEMO_SHOW_OTP=true DAN ALLOW_INSECURE_PRODUCTION=true (prod-check menolak di production sungguhan)
 *    dan kanalnya belum punya penyedia nyata (WhatsApp tanpa Fonnte / email tanpa SMTP) atau penerimanya nomor demo.
 *    Begitu Fonnte dipasang, kode untuk nomor sungguhan otomatis berhenti tampil dan terkirim via WhatsApp.
 */
import { isProd } from '../env.js';

/** Digit awal nomor fiktif (format tersimpan 62…, tanpa '+'): +62 811-0000-xxxx */
export const DEMO_PHONE_PREFIX = '628110000';
export const isDemoRecipient = (r: string | null | undefined) => !!r && r.replace(/\D/g, '').startsWith(DEMO_PHONE_PREFIX);

export const demoCodesAllowed = () => (isProd
  ? process.env.DEMO_SHOW_OTP === 'true' && process.env.ALLOW_INSECURE_PRODUCTION === 'true'
  : process.env.ENABLE_DEV_SIMULATION === 'true');

const whatsappLive = () => (process.env.WHATSAPP_PROVIDER ?? 'log').toLowerCase() === 'fonnte' && !!process.env.FONNTE_TOKEN;
const emailLive = () => !!process.env.SMTP_URL;

/** Boleh menampilkan kode verifikasi di layar untuk kanal & penerima ini? */
export function showCodeOnScreen(channel: 'whatsapp' | 'email' | 'totp', recipient?: string | null) {
  if (channel === 'totp' || !demoCodesAllowed()) return false;
  const live = channel === 'whatsapp' ? whatsappLive() : emailLive();
  return !live || isDemoRecipient(recipient);
}

/**
 * 3. Login demo sekali klik (DEMO_LOGIN=true): di halaman pilih peran staf dan Masuk Akun Saya, calon pengguna
 *    langsung masuk sebagai akun contoh yang SUDAH ADA di database — tanpa email/password/kode.
 *    Bawaan mati. Di production hanya bila ALLOW_INSECURE_PRODUCTION=true (staging/demo); prod-check menolaknya
 *    di production sungguhan. Saklar dimatikan = login berjalan ketat seperti biasa.
 */
export const demoLoginAllowed = () => process.env.DEMO_LOGIN === 'true' && (!isProd || process.env.ALLOW_INSECURE_PRODUCTION === 'true');
