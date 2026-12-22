# DVI Festival — App Spec (living document)

## What it is
Festival registration + ticketing for **DVI Dance Festival, Edition V**: guest booking (no customer accounts) → UPI payment proof
(UTR + screenshot) → manual admin verification → one unique QR ticket per pass → WhatsApp delivery + private ticket URL →
multi-counter QR check-in with central duplicate prevention → six-sheet Excel master report. Walk-ins use the same engine.

## Stack (approved deviation from Next.js)
- Frontend: React 19 + Vite + TypeScript + Tailwind v4 + shadcn/ui (`/app/frontend`). Fonts: Playfair Display (Butler stand-in), Outfit (Avenir stand-in), JetBrains Mono.
- Backend: FastAPI (`/app/backend`), all routes under `/api`.
- Data: **Supabase Postgres** via asyncpg (session pooler, IPv4), migrations in `backend/migrations/*.sql`, auto-applied at startup (tracked in `schema_migrations`).
- Auth: **Supabase Auth** email+password for admins only; session kept in httpOnly Secure SameSite=Strict cookies (`dvi_at`, `dvi_rt`); `admins` table is the allowlist. Mutating admin calls require header `X-DVI-CSRF: 1`.
- Storage: **Supabase Storage** — `dvi-private` (payment screenshots; signed URLs 5 min) and `dvi-public` (logo/banners/UPI QR uploaded in Settings).
- Excel: openpyxl (ExcelJS is Node-only). PDF + QR: reportlab. Browser QR: qrcode.react (display), qr-scanner (camera).

## Data model (Postgres)
events, event_settings (JSON content: highlights, agenda, socials, about_title), ticket_types, counters, admins, bookings,
booking_status_history, booking_items (captured name + unit price), payments, refunds, tickets (token_hash only),
checkins (partial unique index: one SUCCESS per ticket), outbound_message_jobs (dedupe_key unique), message_logs,
whatsapp_webhook_events (event_key unique), audit_logs, export_logs, idempotency_keys. RLS enabled on all tables with no
policies (anon/authenticated have no access; only the backend connection can read/write). **No capacity/inventory tables.**

## Key rules / flows
- Booking: `POST /api/public/bookings` needs `Idempotency-Key`; server prices the cart; reference `DVI-XXXXXX`.
  Private access token = HMAC(TICKET_SIGNING_SECRET, booking id); only its sha256 is stored. Payment page `/payment/:ref?k=<token>`, ticket page `/ticket/<token>`.
- Payment submit: UTR 6–30 alnum, screenshot PNG/JPG/WEBP ≤5MB; duplicate live UTR → 409. Booking → PAYMENT_SUBMITTED.
- Approve (`/api/admin/payments/{id}/approve`): row locks + conditional status checks; second call returns `already_approved: true`, no new tickets. Generates tickets (unique (booking_item_id, seq)), queues TICKET_LINK + TICKET_PDF jobs, writes audit.
- Reject → booking REJECTED; customer may resubmit a new payment on the same link.
- Refunds recorded manually (partial/full), never automatic.
- QR payload = `DVIT:` + HMAC(secret, ticket id); DB stores sha256 only. Manual entry accepts the ticket code `DVI-T-XXXXXXXX`.
- Check-in: `SELECT … FOR UPDATE` + `UPDATE … WHERE checked_in_at IS NULL` + partial unique index → only one scanner can admit a ticket. Results: SUCCESS / DUPLICATE (with previous time, counter, admin) / INVALID / REVOKED / NOT_CONFIRMED. Offline: banner + read-only contingency list, no admission.
- Cancel booking revokes its tickets. Resend re-queues existing tickets only.
- WhatsApp: background worker every 10 s, exponential backoff (30s·2^n, max 5), NOT_CONFIGURED when env missing (current state). "ACCEPTED" = Meta accepted; SENT/DELIVERED/READ only from signed webhooks (`/api/webhooks/whatsapp`).
- Excel `GET /api/admin/reports/master.xlsx` → DVI_Festival_Master_Report.xlsx (6 sheets), logged in export_logs + audit.

## Pages
Public: `/`, `/book`, `/checkout`, `/payment/:reference?k=`, `/ticket/:token`.
Admin: `/admin/login`, `/admin`, `/admin/bookings`, `/admin/payments`, `/admin/tickets`, `/admin/checkin`, `/admin/walkins`, `/admin/reports`, `/admin/messages`, `/admin/settings`.

## Seed / test facts
- Event row `slug='main'` seeded with name "DVI Dance Festival", tagline "Edition V"; all other details intentionally empty (shown as "to be announced").
- Counters: Main Entrance, VIP Entrance, Side Entrance, Registration Desk.
- Admin allowlist: adhyaydance.tech@gmail.com (no password seeded) + TEST admin (see memory/test_credentials.md).
- Test data uses customer names starting `TEST_` and ticket categories starting `TEST `; remove with `python scripts/purge_test_data.py`.
- Tests: `cd backend && pytest tests/test_core_flows.py -n 0`.
