# DVI Festival — Setup, Deployment & Operations

## 1. Environment variables (backend, server-side only — never in frontend code)
| Name | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Supabase Postgres connection string. Prefer the **Session pooler** string (IPv4). If a direct `db.<ref>.supabase.co` string is used, set `SUPABASE_POOLER_HOST` too. |
| `SUPABASE_POOLER_HOST` | if direct URL | e.g. `aws-0-ap-south-1.pooler.supabase.com` (current project) |
| `SUPABASE_URL` | yes | `https://<ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | yes | publishable (or legacy anon) key — used for admin password sign-in |
| `SUPABASE_SECRET_KEY` | yes | secret (or legacy service_role) key — Storage + admin user creation |
| `SUPABASE_PRIVATE_BUCKET` / `SUPABASE_PUBLIC_BUCKET` | no | defaults `dvi-private` / `dvi-public` (auto-created) |
| `TICKET_SIGNING_SECRET` | yes | HMAC secret for private booking links and QR tokens. **Never change after tickets are issued** (old QRs/links would stop working). Keep separate per environment. |
| `APP_URL` | yes | public site URL used inside WhatsApp links |
| `APP_TZ` | no | `Asia/Kolkata` |
| `DB_POOL_MAX`, `DB_STATEMENT_CACHE` | no | pool size (5); set cache `0` for transaction-mode pooler (port 6543) |
| `WHATSAPP_PHONE_NUMBER_ID` | for WhatsApp | Meta **test** number's phone-number ID during development |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | for WhatsApp | WABA ID |
| `WHATSAPP_ACCESS_TOKEN` | for WhatsApp | system-user token (test token expires in 24 h → shows as retryable failure) |
| `WHATSAPP_APP_SECRET` | for webhooks | validates `X-Hub-Signature-256` |
| `WHATSAPP_VERIFY_TOKEN` | for webhooks | your own random string, also entered in Meta |
| `WHATSAPP_API_VERSION` | for WhatsApp | e.g. `v21.0` |
| `WHATSAPP_TICKET_TEMPLATE` | for WhatsApp | approved template; body params in order: {{1}} name, {{2}} booking ref, {{3}} ticket count, {{4}} ticket URL |
| `WHATSAPP_PAYMENT_TEMPLATE` | for WhatsApp | approved template; body params: {{1}} name, {{2}} booking ref, {{3}} status message |
| `WHATSAPP_TEMPLATE_LANG` / `WHATSAPP_TEMPLATE_PARAMS` | no | default `en_US` / `on` (`off` for parameter-less templates such as `hello_world`) |

## 2. Supabase setup
1. Authentication → Providers → Email: enabled. Disable public sign-ups (Authentication → Settings → "Allow new users to sign up" off) — admins are created by you only.
2. Database: nothing manual. The backend applies `backend/migrations/*.sql` at startup in order (tracked in `schema_migrations`, guarded by an advisory lock). To add a change, add `002_<name>.sql`.
3. Storage: buckets `dvi-private` (private) and `dvi-public` (public) are auto-created on startup.
4. RLS is enabled on all app tables with no policies, so the public anon key cannot read any data.

## 3. Administrators (no public registration)
- Allowlisted: `adhyaydance.tech@gmail.com`. Give it a password: Supabase Dashboard → Authentication → Users → Add user (auto-confirm), **or** `cd backend && python scripts/manage_admin.py create adhyaydance.tech@gmail.com '<strong password>'`.
- Add another admin: `python scripts/manage_admin.py add other@example.com` (+ create the Supabase user). Disable: `... disable <email>`.
- Delete the TEST admin `dvi.testadmin@example.com` (Supabase Users + `manage_admin.py disable`) before go-live.

## 4. WhatsApp (Meta Cloud API) — currently NOT configured
- Use the Meta **test** number only; do not migrate/disconnect any existing WhatsApp number; verify Coexistence eligibility before production onboarding.
- Webhook callback URL: `<APP_URL>/api/webhooks/whatsapp`, verify token = `WHATSAPP_VERIFY_TOKEN`, subscribe to `messages`.
- Until configured, every message job is recorded as `NOT_CONFIGURED`; tickets stay valid; admins use "Share manually on WhatsApp" or Retry after configuring.

## 5. Environments
Use one Supabase project per environment (development, staging, production) with different `TICKET_SIGNING_SECRET`s. Never load production customer data into dev/staging. Do not publish or activate production WhatsApp credentials without approval.

## 6. Go-live checklist
1. Settings → fill date, times, venue, address, maps link, contacts, UPI ID/payee/QR, instructions, ticket categories & prices, agenda, highlights, socials.
2. `python scripts/purge_test_data.py` (removes `TEST_` bookings and unused `TEST` categories); deactivate any remaining TEST categories in Settings.
3. Remove the TEST admin; set the real admin password.
4. Run `pytest tests/test_core_flows.py -n 0` against staging.

## 7. Backup & recovery
- Supabase daily backups (Pro plan) or Point-in-Time Recovery add-on; additionally `pg_dump "$DATABASE_URL" -Fc -f dvi_$(date +%F).dump` before and after the event.
- Restore: `pg_restore -d "$DATABASE_URL" --clean dvi_YYYY-MM-DD.dump`.
- Storage objects: export buckets via Supabase CLI/S3 API.
- Export the Excel master report right after the event as an offline record.
