-- DVI Festival — initial schema. Applied once by lib/pg.py (tracked in schema_migrations).
-- No capacity / inventory / reservation tables by design (out of scope for this release).
create extension if not exists pgcrypto;

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique default 'main',
  name text not null default 'DVI Dance Festival',
  tagline text,
  description text,
  logo_url text,
  hero_image_url text,
  event_date date,
  start_time time,
  end_time time,
  venue_name text,
  venue_address text,
  maps_url text,
  contact_email text,
  contact_phone text,
  whatsapp_number text,
  upi_id text,
  upi_payee_name text,
  upi_qr_url text,
  payment_instructions text,
  booking_prefix text not null default 'DVI' check (booking_prefix ~ '^[A-Z0-9]{2,8}$'),
  tax_percent numeric(5,2) not null default 0 check (tax_percent >= 0 and tax_percent <= 100),
  convenience_fee numeric(10,2) not null default 0 check (convenience_fee >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Flexible website content (highlights, agenda, socials, gallery, about) as JSON per key.
create table if not exists event_settings (
  event_id uuid not null references events(id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (event_id, key)
);

create table if not exists ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  description text,
  price numeric(10,2) not null check (price >= 0),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, name)
);

create table if not exists counters (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (event_id, name)
);

create table if not exists admins (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  auth_user_id uuid unique,
  full_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id),
  reference text not null unique,
  access_token_hash text not null unique,
  customer_name text not null,
  customer_mobile text not null,
  customer_email text,
  source text not null check (source in ('WEBSITE','WALKIN')),
  status text not null check (status in ('PENDING_PAYMENT','PAYMENT_SUBMITTED','CONFIRMED','REJECTED','CANCELLED')),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  tax_amount numeric(12,2) not null default 0,
  fee_amount numeric(12,2) not null default 0,
  total_amount numeric(12,2) not null check (total_amount >= 0),
  remarks text,
  cancel_reason text,
  created_by uuid references admins(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  cancelled_at timestamptz
);
create index if not exists bookings_status_created on bookings(status, created_at desc);
create index if not exists bookings_created on bookings(created_at desc);
create index if not exists bookings_mobile on bookings(customer_mobile);
create index if not exists bookings_name_lower on bookings(lower(customer_name));
create index if not exists bookings_source on bookings(source);

create table if not exists booking_status_history (
  id bigserial primary key,
  booking_id uuid not null references bookings(id) on delete cascade,
  from_status text,
  to_status text not null,
  changed_by uuid references admins(id),
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists bsh_booking on booking_status_history(booking_id, created_at);

create table if not exists booking_items (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id) on delete cascade,
  ticket_type_id uuid not null references ticket_types(id),
  ticket_type_name text not null,          -- captured at booking time
  unit_price numeric(10,2) not null,       -- captured at booking time
  quantity int not null check (quantity > 0 and quantity <= 50),
  subtotal numeric(12,2) not null,
  unique (booking_id, ticket_type_id)
);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id) on delete cascade,
  method text not null check (method in ('UPI','CASH')),
  utr text,
  amount numeric(12,2) not null check (amount >= 0),
  screenshot_path text,
  remarks text,
  status text not null check (status in ('PENDING','SUBMITTED','VERIFIED','REJECTED','PARTIALLY_REFUNDED','REFUNDED')),
  submitted_at timestamptz,
  verified_at timestamptz,
  verified_by uuid references admins(id),
  rejection_reason text,
  refunded_amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One live payment per booking; a rejected one may be followed by a resubmission.
create unique index if not exists payments_one_live_per_booking on payments(booking_id) where status <> 'REJECTED';
-- A UTR may back only one live payment across the whole system.
create unique index if not exists payments_utr_unique on payments(upper(utr)) where utr is not null and status <> 'REJECTED';
create index if not exists payments_status on payments(status, submitted_at desc);

create table if not exists refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references payments(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  refund_date date not null,
  reference text,
  remarks text,
  recorded_by uuid not null references admins(id),
  created_at timestamptz not null default now()
);

