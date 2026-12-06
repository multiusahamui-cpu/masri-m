# Masri-M Syariah

**[English](#english)** · **[Bahasa Indonesia](#bahasa-indonesia)**

---

<a id="english"></a>

# 🇬🇧 English

E-commerce for electronics & furniture with **Murabahah** (sharia sale-based) instalment financing, multi-branch
operations, sharia accounting, and a customer wallet — for Indonesia, Malaysia and Brunei.

## Contents

1. [Repository layout](#en-layout)
2. [Running locally](#en-local)
3. [Organisation & roles](#en-roles)
4. [Features](#en-features)
5. [Security](#en-security)
6. [Customer account, profile & wallet](#en-account)
7. [Sharia accounting](#en-accounting)
8. [Integrations](#en-integrations)
9. [Multi-country (ID / MY / BN)](#en-asia)
10. [Virtual Assistant (Claude)](#en-assistant)
11. [Tests](#en-tests)
12. [Deployment](#en-deploy)
13. [API endpoints](#en-api)
14. [Further documentation](#en-docs)

<a id="en-layout"></a>
## 1. Repository layout

pnpm monorepo:

| Folder / file | Contents |
|---|---|
| `/` (root) | Frontend — React 19 + Vite (port **3000**) |
| `server/` | Backend API — Express 5 + Drizzle ORM + PostgreSQL (port **4000**) |
| `docker-compose.yml` | Local development: PostgreSQL 17 (**5433**), Redis 7 (**6380**), Mailpit (**8025**), optional MinIO |
| `docker-compose.prod.yml` | Production stack: Caddy, web, API, PostgreSQL, Redis, MinIO, daily backup |
| `docker-compose.nginx.yml` | Override for a VPS that already runs Nginx on ports 80/443 |
| `docker-compose.r2.yml` | Override to store files in Cloudflare R2 instead of MinIO |
| `deploy/` | Dockerfiles, Caddyfiles, deploy / backup / restore scripts |
| `docs/` | Deployment, sandbox, compliance, hardening and customer-account guides |

> Local Docker ports are deliberately **5433/6380** so they do not clash with a PostgreSQL installed directly on Windows (5432).

<a id="en-local"></a>
## 2. Running locally (Windows 11 + Docker Desktop)

Prerequisites: Node.js 22+, pnpm 10+, Docker Desktop (running).

```powershell
pnpm install                                # 1. dependencies (frontend + server)
pnpm db:up                                  # 2. start PostgreSQL & Redis
copy server\.env.example server\.env        # 3. then edit JWT_SECRET & the Super Admin password
pnpm db:setup                               # 4. tables + base data (roles, countries, business parameters, Super Admin)
pnpm dev:all                                # 5. frontend + backend together
```

Open http://localhost:3000 → **Login Portal** → **Super Admin**, sign in with `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`
from `server\.env` (default `superadmin@masri-m.local` / `GantiSegera#2026`). You are asked to change the password immediately.

**Demo data (local only):** `pnpm db:seed-demo` creates 3 branches, staff per branch, customers, helpdesk tickets, 12 products,
goods receipts and stock transfers (safe to re-run). All demo accounts use password `DemoMasri2026` on the `@masri-m.local` domain:
`helpdesk@`, `bm@` & `bm2@` (Business Manager), `wh@` (Central Warehouse), `sysadmin@`, `acc@` (Bookkeeping), `mkt@` (Marketing),
`ao.jkt@`/`ao.bdg@`/`ao.pyk@` (Account Officer), `ksr.*@` (Cashier), `drv.*@` (Driver), `mc.*@` (Branch Manager), `admin.*@` (Branch Admin).
`pnpm db:seed-asia` adds Kuala Lumpur & Bandar Seri Begawan branches. Never run demo seeds in production (they refuse).

| Command | Purpose |
|---|---|
| `pnpm dev` / `pnpm dev:server` | Frontend only / backend only |
| `pnpm test` | Automated API tests (needs PostgreSQL from docker-compose) |
| `pnpm typecheck` | TypeScript check, frontend + backend |
| `pnpm db:generate` | Create a migration after editing `server/src/db/schema.ts` |
| `pnpm db:migrate` | Apply migrations |
| `pnpm db:seed` | Re-apply base data (idempotent; edited parameters are kept) |
| `pnpm --filter masrim-server db:studio` | Drizzle Studio |
| `pnpm db:down` | Stop containers (data stays in volumes) |

Full database reset: `docker compose down -v`, then `pnpm db:up` and `pnpm db:setup`.

<a id="en-roles"></a>
## 3. Organisation & roles

| Office | Role | Responsibility |
|---|---|---|
| **Head office** (one) | Super Admin | Business parameters, offices & branches, internal users |
| | Business Manager | Credit decisions; Problem Status for all branches; **wallet KYC review** |
| | Central Helpdesk | **Single point of contact**, escalates to Branch Admin |
| | Central Warehouse, System Admin, Bookkeeping, Marketing | Head-office operations |
| **Branch** (many) | Branch Manager | Leads the branch and its Account Officers |
| | Branch Admin | Branch buffer stock, shipments, operating expenses, escalations |
| | Account Officer | Customer survey & verification |
| Head office / branch | Delivery, Cashier | Can be placed in either |

Every internal user belongs to exactly one office; mismatched placements are rejected (e.g. a Branch Admin at head office).

<a id="en-features"></a>
## 4. Features

### Single-door helpdesk
Customers contact the **Central Helpdesk** → ticket with an SLA target (`helpdesk.sla_hours`) → escalation to the **Branch Admin**
(copied automatically to the Branch Manager and Business Manager) → branch marks it done → Helpdesk confirms with the customer →
**Resolved** → **Closed**. **Problem Status** shows KPIs, overdue SLAs and drill-down to every ticket.

### Product catalogue & multi-location stock
- System Admin manages products (SKU, category, specs, size & weight for shipping, warranty) and **cash prices per country**.
- **Instalment prices are calculated, not typed**: `sale price = (cash price − down payment) × (1 + margin per tenor)`.
- Stock per location (head-office warehouse + each branch buffer): **physical**, **reserved**, **available**, low-stock threshold.
- Every movement goes through an append-only **stock card**: receipts, transfers, stock-takes, reservations, issues.
- Flow: goods receipt (warehouse) → branch request → Branch Manager approval → dispatch → branch receipt (differences must be noted) → stock-take.

### Murabahah financing (end to end)

| Step | Who | Notes |
|---|---|---|
| Application | Customer (online, **signed in + MFA**) / AO / Branch Manager | Product, tenor & down payment (live simulation), ID data, income, nearest branch |
| AO assignment | Branch Manager | |
| KYC check & field survey | AO | ID, selfie, family card, proof of income & address; residence, verified income, other debts, character score, photos |
| Recommendation | AO | Approve / decline + tenor & down payment; **debt-service ratio** checked (`credit.max_dsr_pct`) |
| Branch review | Branch Manager | Forward / return / decline |
| **Credit decision** | **Business Manager** | Above `credit.bizmgr_approval_limit` **two BM votes** (committee) are required |
| Stock reservation | automatic | Branch stock, or the head-office warehouse if empty |
| Contract & down payment | AO / Branch Manager / Cashier | Down payment at the cashier or online (VA/QRIS) |
| Handover | Branch Admin | Stock issued; a **fixed instalment schedule** starts next month |

Customers can check status on the website with the application number + phone number (name masked).

### Cash orders, 3 delivery modes & payments
- **Checkout** without an account (name & phone), VA / QRIS / pay at cashier. Stock is reserved and released if unpaid within `order.payment_expiry_hours`.
- **Delivery** is created when an order is paid or a contract is signed:

| Mode | Handled by | Flow |
|---|---|---|
| Masri-M fleet (same city) | Branch Admin / Warehouse → Driver | Schedule → depart → proof of delivery (name, note, photo) |
| Partner courier (JNE, J&T, SiCepat, …) | Branch Admin / Warehouse | Booking → waybill → status from the courier |
| Self pick-up | Location staff | **6-digit pick-up code** shown only to the customer; staff match code + ID |

- Delivered goods **activate the Murabahah instalments** (or complete the order). Shipping fees are calculated server-side.
- **Cashier**: instalments (oldest first; late fees recorded separately as charity), orders, daily cash report.
- **Collection** sorted by days past due; **Payments & NPL** shows outstanding by collectability per branch.
- Scheduled jobs (every 5 min): expire unpaid orders and bills, cancel approvals not signed within `credit.approval_valid_days`.

### Branch finance & after-sales

| Feature | Flow |
|---|---|
| **Operating expenses** | Branch Admin requests → Branch Manager approves (above `finance.expense_mc_limit` → Business Manager) → paid in cash or by transfer |
| **Cashier shifts** | Open (float) → all cash transactions recorded → close: count, variance (note above tolerance), bank deposit → Branch Manager verifies |
| **Ta'zir (late fee)** | Applied once per late instalment after the grace period; booked as **charity fund**, never income; can be waived by Branch Manager/BM |
| **Early settlement & ibra'** | Outstanding minus rebate on unearned margin. At the cashier, or by the customer **from My Account with MFA** |
| **Refunds** | Paid but undelivered orders / contracts → approval → order/contract and shipment cancelled, stock released → cashier pays |
| **Returns** | Damaged / wrong / defective → approval → goods received back → replacement, refund, or repair |
| **Receipts & vouchers** | Printable receipts (amount in words) for every payment; payment vouchers for expenses & refunds |

### Operations & marketing
Supplier payables per invoice, bank reconciliation (CSV import from BCA / Mandiri / BSI), quarantine for damaged goods
(repair / supplier claim / write-off), **iqalah** (contract cancellation after handover), split shipments, promo codes, homepage banners,
featured products, and WhatsApp/email campaigns (only to customers who opted in) with effectiveness reports.

<a id="en-security"></a>
## 5. Security

**Staff**
- JWT session in an httpOnly cookie (8 h); account locked for 15 min after 5 failed attempts; password ≥ 10 characters with upper, lower and digit.
- **Google Authenticator (TOTP) is mandatory** for Super Admin, System Admin, Bookkeeping, Business Manager, Branch Manager and Cashier
  (optional for other roles, via **Account Security** in the sidebar). Setup by QR + 10 single-use backup codes; codes cannot be replayed;
  wrong codes count towards the lock-out. Super Admin can reset a staff member's authenticator. Controlled by `STAFF_TOTP_REQUIRED` (default on in production).
- TOTP secrets are stored encrypted (AES-256-GCM with an HKDF-derived key).
- Audit log for logins, user and parameter changes (before/after), and every staff view of wallet KYC photos.

**Platform**
- Rate limiting on login and public endpoints, Origin check on state-changing requests, strict security headers (CSP, HSTS, frame-deny).
- OTP / MFA codes are sent ahead of other notifications and masked in the database once delivered.
- The API refuses to start in production with dangerous settings (mock gateway, sample secrets, no HTTPS, no WhatsApp) unless staging mode is set explicitly.
- Branch isolation, double-payment protection, database constraints, read-only containers: see [docs/HARDENING.md](docs/HARDENING.md).

<a id="en-account"></a>
## 6. Customer account, profile & wallet

Details and operational procedures: **[docs/AKUN-NASABAH.md](docs/AKUN-NASABAH.md)**.

**Sign-in**
- Mobile number + **password**. On a new device a code is required via the customer's chosen **MFA method**:
  WhatsApp (default), verified email, or Google Authenticator. Devices can be marked as trusted (180 days).
- Existing customers who used WhatsApp codes must create a password at their next sign-in.
- **Forgot password** is two-factor: WhatsApp code + the chosen factor (email/authenticator), then all old sessions and trusted devices are revoked.
- Sessions can be revoked ("sign out of all devices").

**Actions that require MFA (no PIN):** changing password / PIN / MFA method / email, **online financing applications**
(must be signed in; the application phone must match the account; a session created with a code in the last 10 minutes counts),
**early settlement** (only from My Account or at the cashier — the public tracking page refuses), and wallet KYC.

**Transaction PIN** (6 digits; sequences, repeats and birth dates rejected) is used **only** to pay from the wallet; 5 wrong attempts lock it for 30 minutes.

**My Account tabs:** summary, financing (schedule, history, contract download, receipts, pay instalments), orders, **wallet**,
**profile** (selfie, personal data, ID-card address vs. residential address, GPS location with consent), and **security**.

**Masri-M Wallet** (closed loop — pay Masri-M orders & instalments only, no cash-out or transfers)
- Wallet KYC, separate from financing KYC: ID-card photo + selfie holding the ID, reviewed by the **Business Manager** (menu *Wallet KYC*).
- Top-up via VA / QRIS; limits in Business Parameters: max balance **IDR 20 million**, monthly top-ups **IDR 40 million**, minimum top-up.
- Every balance change is written to a ledger (`wallet_transactions`); balances cannot go negative, even under concurrent payments.
- Accounting account **2204 Customer Wallet Deposits** (liability). Business Manager can freeze/unfreeze wallets.
- ⚠️ Holding customer funds may fall under Bank Indonesia e-money regulation — confirm before opening to the public.

<a id="en-accounting"></a>
## 7. Sharia accounting (Bookkeeping role)

Every operational transaction is journalled automatically — no double entry by hand:

| Transaction | Journal |
|---|---|
| Goods receipt | Inventory / Accounts payable |
| Stock transfer | Goods in transit on dispatch → destination inventory on receipt (inter-office account automatic) |
| Cash order payment | Cash·Bank·Gateway / Sales advances; **revenue & COGS recognised when goods leave** |
| Murabahah contract (down payment + shipping) | Cash / Murabahah advances |
| Handover of financed goods | Murabahah receivable + advances / Inventory, shipping income, **deferred margin** |
| Instalment | Cash / Receivable; margin recognised **in proportion to cash received** (PSAK 102) |
| Early settlement | Ibra' reduces deferred margin (not an expense) |
| Ta'zir | **Charity fund** (liability), not income |
| Wallet top-up / payment from wallet | Gateway / **2204 Wallet deposits** · 2204 / receivable or sales advances |

Every journal balances **per office**; differences go to the inter-office account (zero on consolidation). Reports: journal,
general ledger, trial balance, income statement & balance sheet (consolidated + per office), charity fund, receivable
reconciliation, chart of accounts, period close — all downloadable as CSV.

<a id="en-integrations"></a>
## 8. Integrations

Every integration has a **mock** mode for development; switch on by filling `server/.env` and restarting.

| Need | Variables | Notes |
|---|---|---|
| **Midtrans** (VA BCA/BNI/BRI/Permata, QRIS) | `PAYMENT_PROVIDER=midtrans`, `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION` | Notification URL `https://domain/api/webhooks/midtrans`; SHA512 signature **and** re-check against the status API; amount must match exactly |
| **Biteship** (JNE, J&T, TIKI, SiCepat, …) | `SHIPPING_PROVIDER=biteship`, `BITESHIP_API_KEY`, `BITESHIP_WEBHOOK_TOKEN` | Needs branch postcodes; webhook `https://domain/api/webhooks/biteship/<token>` |
| **WhatsApp** (Fonnte) | `WHATSAPP_PROVIDER=fonnte`, `FONNTE_TOKEN` | Sign-in & MFA codes, notifications. Use a dedicated number |
| **Email** | `SMTP_URL`, `MAIL_FROM` | Locally: Mailpit at http://localhost:8025 |
| **File storage** | `STORAGE_DRIVER=local` or `s3` + `S3_ENDPOINT`, `S3_BUCKET`, `S3_PREFIX`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | MinIO or Cloudflare R2 (`docker-compose.r2.yml`). **Bucket must be private** (ID photos) |
| **Rate limit** | `REDIS_URL` | Falls back to process memory |
| **Links in messages** | `PUBLIC_WEB_URL` | |
| **Malaysia** | `PAYMENT_PROVIDER_MY=billplz`, `SHIPPING_PROVIDER_MY=easyparcel` | FPX/cards/e-wallets; Pos Laju, J&T, City-Link, … |

**Automatic customer notifications** (WhatsApp + email if available): order + payment instructions, payment received, delivery
schedule, waybill, pick-up code, goods received, financing status, instalment reminders (D-3 / D / D+1), refunds, wallet events.
Messages go through an *outbox* and are retried automatically; monitor them in **Super Admin → Customer Notifications**.

**Attachments:** files are checked by content (JPG/PNG/WEBP/PDF, max 8 MB; customer images max 5 MB), large photos are resized
in the browser, and only authorised users can open them.

**Local simulation:** with `ENABLE_DEV_SIMULATION=true`, the tracking page can mark VA/QRIS as paid and OTP codes are shown on
screen when `WHATSAPP_PROVIDER=log`. **Never enable on a public server.**

<a id="en-asia"></a>
## 9. Multi-country: Indonesia, Malaysia, Brunei

Customers choose country & language with the 🌐 button (Bahasa Indonesia, Bahasa Melayu, English). Catalogue, prices, branches,
payment methods, phone formats (+62/+60/+673) and postcodes follow the country; customer pages, WhatsApp/email and contracts use
the customer's language. The staff dashboard is in Bahasa Indonesia.

| | Indonesia | Malaysia | Brunei |
|---|---|---|---|
| Currency & tax | IDR · VAT (PPN) | MYR · SST (inclusive) | BND · no sales tax |
| Online payment | Midtrans (VA, QRIS) | Billplz (FPX, cards, e-wallets) | cashier / bank transfer |
| Partner courier | Biteship | EasyParcel | own fleet & pick-up |
| Accounting | reports per country, single currency | | |

New country: Super Admin → Business Parameters → copy from ID → review → activate → create branches & prices.
Default MY/BN values must be reviewed by local sharia, legal and tax advisers before go-live.

<a id="en-assistant"></a>
## 10. Virtual Assistant (Claude)

The website chat calls **Claude (Anthropic)** from the backend (`POST /api/assistant/chat`); the API key lives only in `server/.env`.
Set `ANTHROPIC_API_KEY` (optional `ASSISTANT_MODEL`). Without a key the site still works and the chat shows WhatsApp CS & tracking links.

Tools (only public data): product search, official Murabahah simulation, policies, application status (application no. + phone),
order tracking (order no. + phone), and creating a helpdesk ticket after the customer confirms. Safeguards: no pick-up codes or VA
numbers sent to the model, per-IP limits, daily token budget (`assistant.*`), usage monitoring in **Super Admin → Virtual Assistant**.

<a id="en-tests"></a>
## 11. Tests

`pnpm test` (Vitest) recreates the `masrim_test` database and runs **69 tests**: Murabahah flow, finance & after-sales,
accounting invariants (balanced journals, balance sheet, PSAK 102), staff TOTP, customer password/MFA/step-up/PIN, profile,
wallet (KYC, top-up, PIN payments, concurrency, journals), Malaysia/Brunei, and Midtrans/Biteship/Fonnte against fake servers.
Docker Desktop must be running locally.

<a id="en-deploy"></a>
## 12. Deployment

Full guide: **[docs/DEPLOY.md](docs/DEPLOY.md)**.

**Workflow used by the team:** push to `main` → on the server, `git pull` through a **read-only deploy key** → `./deploy/deploy.sh`
(backup → pull → build → health check over HTTPS → automatic rollback on failure; restarts Caddy when a Caddyfile changes).

**Current staging:** https://masrim.digitalcoop.id on VPS2, folder `/opt/masrim`, running with **Docker Compose** behind the host's
Nginx (`COMPOSE_FILE=docker-compose.prod.yml:docker-compose.nginx.yml:docker-compose.r2.yml`). Other apps on that VPS use pm2.

```bash
cd /opt/masrim
docker compose ps                  # status
docker compose logs -f api         # API logs
./deploy/deploy.sh                 # update to the latest main
```

- Configuration: `/opt/masrim/.env` (infrastructure, R2, backup) and `/opt/masrim/server/.env.production` (application secrets & providers).
- Daily backup at 02:00 WIB (database + files), 14 days + 12 monthly copies, weekly restore test, encrypted off-site copy (rclone crypt + age).
- Alerts to `ALERT_WHATSAPP` / `ALERT_EMAIL`: backup older than 26 h, 5xx spikes, failed jobs, stuck notifications, crashes.
- Before go-live: `node dist/db/disable-demo.js --yes` (disables `@masri-m.local` test accounts) and the checklist in DEPLOY.md.

<a id="en-api"></a>
## 13. API endpoints

| Method | Path | Access |
|---|---|---|
| POST | `/api/auth/{login,login/totp,logout,change-password,logout-all}` | public / signed in |
| GET / POST | `/api/auth/me`, `/api/auth/totp`, `/api/auth/totp/{setup,enable,backup-codes,disable}` | staff |
| GET / POST / PATCH | `/api/admin/users[/:id]`, `/api/admin/users/:id/{reset-password,reset-totp}` | Super Admin |
| GET / PUT / POST | `/api/admin/{config,roles,countries,stats,audit-logs,branches,notifications/*,assistant/usage}` | Super Admin |
| GET | `/api/config/public?country=`, `/api/catalog/*`, `/api/public/payment-options` | public |
| GET / POST | `/api/helpdesk/*`, `/api/notifications/*`, `/api/customers` | staff (scoped) |
| GET / POST | `/api/credit/*`, `/api/inventory/*`, `/api/shipments/*`, `/api/drivers` | staff (by role) |
| GET / POST | `/api/cashier/*`, `/api/orders/*`, `/api/payments`, `/api/shifts/*`, `/api/expenses/*`, `/api/tazir/:id/waive` | cashier & branch |
| GET / POST | `/api/aftersales/*`, `/api/refunds/*`, `/api/returns/*`, `/api/receipts/:paymentNo`, `/api/vouchers/*` | after-sales |
| GET / POST | `/api/accounting/*`, `/api/payables/*`, `/api/bank/*` | Bookkeeping (BM & Branch Manager read) |
| GET / POST | `/api/wallet-admin/kyc[/:id/photo/:kind]`, `/api/wallet-admin/kyc/:id/{approve,reject}` | Business Manager |
| GET / POST | `/api/wallet-admin/wallets`, `/api/wallet-admin/wallets/:walletNo/{freeze,unfreeze}` | BM (freeze), Bookkeeping (view) |
| GET / POST | `/api/files[/:id/content]` | authorised staff |
| POST / GET | `/api/public/{cart/quote,orders,orders/track,receipts/:paymentNo}` | public |
| POST | `/api/public/credit-applications` | **signed-in customer + MFA** |
| GET / POST | `/api/public/credit-applications/{track,position,pay,pay-dp}` | public (application no. + phone; no early settlement) |
| POST | `/api/customer/auth/{login,login/mfa,mfa/resend,forgot,forgot/verify,forgot/complete,request-otp,verify,logout}` | public (customer) |
| GET / POST | `/api/customer/security`, `/api/customer/security/{password/initial,step-up,step-up/verify,password,pin,mfa-method,email/start,email/verify,totp/*,devices/:id/revoke,logout-all}` | customer |
| GET / PATCH / POST | `/api/customer/profile`, `/api/customer/profile/avatar[/remove]` | customer |
| GET / POST | `/api/customer/wallet`, `/api/customer/wallet/{kyc/photo,kyc/photo/:kind,kyc/submit,topup,pay}` | customer |
| GET / PATCH / POST | `/api/customer/{me,orders,credits,credits/:id,credits/:id/pay,credits/:id/pay-dp,credits/:id/contract,receipts/:paymentNo,privacy/*}` | customer |
| POST | `/api/webhooks/{midtrans,billplz}`, `/api/webhooks/biteship/:token` | payment gateway / courier |
| GET / POST | `/api/assistant/{status,chat}` | public |
| GET | `/api/health`, `/api/health/details` (header `x-monitor-token`) | monitoring |

<a id="en-docs"></a>
## 14. Further documentation

[docs/DEPLOY.md](docs/DEPLOY.md) (server, HTTPS, backup, monitoring) ·
[docs/AKUN-NASABAH.md](docs/AKUN-NASABAH.md) (customer security, profile, wallet) ·
[docs/SANDBOX.md](docs/SANDBOX.md) (provider sandbox accounts & end-to-end checklist) ·
[docs/MIGRASI-KONTRAK.md](docs/MIGRASI-KONTRAK.md) (migrating running contracts & opening balances from the manual system) ·
[docs/PENGADAAN-PEMBAYARAN.md](docs/PENGADAAN-PEMBAYARAN.md) (purchase orders, payment orders & approvals) ·
[docs/KEPATUHAN.md](docs/KEPATUHAN.md) (legal, sharia board, data protection) ·
[docs/HARDENING.md](docs/HARDENING.md) · [ROADMAP.md](ROADMAP.md) ·
`docs/Panduan-Pengguna-Masri-M.docx` (user guide) · `docs/Arsitektur-Teknis-Masri-M.docx` (technical architecture).
The docs folder is written in Bahasa Indonesia.

---

<a id="bahasa-indonesia"></a>

# 🇮🇩 Bahasa Indonesia

E-commerce elektronik & furnitur dengan pembiayaan cicilan **Murabahah** (jual beli syariah), operasional multi-cabang,
akuntansi syariah, dan dompet nasabah — untuk Indonesia, Malaysia, dan Brunei.

## Daftar isi

1. [Struktur repositori](#id-layout)
2. [Menjalankan di lokal](#id-local)
3. [Organisasi & role](#id-roles)
4. [Fitur](#id-features)
5. [Keamanan](#id-security)
6. [Akun nasabah, profil & dompet](#id-account)
7. [Akuntansi syariah](#id-accounting)
8. [Integrasi](#id-integrations)
9. [Multi-negara (ID / MY / BN)](#id-asia)
10. [Asisten Virtual (Claude)](#id-assistant)
11. [Tes](#id-tests)
12. [Deploy](#id-deploy)
13. [Endpoint API](#id-api)
14. [Dokumentasi lain](#id-docs)

<a id="id-layout"></a>
## 1. Struktur repositori

Monorepo pnpm:

| Folder / file | Isi |
|---|---|
| `/` (root) | Frontend — React 19 + Vite (port **3000**) |
| `server/` | Backend API — Express 5 + Drizzle ORM + PostgreSQL (port **4000**) |
| `docker-compose.yml` | Pengembangan lokal: PostgreSQL 17 (**5433**), Redis 7 (**6380**), Mailpit (**8025**), MinIO opsional |
| `docker-compose.prod.yml` | Produksi: Caddy, web, API, PostgreSQL, Redis, MinIO, cadangan harian |
| `docker-compose.nginx.yml` | Tambahan untuk VPS yang sudah memakai Nginx di port 80/443 |
| `docker-compose.r2.yml` | Tambahan agar file disimpan di Cloudflare R2, bukan MinIO |
| `deploy/` | Dockerfile, Caddyfile, skrip deploy / cadangan / restore |
| `docs/` | Panduan deploy, sandbox, kepatuhan, hardening, dan akun nasabah |

> Port Docker lokal sengaja **5433/6380** agar tidak bentrok dengan PostgreSQL yang terpasang langsung di Windows (5432).

<a id="id-local"></a>
## 2. Menjalankan di lokal (Windows 11 + Docker Desktop)

Prasyarat: Node.js 22+, pnpm 10+, Docker Desktop (sudah berjalan).

```powershell
pnpm install                                # 1. dependency (frontend + server)
pnpm db:up                                  # 2. nyalakan PostgreSQL & Redis
copy server\.env.example server\.env        # 3. lalu ubah JWT_SECRET & password Super Admin
pnpm db:setup                               # 4. tabel + data awal (role, negara, parameter bisnis, Super Admin)
pnpm dev:all                                # 5. frontend + backend bersamaan
```

Buka http://localhost:3000 → **Login Portal** → **Super Admin**, masuk dengan `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`
dari `server\.env` (default `superadmin@masri-m.local` / `GantiSegera#2026`). Sistem langsung meminta ganti password.

**Data contoh (khusus lokal):** `pnpm db:seed-demo` membuat 3 cabang, staf per cabang, nasabah, tiket helpdesk, 12 produk,
penerimaan barang, dan transfer stok (aman dijalankan ulang). Semua akun demo memakai password `DemoMasri2026` dengan domain `@masri-m.local`:
`helpdesk@`, `bm@` & `bm2@` (Business Manager), `wh@` (Gudang Pusat), `sysadmin@`, `acc@` (Bookkeeping), `mkt@` (Marketing),
`ao.jkt@`/`ao.bdg@`/`ao.pyk@` (Account Officer), `ksr.*@` (Kasir), `drv.*@` (Driver), `mc.*@` (Manager Cabang), `admin.*@` (Admin Cabang).
`pnpm db:seed-asia` menambah cabang Kuala Lumpur & Bandar Seri Begawan. Seed demo menolak dijalankan di produksi.

| Perintah | Fungsi |
|---|---|
| `pnpm dev` / `pnpm dev:server` | Frontend saja / backend saja |
| `pnpm test` | Tes otomatis API (butuh PostgreSQL dari docker-compose) |
| `pnpm typecheck` | Cek TypeScript frontend + backend |
| `pnpm db:generate` | Buat migrasi setelah mengubah `server/src/db/schema.ts` |
| `pnpm db:migrate` | Terapkan migrasi |
| `pnpm db:seed` | Isi ulang data awal (idempoten; parameter yang sudah diubah tidak ditimpa) |
| `pnpm --filter masrim-server db:studio` | Drizzle Studio |
| `pnpm db:down` | Matikan container (data tetap di volume) |

Reset total database: `docker compose down -v`, lalu `pnpm db:up` dan `pnpm db:setup`.

<a id="id-roles"></a>
## 3. Organisasi & role

| Kantor | Role | Tugas |
|---|---|---|
| **Kantor Pusat** (satu) | Super Admin | Parameter bisnis, kantor & cabang, user internal |
| | Business Manager | Keputusan kredit; Problem Status semua cabang; **pemeriksa KYC dompet** |
| | Helpdesk Pusat | Pusat bantuan **satu pintu**, eskalasi ke Admin Cabang |
| | Gudang Pusat, System Admin, Bookkeeping, Marketing | Operasional pusat |
| **Cabang** (banyak) | Manager Cabang | Pimpinan cabang dan Account Officer |
| | Admin Cabang | Stok buffer, pengiriman, biaya operasional, tindak lanjut eskalasi |
| | Account Officer | Survei & verifikasi nasabah |
| Pusat / Cabang | Delivery, Kasir | Bisa ditempatkan di keduanya |

Setiap user internal ditempatkan di satu kantor; penempatan yang tidak cocok ditolak (mis. Admin Cabang di Kantor Pusat).

<a id="id-features"></a>
## 4. Fitur

### Helpdesk satu pintu
Nasabah menghubungi **Helpdesk Pusat** → tiket dengan target SLA (`helpdesk.sla_hours`) → eskalasi ke **Admin Cabang**
(tembusan otomatis ke Manager Cabang & Business Manager) → cabang menandai selesai → Helpdesk konfirmasi ke nasabah →
**Selesai** → **Ditutup**. Menu **Problem Status** berisi KPI, SLA terlambat, dan drill-down sampai detail tiket.

### Katalog produk & stok multi-lokasi
- System Admin mengelola produk (SKU, kategori, spesifikasi, dimensi & berat untuk ongkir, garansi) dan **harga tunai per negara**.
- **Harga cicilan dihitung, bukan diketik**: `harga jual = (harga tunai − uang muka) × (1 + margin per tenor)`.
- Stok per lokasi (Gudang Pusat + buffer tiap cabang): **fisik**, **dipesan**, **tersedia**, batas stok menipis.
- Semua mutasi lewat **kartu stok** (append-only): penerimaan, transfer, opname, reservasi, pengeluaran.
- Alur: penerimaan barang (gudang) → permintaan cabang → persetujuan Manager Cabang → pengiriman → penerimaan cabang (selisih wajib dicatat) → stock opname.

### Pembiayaan Murabahah (end-to-end)

| Tahap | Siapa | Keterangan |
|---|---|---|
| Pengajuan | Nasabah (online, **wajib masuk + MFA**) / AO / Manager Cabang | Produk, tenor & DP (simulasi langsung), data KTP, penghasilan, cabang terdekat |
| Penugasan AO | Manager Cabang | |
| Verifikasi KYC & survei | AO | KTP, selfie, KK, bukti penghasilan & domisili; tempat tinggal, penghasilan terverifikasi, cicilan lain, skor karakter, foto |
| Rekomendasi | AO | Layak / tidak + tenor & DP; **DSR** dicek (`credit.max_dsr_pct`) |
| Review cabang | Manager Cabang | Teruskan / kembalikan / tolak |
| **Penetapan kredit** | **Business Manager** | Di atas `credit.bizmgr_approval_limit` wajib **2 suara BM** (komite) |
| Reservasi stok | otomatis | Stok cabang, atau Gudang Pusat bila kosong |
| Akad & uang muka | AO / Manager Cabang / Kasir | Uang muka di kasir atau online (VA/QRIS) |
| Serah terima | Admin Cabang | Stok keluar; **jadwal angsuran tetap** mulai bulan berikutnya |

Nasabah bisa cek status di website dengan nomor pengajuan + nomor HP (nama disamarkan).

### Order tunai, 3 mode pengiriman & pembayaran
- **Checkout** tanpa akun (nama & HP), VA / QRIS / bayar di kasir. Stok direservasi dan dilepas bila tidak dibayar dalam `order.payment_expiry_hours`.
- **Pengiriman** dibuat saat order lunas atau akad ditandatangani:

| Mode | Diproses oleh | Alur |
|---|---|---|
| Armada Masri-M (dalam kota) | Admin Cabang / Gudang → Driver | Jadwal → berangkat → bukti terima (nama, catatan, foto) |
| Kurir mitra (JNE, J&T, SiCepat, …) | Admin Cabang / Gudang | Booking → resi → status dari kurir |
| Ambil sendiri | Petugas lokasi | **Kode pengambilan 6 digit** hanya tampil ke nasabah; petugas mencocokkan kode + KTP |

- Barang diterima **mengaktifkan cicilan Murabahah** (atau menyelesaikan order). Ongkir dihitung server.
- **Kasir**: angsuran (tertua dulu; ta'zir dicatat terpisah sebagai dana sosial), order, laporan kas harian.
- **Collection** diurutkan dari tunggakan terlama; **Pembayaran & Macet** menampilkan outstanding per kolektibilitas per cabang.
- Tugas berkala (tiap 5 menit): order & tagihan kedaluwarsa, persetujuan yang tidak diakadkan dalam `credit.approval_valid_days`.

### Keuangan cabang & purna jual

| Fitur | Alur |
|---|---|
| **Biaya operasional** | Admin Cabang mengajukan → Manager Cabang menyetujui (di atas `finance.expense_mc_limit` → Business Manager) → dibayar tunai / transfer |
| **Shift kasir** | Buka (saldo awal) → semua transaksi tunai tercatat → tutup: hitung fisik, selisih (wajib catatan di atas toleransi), setoran bank → diverifikasi Manager Cabang |
| **Ta'zir** | Dikenakan sekali per angsuran terlambat setelah masa tenggang; dicatat sebagai **dana kebajikan**, bukan pendapatan; dapat dibebaskan MC/BM |
| **Pelunasan dipercepat & ibra'** | Sisa kewajiban dikurangi potongan margin yang belum jatuh tempo. Di kasir, atau oleh nasabah **dari Akun Saya dengan MFA** |
| **Refund** | Order/akad yang sudah dibayar tetapi belum dikirim → persetujuan → order/akad & pengiriman dibatalkan, stok dilepas → kasir membayarkan |
| **Retur** | Rusak / tidak sesuai / cacat → persetujuan → barang diterima kembali → ganti barang, refund, atau perbaikan |
| **Kwitansi & bukti kas** | Kwitansi (dengan terbilang) untuk setiap pembayaran; bukti kas keluar untuk biaya & refund |

### Operasional & marketing
Hutang pemasok per faktur, rekonsiliasi bank (impor CSV BCA / Mandiri / BSI), karantina barang rusak (perbaiki / klaim pemasok /
hapus buku), **iqalah** (batal akad setelah serah terima), pengiriman terpisah, kode promo, banner beranda, produk unggulan, dan
kampanye WhatsApp/email (hanya nasabah yang setuju) beserta laporan efektivitasnya.

<a id="id-security"></a>
## 5. Keamanan

**Staf**
- Sesi JWT di cookie httpOnly (8 jam); akun terkunci 15 menit setelah 5 kali gagal; password ≥ 10 karakter dengan huruf besar, kecil, dan angka.
- **Google Authenticator (TOTP) wajib** untuk Super Admin, System Admin, Bookkeeping, Business Manager, Manager Cabang, dan Kasir
  (opsional untuk role lain lewat **Keamanan Akun** di sidebar). Aktivasi dengan QR + 10 kode cadangan sekali pakai; kode tidak bisa
  dipakai ulang; kode salah ikut menghitung penguncian. Super Admin bisa me-reset Authenticator staf. Diatur `STAFF_TOTP_REQUIRED` (default aktif di produksi).
- Secret TOTP disimpan terenkripsi (AES-256-GCM, kunci turunan HKDF).
- Audit log untuk login, perubahan user & parameter (sebelum/sesudah), dan setiap kali staf membuka foto KYC dompet.

**Platform**
- Rate limit login & endpoint publik, cek Origin untuk request yang mengubah data, header keamanan ketat (CSP, HSTS, frame-deny).
- Kode OTP / MFA dikirim lebih dulu dari notifikasi lain dan disamarkan di database setelah terkirim.
- API menolak berjalan di produksi dengan setelan berbahaya (gateway mock, secret contoh, tanpa HTTPS, tanpa WhatsApp) kecuali mode staging diset eksplisit.
- Isolasi cabang, anti pembayaran ganda, constraint database, container read-only: lihat [docs/HARDENING.md](docs/HARDENING.md).

<a id="id-account"></a>
## 6. Akun nasabah, profil & dompet

Detail dan prosedur operasional: **[docs/AKUN-NASABAH.md](docs/AKUN-NASABAH.md)**.

**Masuk**
- No. HP + **password**. Di perangkat baru diminta kode lewat **metode MFA pilihan nasabah**: WhatsApp (default), email terverifikasi,
  atau Google Authenticator. Perangkat bisa ditandai tepercaya (180 hari).
- Nasabah lama yang dulu masuk dengan kode WhatsApp wajib membuat password saat masuk berikutnya.
- **Lupa password** dua faktor: kode WhatsApp + faktor pilihan (email/Authenticator), lalu semua sesi & perangkat tepercaya lama dicabut.
- Sesi bisa dicabut ("keluar dari semua perangkat").

**Aksi yang wajib MFA (tanpa PIN):** ganti password / PIN / metode MFA / email, **pengajuan pembiayaan online**
(wajib masuk; nomor HP pengajuan harus nomor akun; sesi yang dibuat dengan kode < 10 menit dianggap cukup),
**pelunasan dipercepat** (hanya dari Akun Saya atau di kasir — halaman lacak publik menolak), dan KYC dompet.

**PIN transaksi** (6 digit; angka berurutan, berulang, dan tanggal lahir ditolak) **hanya** untuk membayar dari dompet; 5 kali salah → terkunci 30 menit.

**Tab Akun Saya:** ringkasan, pembiayaan (jadwal, riwayat, unduh akad, kwitansi, bayar angsuran), pesanan, **dompet**,
**profil** (selfie, data pribadi, alamat KTP vs domisili, lokasi GPS atas izin), dan **keamanan**.

**Dompet Masri-M** (tertutup — hanya untuk membayar pesanan & angsuran Masri-M, tanpa tarik tunai atau transfer)
- KYC dompet, terpisah dari KYC pembiayaan: foto KTP + selfie memegang KTP, diperiksa **Business Manager** (menu *KYC Dompet*).
- Top-up lewat VA / QRIS; batas di Parameter Bisnis: saldo maks. **Rp20 juta**, top-up per bulan **Rp40 juta**, top-up minimum.
- Setiap perubahan saldo tercatat di buku besar (`wallet_transactions`); saldo tidak bisa minus, termasuk saat bayar bersamaan.
- Akun akuntansi **2204 Titipan Saldo Dompet Nasabah** (kewajiban). Business Manager dapat membekukan/mengaktifkan dompet.
- ⚠️ Menyimpan dana nasabah dapat tergolong uang elektronik yang diatur Bank Indonesia — pastikan dulu sebelum dibuka untuk publik.

<a id="id-accounting"></a>
## 7. Akuntansi syariah (role Bookkeeping)

Semua transaksi operasional dijurnal otomatis — tanpa input ganda:

| Transaksi | Jurnal |
|---|---|
| Penerimaan barang | Persediaan / Hutang Dagang |
| Transfer stok | Persediaan dalam Perjalanan saat dikirim → Persediaan kantor tujuan saat diterima (RAK otomatis) |
| Bayar order tunai | Kas·Bank·Gateway / Uang Muka Penjualan; **pendapatan & HPP diakui saat barang keluar** |
| Akad Murabahah (DP + ongkir) | Kas / Uang Muka Murabahah |
| Serah terima barang kredit | Piutang Murabahah + Uang Muka / Persediaan, Pendapatan Ongkir, **Margin Ditangguhkan** |
| Angsuran | Kas / Piutang; margin diakui **proporsional terhadap kas diterima** (PSAK 102) |
| Pelunasan dipercepat | Ibra' mengurangi Margin Ditangguhkan (bukan beban) |
| Ta'zir | **Dana Kebajikan** (kewajiban), bukan pendapatan |
| Top-up dompet / bayar dari dompet | Gateway / **2204 Titipan Saldo Dompet** · 2204 / piutang atau uang muka penjualan |

Setiap jurnal seimbang **per kantor**; selisih antar kantor ke Rekening Antar Kantor (nol saat konsolidasi). Laporan: jurnal, buku besar,
neraca saldo, laba rugi & neraca (konsolidasi + per kantor), dana kebajikan, rekonsiliasi piutang, bagan akun, tutup periode — semua bisa diunduh CSV.

<a id="id-integrations"></a>
## 8. Integrasi

Semua integrasi punya mode **mock** untuk pengembangan; aktifkan dengan mengisi `server/.env` lalu restart.

| Kebutuhan | Variabel | Catatan |
|---|---|---|
| **Midtrans** (VA BCA/BNI/BRI/Permata, QRIS) | `PAYMENT_PROVIDER=midtrans`, `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION` | Notification URL `https://domain/api/webhooks/midtrans`; tanda tangan SHA512 **dan** dicek ulang ke API status; nominal harus sama persis |
| **Biteship** (JNE, J&T, TIKI, SiCepat, …) | `SHIPPING_PROVIDER=biteship`, `BITESHIP_API_KEY`, `BITESHIP_WEBHOOK_TOKEN` | Butuh kode pos cabang; webhook `https://domain/api/webhooks/biteship/<token>` |
| **WhatsApp** (Fonnte) | `WHATSAPP_PROVIDER=fonnte`, `FONNTE_TOKEN` | Kode masuk & MFA, notifikasi. Pakai nomor khusus |
| **Email** | `SMTP_URL`, `MAIL_FROM` | Lokal: Mailpit di http://localhost:8025 |
| **Penyimpanan file** | `STORAGE_DRIVER=local` atau `s3` + `S3_ENDPOINT`, `S3_BUCKET`, `S3_PREFIX`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | MinIO atau Cloudflare R2 (`docker-compose.r2.yml`). **Bucket wajib privat** (foto KTP) |
| **Rate limit** | `REDIS_URL` | Tanpa Redis memakai memori proses |
| **Tautan di pesan** | `PUBLIC_WEB_URL` | |
| **Malaysia** | `PAYMENT_PROVIDER_MY=billplz`, `SHIPPING_PROVIDER_MY=easyparcel` | FPX/kartu/e-wallet; Pos Laju, J&T, City-Link, … |

**Notifikasi nasabah otomatis** (WhatsApp + email bila ada): pesanan + instruksi bayar, pembayaran diterima, jadwal antar, resi,
kode pengambilan, barang diterima, status pembiayaan, pengingat angsuran (H-3 / H / H+1), refund, peristiwa dompet.
Pesan lewat *outbox* dan dikirim ulang otomatis bila gagal; pantau di **Super Admin → Notifikasi Nasabah**.

**Lampiran:** file dicek dari isinya (JPG/PNG/WEBP/PDF, maks. 8 MB; gambar nasabah maks. 5 MB), foto besar diperkecil di browser,
dan hanya bisa dibuka pengguna yang berwenang.

**Simulasi lokal:** dengan `ENABLE_DEV_SIMULATION=true`, halaman lacak bisa menandai VA/QRIS lunas dan kode OTP tampil di layar
bila `WHATSAPP_PROVIDER=log`. **Jangan aktifkan di server publik.**

<a id="id-asia"></a>
## 9. Multi-negara: Indonesia, Malaysia, Brunei

Nasabah memilih negara & bahasa lewat tombol 🌐 (Bahasa Indonesia, Bahasa Melayu, English). Katalog, harga, cabang, metode bayar,
format nomor HP (+62/+60/+673), dan kode pos mengikuti negara; halaman nasabah, WhatsApp/email, dan akad memakai bahasa nasabah.
Dasbor staf berbahasa Indonesia.

| | Indonesia | Malaysia | Brunei |
|---|---|---|---|
| Mata uang & pajak | IDR · PPN | MYR · SST (sudah termasuk) | BND · tanpa pajak penjualan |
| Pembayaran online | Midtrans (VA, QRIS) | Billplz (FPX, kartu, e-wallet) | kasir / transfer bank |
| Kurir mitra | Biteship | EasyParcel | armada sendiri & ambil sendiri |
| Akuntansi | laporan per negara, satu mata uang | | |

Negara baru: Super Admin → Parameter Bisnis → salin dari ID → tinjau → aktifkan → buat cabang & harga.
Nilai default MY/BN wajib ditinjau penasihat Syariah, legal, dan pajak setempat sebelum go-live.

<a id="id-assistant"></a>
## 10. Asisten Virtual (Claude)

Chat di website memanggil **Claude (Anthropic)** dari backend (`POST /api/assistant/chat`); API key hanya ada di `server/.env`.
Isi `ANTHROPIC_API_KEY` (opsional `ASSISTANT_MODEL`). Tanpa key website tetap berjalan dan chat menampilkan tombol WhatsApp CS & menu lacak.

Tool (hanya data publik): cari produk, simulasi Murabahah resmi, kebijakan, status pengajuan (no. pengajuan + HP), lacak order
(no. order + HP), dan membuat tiket helpdesk setelah dikonfirmasi nasabah. Pengaman: kode pengambilan & nomor VA tidak dikirim ke model,
batas per IP, anggaran token harian (`assistant.*`), pemantauan di **Super Admin → Asisten Virtual**.

<a id="id-tests"></a>
## 11. Tes

`pnpm test` (Vitest) membuat ulang database `masrim_test` dan menjalankan **69 tes**: alur Murabahah, keuangan & purna jual,
invarian akuntansi (jurnal seimbang, neraca, PSAK 102), TOTP staf, password/MFA/step-up/PIN nasabah, profil, dompet
(KYC, top-up, bayar dengan PIN, pembayaran bersamaan, jurnal), Malaysia/Brunei, serta Midtrans/Biteship/Fonnte terhadap server tiruan.
Docker Desktop harus menyala di laptop.

<a id="id-deploy"></a>
## 12. Deploy

Panduan lengkap: **[docs/DEPLOY.md](docs/DEPLOY.md)**.

**Alur kerja tim:** push ke `main` → di server, `git pull` lewat **deploy key read-only** → `./deploy/deploy.sh`
(cadangan → pull → build → cek kesehatan via HTTPS → rollback otomatis bila gagal; restart Caddy bila Caddyfile berubah).

**Staging saat ini:** https://masrim.digitalcoop.id di VPS2, folder `/opt/masrim`, berjalan dengan **Docker Compose** di belakang
Nginx host (`COMPOSE_FILE=docker-compose.prod.yml:docker-compose.nginx.yml:docker-compose.r2.yml`). Aplikasi lain di VPS itu memakai pm2.

```bash
cd /opt/masrim
docker compose ps                  # status
docker compose logs -f api         # log API
./deploy/deploy.sh                 # update ke versi main terbaru
```

- Konfigurasi: `/opt/masrim/.env` (infrastruktur, R2, cadangan) dan `/opt/masrim/server/.env.production` (secret aplikasi & penyedia).
- Cadangan harian 02:00 WIB (database + file), 14 hari + 12 bulanan, uji restore mingguan, salinan off-site terenkripsi (rclone crypt + age).
- Alert ke `ALERT_WHATSAPP` / `ALERT_EMAIL`: cadangan > 26 jam, lonjakan 5xx, tugas berkala gagal, notifikasi macet, crash.
- Sebelum go-live: `node dist/db/disable-demo.js --yes` (menonaktifkan akun uji `@masri-m.local`) dan checklist di DEPLOY.md.

<a id="id-api"></a>
## 13. Endpoint API

| Method | Path | Akses |
|---|---|---|
| POST | `/api/auth/{login,login/totp,logout,change-password,logout-all}` | publik / login |
| GET / POST | `/api/auth/me`, `/api/auth/totp`, `/api/auth/totp/{setup,enable,backup-codes,disable}` | staf |
| GET / POST / PATCH | `/api/admin/users[/:id]`, `/api/admin/users/:id/{reset-password,reset-totp}` | Super Admin |
| GET / PUT / POST | `/api/admin/{config,roles,countries,stats,audit-logs,branches,notifications/*,assistant/usage}` | Super Admin |
| GET | `/api/config/public?country=`, `/api/catalog/*`, `/api/public/payment-options` | publik |
| GET / POST | `/api/helpdesk/*`, `/api/notifications/*`, `/api/customers` | staf (sesuai cakupan) |
| GET / POST | `/api/credit/*`, `/api/inventory/*`, `/api/shipments/*`, `/api/drivers` | staf (sesuai role) |
| GET / POST | `/api/cashier/*`, `/api/orders/*`, `/api/payments`, `/api/shifts/*`, `/api/expenses/*`, `/api/tazir/:id/waive` | kasir & cabang |
| GET / POST | `/api/aftersales/*`, `/api/refunds/*`, `/api/returns/*`, `/api/receipts/:paymentNo`, `/api/vouchers/*` | purna jual |
| GET / POST | `/api/accounting/*`, `/api/payables/*`, `/api/bank/*` | Bookkeeping (BM & Manager Cabang baca) |
| GET / POST | `/api/wallet-admin/kyc[/:id/photo/:kind]`, `/api/wallet-admin/kyc/:id/{approve,reject}` | Business Manager |
| GET / POST | `/api/wallet-admin/wallets`, `/api/wallet-admin/wallets/:walletNo/{freeze,unfreeze}` | BM (bekukan), Bookkeeping (lihat) |
| GET / POST | `/api/files[/:id/content]` | staf berwenang |
| POST / GET | `/api/public/{cart/quote,orders,orders/track,receipts/:paymentNo}` | publik |
| POST | `/api/public/credit-applications` | **nasabah login + MFA** |
| GET / POST | `/api/public/credit-applications/{track,position,pay,pay-dp}` | publik (no. pengajuan + HP; tanpa pelunasan dipercepat) |
| POST | `/api/customer/auth/{login,login/mfa,mfa/resend,forgot,forgot/verify,forgot/complete,request-otp,verify,logout}` | publik (nasabah) |
| GET / POST | `/api/customer/security`, `/api/customer/security/{password/initial,step-up,step-up/verify,password,pin,mfa-method,email/start,email/verify,totp/*,devices/:id/revoke,logout-all}` | nasabah |
| GET / PATCH / POST | `/api/customer/profile`, `/api/customer/profile/avatar[/remove]` | nasabah |
| GET / POST | `/api/customer/wallet`, `/api/customer/wallet/{kyc/photo,kyc/photo/:kind,kyc/submit,topup,pay}` | nasabah |
| GET / PATCH / POST | `/api/customer/{me,orders,credits,credits/:id,credits/:id/pay,credits/:id/pay-dp,credits/:id/contract,receipts/:paymentNo,privacy/*}` | nasabah |
| POST | `/api/webhooks/{midtrans,billplz}`, `/api/webhooks/biteship/:token` | payment gateway / kurir |
| GET / POST | `/api/assistant/{status,chat}` | publik |
| GET | `/api/health`, `/api/health/details` (header `x-monitor-token`) | monitoring |

<a id="id-docs"></a>
## 14. Dokumentasi lain

[docs/DEPLOY.md](docs/DEPLOY.md) (server, HTTPS, cadangan, monitoring) ·
[docs/AKUN-NASABAH.md](docs/AKUN-NASABAH.md) (keamanan nasabah, profil, dompet) ·
[docs/SANDBOX.md](docs/SANDBOX.md) (akun sandbox penyedia & checklist uji end-to-end) ·
[docs/KEPATUHAN.md](docs/KEPATUHAN.md) (hukum, Dewan Pengawas Syariah, perlindungan data) ·
[docs/HARDENING.md](docs/HARDENING.md) · [ROADMAP.md](ROADMAP.md) ·
`docs/Panduan-Pengguna-Masri-M.docx` (panduan pengguna) · `docs/Arsitektur-Teknis-Masri-M.docx` (arsitektur teknis).
