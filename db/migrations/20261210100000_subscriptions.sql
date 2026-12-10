-- migrate:up

-- Subscriptions, milestone B1 (SPEC §19.4, D-100, D-101): the stored facts, the
-- append-only billing events, payment claims and daily usage counts, plus the
-- operator system tables that B3 builds on. Promoters come in B4, so
-- promoter_id has no foreign key yet. The role zuru_operator and its
-- operator_access policies come in B3.
--
-- Tenant tables follow SPEC §3.2 (ENABLE + FORCE RLS, tenant_isolation,
-- composite foreign keys). zuru_app gets less than the usual SELECT, INSERT,
-- UPDATE (§19.5): it can create a subscription only as signup does, write only
-- a trial_started event, never read note_internal, and never decide a claim.

-- Operator accounts and sessions (system tables, §19.4). No zuru_app or
-- zuru_worker access. The TOTP secret is encrypted with OPERATOR_TOTP_KEY.
create table operators (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  password_hash text not null,
  totp_secret_enc bytea not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Like dashboard sessions (hashed token), with a 12-hour absolute expiry set by B3.
create table operator_sessions (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references operators (id),
  token_hash bytea not null unique check (length(token_hash) = 32),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index operator_sessions_operator_idx on operator_sessions (operator_id);

-- Single-use signup invites (§19.6). Only the SHA-256 of the token is stored.
-- trial_days is capped at 30 to match the subscriptions insert policy below.
create table signup_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (length(token_hash) = 32),
  trial_days smallint not null default 14 check (trial_days between 1 and 30),
  promoter_id uuid,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by_tenant_id uuid references tenants (id),
  revoked_at timestamptz,
  created_by_operator_id uuid not null references operators (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint signup_invites_used_together check ((used_at is null) = (used_by_tenant_id is null))
);

-- Append-only record of operator actions not tied to a live tenant (invites,
-- deletions, promoter changes). tenant_id has no foreign key: the row outlives
-- a deleted shop, and tenant_name keeps its name.
create table operator_log (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references operators (id),
  action text not null check (length(action) between 1 and 60),
  tenant_id uuid,
  tenant_name text,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index operator_log_created_idx on operator_log (created_at);

-- One row per shop: the facts the status is derived from (§19.2). Dates are the
-- shop's business dates, inclusive last days.
create table subscriptions (
  tenant_id uuid primary key references tenants (id),
  trial_ends_at date not null,
  paid_until date,
  paused_manually_at timestamptz,
  pause_reason_public text check (length(btrim(pause_reason_public)) between 1 and 300),
  ended_at timestamptz,
  -- ZURU- + 4 Crockford base32 characters (no I, L, O, U). Not a secret: owners
  -- write it in the transfer note.
  reference_code text not null unique check (reference_code ~ '^ZURU-[0-9A-HJKMNP-TV-Z]{4}$'),
  yearly_offered boolean not null default false,
  promoter_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A transfer the owner says they made (*Saya sudah transfer*, §19.7). amount
-- is set by the server from the price, never from the client. At most one
-- pending claim per shop.
create table payment_claims (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id),
  months smallint not null check (months in (1, 12)),
  amount bigint not null check (amount > 0),
  transferred_on date not null,
  sender_name text not null check (length(btrim(sender_name)) between 1 and 120),
  sender_bank text not null check (length(btrim(sender_bank)) between 1 and 60),
  -- A key under the private media prefix (MEDIA_PRIVATE_*), never the public bucket.
  proof_media_key text check (proof_media_key ~ '^[0-9a-f]{32}$'),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  reject_reason_public text check (length(btrim(reject_reason_public)) between 1 and 300),
  created_by_user_id uuid not null,
  decided_at timestamptz,
  decided_by_operator_id uuid references operators (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, created_by_user_id) references users (tenant_id, id),
  constraint payment_claims_decided check (
    (status = 'pending') = (decided_at is null)
    and (status = 'pending') = (decided_by_operator_id is null)
  ),
  constraint payment_claims_reject_reason check ((status = 'rejected') = (reject_reason_public is not null))
);
create unique index payment_claims_one_pending on payment_claims (tenant_id) where status = 'pending';
create index payment_claims_pending_queue_idx on payment_claims (created_at) where status = 'pending';

-- Append-only (§19.1 #2): every change to the facts writes one row with the
-- facts before and after. The owner sees reason_public; note_internal is for
-- the operator only and is not granted to zuru_app.
create table billing_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references subscriptions (tenant_id),
  kind text not null check (kind in (
    'trial_started', 'days_added', 'payment_recorded', 'paused', 'resumed',
    'dates_corrected', 'ended', 'reactivated', 'claim_rejected'
  )),
  days integer check (days > 0),
  months smallint check (months in (1, 12)),
  amount bigint check (amount > 0),
  paid_on date,
  bank_reference text check (length(btrim(bank_reference)) between 1 and 100),
  claim_id uuid,
  -- Kuitansi number ZR-YYYY-NNNNN (§19.7).
  receipt_number text unique check (receipt_number ~ '^ZR-[0-9]{4}-[0-9]{5}$'),
  reason_public text check (length(btrim(reason_public)) between 1 and 300),
  note_internal text check (length(btrim(note_internal)) between 1 and 2000),
  before jsonb,
  after jsonb not null,
  actor_operator_id uuid references operators (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, claim_id) references payment_claims (tenant_id, id)
);
create index billing_events_tenant_created_idx on billing_events (tenant_id, created_at);

-- Daily usage counts (§19.4), written only by the shop's own transactions:
-- paid orders, voids, staff logins and the device heartbeat. No sales amounts,
-- items or staff names.
create table tenant_daily_stats (
  tenant_id uuid not null references tenants (id),
  business_date date not null,
  orders_paid integer not null default 0 check (orders_paid >= 0),
  orders_voided integer not null default 0 check (orders_voided >= 0),
  first_order_at timestamptz,
  last_order_at timestamptz,
  staff_logins integer not null default 0 check (staff_logins >= 0),
  last_device_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, business_date)
);

create trigger set_updated_at before update on operators for each row execute function set_updated_at();
create trigger set_updated_at before update on operator_sessions for each row execute function set_updated_at();
create trigger set_updated_at before update on signup_invites for each row execute function set_updated_at();
create trigger set_updated_at before update on operator_log for each row execute function set_updated_at();
create trigger set_updated_at before update on subscriptions for each row execute function set_updated_at();
create trigger set_updated_at before update on payment_claims for each row execute function set_updated_at();
create trigger set_updated_at before update on billing_events for each row execute function set_updated_at();
create trigger set_updated_at before update on tenant_daily_stats for each row execute function set_updated_at();

-- Backfill (§19.6): every existing shop gets a 14-day trial from its own
-- business date today, and a trial_started event. Runs before RLS is enabled on
-- the new tables; tenants is readable to zuru_owner through its
-- auth_definer_lookup policy (D-075). The operator corrects these by hand.
do $$
declare
  shop record;
  today date;
  code text;
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
begin
  for shop in select id, timezone, business_day_cutoff_hour from tenants order by created_at, id loop
    today := ((now() at time zone shop.timezone) - make_interval(hours => shop.business_day_cutoff_hour))::date;
    loop
      code := 'ZURU-' || (
        select string_agg(substr(alphabet, 1 + floor(random() * 32)::int, 1), '')
        from generate_series(1, 4)
      );
      exit when not exists (select 1 from subscriptions where reference_code = code);
    end loop;
    insert into subscriptions (tenant_id, trial_ends_at, reference_code)
    values (shop.id, today + 14, code);
    insert into billing_events (tenant_id, kind, days, note_internal, after)
    values (
      shop.id, 'trial_started', 14,
      'Backfill: the shop existed before subscriptions (B1).',
      jsonb_build_object(
        'trial_ends_at', today + 14, 'paid_until', null, 'paused_manually_at', null,
        'pause_reason_public', null, 'ended_at', null
      )
    );
  end loop;
end
$$;

alter table subscriptions enable row level security;
alter table subscriptions force row level security;
create policy tenant_isolation on subscriptions
  using (tenant_id = (select app_current_tenant()))
  with check (tenant_id = (select app_current_tenant()));
-- zuru_app may only create the row signup creates (§19.4): no payment, pause or
-- end, no yearly offer, and a trial ending at most 30 business days ahead. The
-- business date is at most one day ahead of the UTC date (Indonesian zones are
-- UTC+7 to +9, cutoff 0–6), hence UTC + 31.
create policy signup_row_only on subscriptions as restrictive for insert to zuru_app
  with check (
    paid_until is null and paused_manually_at is null and pause_reason_public is null
    and ended_at is null and not yearly_offered
    and trial_ends_at <= (now() at time zone 'UTC')::date + 31
  );

alter table payment_claims enable row level security;
alter table payment_claims force row level security;
create policy tenant_isolation on payment_claims
  using (tenant_id = (select app_current_tenant()))
  with check (tenant_id = (select app_current_tenant()));

alter table billing_events enable row level security;
alter table billing_events force row level security;
create policy tenant_isolation on billing_events
  using (tenant_id = (select app_current_tenant()))
  with check (tenant_id = (select app_current_tenant()));
-- zuru_app writes only the trial_started event (§19.4); the operator writes the rest.
create policy trial_started_only on billing_events as restrictive for insert to zuru_app
  with check (kind = 'trial_started');

alter table tenant_daily_stats enable row level security;
alter table tenant_daily_stats force row level security;
create policy tenant_isolation on tenant_daily_stats
  using (tenant_id = (select app_current_tenant()))
  with check (tenant_id = (select app_current_tenant()));

-- zuru_app (§19.4, §19.5). No UPDATE on subscriptions, billing_events or
-- payment_claims; no DELETE anywhere. Column lists keep note_internal and the
-- operator's columns out of reach.
grant select, insert on subscriptions to zuru_app;
grant select (
  id, tenant_id, kind, days, months, amount, paid_on, bank_reference, claim_id, receipt_number,
  reason_public, before, after, actor_operator_id, created_at, updated_at
) on billing_events to zuru_app;
grant insert (id, tenant_id, kind, days, reason_public, before, after) on billing_events to zuru_app;
grant select on payment_claims to zuru_app;
grant insert (
  id, tenant_id, months, amount, transferred_on, sender_name, sender_bank, proof_media_key, created_by_user_id
) on payment_claims to zuru_app;
grant select, insert, update on tenant_daily_stats to zuru_app;
-- Signup with an invite (B3) reads it and marks it used; nothing else.
grant select on signup_invites to zuru_app;
grant update (used_at, used_by_tenant_id) on signup_invites to zuru_app;

-- migrate:down
drop table tenant_daily_stats;
drop table billing_events;
drop table payment_claims;
drop table subscriptions;
drop table operator_log;
drop table signup_invites;
drop table operator_sessions;
drop table operators;