create table if not exists tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique,
  booking_id uuid not null references bookings(id) on delete cascade,
  booking_item_id uuid not null references booking_items(id) on delete cascade,
  ticket_type_id uuid not null references ticket_types(id),
  seq int not null,
  token_hash text not null unique,        -- sha256 of the QR token; raw token never stored
  status text not null default 'VALID' check (status in ('VALID','REVOKED')),
  generated_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references admins(id),
  revoke_reason text,
  checked_in_at timestamptz,
  unique (booking_item_id, seq)           -- idempotent generation
);
create index if not exists tickets_booking on tickets(booking_id);

create table if not exists checkins (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets(id) on delete cascade,
  counter_id uuid references counters(id),
  counter_name text,
  admin_id uuid references admins(id),
  status text not null check (status in ('SUCCESS','DUPLICATE','REVOKED','NOT_CONFIRMED')),
  scanned_at timestamptz not null default now()
);
create unique index if not exists checkins_one_success on checkins(ticket_id) where status = 'SUCCESS';
create index if not exists checkins_scanned on checkins(scanned_at desc);

create table if not exists outbound_message_jobs (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references bookings(id) on delete cascade,
  message_type text not null,
  recipient text not null,
  dedupe_key text not null unique,
  status text not null default 'QUEUED' check (status in ('QUEUED','PROCESSING','ACCEPTED','FAILED','NOT_CONFIGURED','CANCELLED')),
  attempts int not null default 0,
  max_attempts int not null default 5,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_by uuid references admins(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jobs_due on outbound_message_jobs(status, next_attempt_at);
create index if not exists jobs_booking on outbound_message_jobs(booking_id);

create table if not exists message_logs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references outbound_message_jobs(id) on delete set null,
  booking_id uuid references bookings(id) on delete cascade,
  message_type text not null,
  recipient text not null,
  provider_message_id text unique,
  status text not null check (status in ('ACCEPTED','SENT','DELIVERED','READ','FAILED','NOT_CONFIGURED')),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists message_logs_booking on message_logs(booking_id, created_at desc);

create table if not exists whatsapp_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id bigserial primary key,
  admin_id uuid references admins(id),
  admin_email text,
  action text not null,
  entity_type text not null,
  entity_id text,
  previous_value jsonb,
  new_value jsonb,
  metadata jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_entity on audit_logs(entity_type, entity_id, created_at desc);
create index if not exists audit_created on audit_logs(created_at desc);

create table if not exists export_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references admins(id),
  report_name text not null,
  row_counts jsonb,
  created_at timestamptz not null default now()
);

create table if not exists idempotency_keys (
  key text primary key,
  scope text not null,
  request_hash text not null,
  response jsonb,
  created_at timestamptz not null default now()
);

-- Row Level Security: the browser never talks to Postgres directly. With RLS on and no
-- policies, Supabase's anon/authenticated roles (PostgREST) can read or write nothing; only
-- the backend's server connection can.
do $$
declare t text;
begin
  foreach t in array array['events','event_settings','ticket_types','counters','admins','bookings',
    'booking_status_history','booking_items','payments','refunds','tickets','checkins',
    'outbound_message_jobs','message_logs','whatsapp_webhook_events','audit_logs','export_logs','idempotency_keys']
  loop
    execute format('alter table %I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on %I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on %I from authenticated', t);
    end if;
  end loop;
end $$;

-- Seed: one event row (details left empty = "not configured"), default counters, the admin allowlist.
insert into events (slug, name, tagline) values ('main', 'DVI Dance Festival', 'Edition V') on conflict (slug) do nothing;
insert into counters (event_id, name)
  select e.id, c from events e, unnest(array['Main Entrance','VIP Entrance','Side Entrance','Registration Desk']) c
  where e.slug = 'main' on conflict do nothing;
insert into admins (email, full_name) values ('adhyaydance.tech@gmail.com', 'DVI Admin') on conflict (email) do nothing;
