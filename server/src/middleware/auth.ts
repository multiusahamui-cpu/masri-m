import { demoLoginAllowed } from '../lib/demo.js';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { branches, users } from '../db/schema.js';
import { SESSION_COOKIE, verifySession } from '../lib/security.js';
import { HttpError } from '../lib/http.js';
import { isProd } from '../env.js';

/** Peran berisiko yang WAJIB Google Authenticator (keputusan pemilik, 5 Des 2026). Peran lain: opsional. */
export const STAFF_TOTP_ROLES = ['super-admin', 'admin', 'finance', 'biz-mgr', 'branch-manager', 'cashier'];
/** Default aktif di production; STAFF_TOTP_REQUIRED=false untuk mematikan (mis. darurat), true untuk dev/tes. */
// Login demo sekali klik aktif: aktivasi Authenticator tidak dipaksakan (akun yang sudah mengaktifkannya tetap diminta kode saat login biasa)
export const staffTotpEnforced = () => !demoLoginAllowed() && (process.env.STAFF_TOTP_REQUIRED ?? (isProd ? 'true' : 'false')) === 'true';


export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  roleCode: string;
  countryCode: string;
  mustChangePassword: boolean;
  branch: { id: string; code: string; name: string; type: 'head_office' | 'branch'; countryCode: string } | null;
  sessionVersion?: number;
  totpEnabled: boolean;
  /** Peran wajib TOTP tetapi belum aktivasi: hanya boleh mengakses /api/auth/* sampai selesai aktivasi. */
  mfaSetupRequired: boolean;
}

/** Ambil user + kantor penempatannya. Mengembalikan null bila tidak ada / tidak aktif. */
export async function loadAuthUser(userId: string): Promise<AuthUser | null> {
  const [row] = await db.select({ u: users, b: branches }).from(users)
    .leftJoin(branches, eq(branches.id, users.branchId))
    .where(eq(users.id, userId)).limit(1);
  if (!row || row.u.status !== 'active') return null;
  const { u, b } = row;
  return {
    id: u.id, email: u.email, fullName: u.fullName, roleCode: u.roleCode,
    countryCode: u.countryCode, mustChangePassword: u.mustChangePassword, sessionVersion: u.sessionVersion,
    totpEnabled: !!u.totpEnabledAt,
    mfaSetupRequired: !u.totpEnabledAt && staffTotpEnforced() && STAFF_TOTP_ROLES.includes(u.roleCode),
    branch: b ? { id: b.id, code: b.code, name: b.name, type: b.type, countryCode: b.countryCode } : null,
  };
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Wajib login. Status user dicek ulang ke DB setiap request agar nonaktif = langsung tertendang. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE];
  const session = token ? verifySession(token) : null;
  if (!session) throw new HttpError(401, 'Sesi tidak valid, silakan login kembali');

  const user = await loadAuthUser(session.sub);
  if (!user) throw new HttpError(401, 'Akun tidak aktif');
  // Password diganti / direset setelah sesi ini dibuat -> sesi lama tidak berlaku lagi
  if ((user.sessionVersion ?? 0) !== session.sv) throw new HttpError(401, 'Sesi berakhir karena password diubah. Silakan login kembali.');
  // Peran wajib TOTP yang belum aktivasi: semua API lain ditolak (aktivasi ada di /api/auth/totp/*)
  if (user.mfaSetupRequired && !req.originalUrl.startsWith('/api/auth/')) throw new HttpError(403, 'Aktifkan Google Authenticator terlebih dahulu (wajib untuk peran Anda)');
  req.user = user;
  next();
}

/** Batasi ke role tertentu. User yang wajib ganti password diblokir sampai menggantinya. */
export const requireRole = (...roleCodes: string[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) throw new HttpError(401, 'Belum login');
  if (req.user.mustChangePassword) throw new HttpError(403, 'Silakan ganti password terlebih dahulu');
  if (!roleCodes.includes(req.user.roleCode)) throw new HttpError(403, 'Anda tidak memiliki akses ke fitur ini');
  next();
};
