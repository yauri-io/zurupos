-- migrate:up

-- The operator console's database access (SPEC §19.5, B3, D-104). The role
-- zuru_operator is created outside migrations (db/init/01-operator-role.sh),
-- since the migration role can't create roles.
--
-- zuru_operator reads billing facts, owner contact details and daily usage
-- counts, and changes only the billing facts and decisions. It has no grant on
-- orders, payments, menus, stock or staff. Each tenant table it may touch gets
-- one extra policy, operator_access; with RLS forced, every other tenant table
-- stays empty to it even where a grant would exist (there is none).

-- TOTP replay guard and last sign-in (B3 login).
alter table operators
  add column totp_last_step bigint,
  add column last_login_at timestamptz;

-- Kuitansi numbers ZR-YYYY-NNNNN (§19.7): one counter per year.
create table receipt_counters (
  year smallint primary key check (year between 2026 and 2999),
  last_number integer not null check (last_number between 0 and 99999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on receipt_counters for each row execute function set_updated_at();

-- Operator digests (§19.8): once per kind and period, also with two passes.
create table operator_digest_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('daily', 'weekly')),
  period_start date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, period_start)
);
create trigger set_updated_at before update on operator_digest_runs for each row execute function set_updated_at();

-- Emails from operator actions to the owner (billing_notice) and digests to the
-- operator (operator_digest, which belongs to no shop).
alter table outbox drop constraint outbox_kind_check;
alter table outbox add constraint outbox_kind_check check (kind in (
  'low_stock', 'password_reset', 'manager_invite', 'daily_summary', 'weekly_summary', 'billing_reminder',
  'billing_notice', 'operator_digest'
));
alter table outbox alter column tenant_id drop not null;
alter table outbox add constraint outbox_tenant_unless_digest
  check ((tenant_id is null) = (kind = 'operator_digest'));

-- operator_access: one per tenant table the operator may touch (§19.5).
create policy operator_access on tenants for select to zuru_operator using (true);
create policy operator_access on users for select to zuru_operator using (role = 'owner');
create policy operator_access on subscriptions to zuru_operator using (true) with check (true);
create policy operator_access on payment_claims to zuru_operator using (true) with check (true);
create policy operator_access on billing_events to zuru_operator using (true) with check (true);
create policy operator_access on tenant_daily_stats for select to zuru_operator using (true);
-- D-104: *Turunkan menu online* may only switch a menu off (the column grant
-- below is is_published alone; the check keeps it from switching one on).
create policy operator_access on menu_profiles to zuru_operator using (true) with check (not is_published);

-- Grants, and nothing else (§19.5 allowlist; test/rls/operator.test.ts).
grant select (id, name, phone, timezone, business_day_cutoff_hour, created_at) on tenants to zuru_operator;
grant select (id, tenant_id, name, email, role, is_active, locale) on users to zuru_operator;
grant select, update on subscriptions, payment_claims to zuru_operator;
grant select, insert on billing_events to zuru_operator;
grant select on tenant_daily_stats to zuru_operator;
grant select (tenant_id, is_published), update (is_published) on menu_profiles to zuru_operator;
grant insert on outbox to zuru_operator;
grant select, update on operators to zuru_operator;
grant select, insert, update on operator_sessions, signup_invites, receipt_counters to zuru_operator;
grant select, insert on operator_log, operator_digest_runs to zuru_operator;
-- Every tenant table's tenant_isolation policy (to public) is evaluated next to
-- operator_access, so the role must be able to call it. It never sets
-- app.tenant_id, so that policy matches no row for it.
grant execute on function app_current_tenant() to zuru_operator;

-- migrate:down
revoke execute on function app_current_tenant() from zuru_operator;
revoke all on tenants, users, subscriptions, payment_claims, billing_events, tenant_daily_stats, menu_profiles,
  outbox, operators, operator_sessions, signup_invites, receipt_counters, operator_log, operator_digest_runs
  from zuru_operator;
drop policy operator_access on menu_profiles;
drop policy operator_access on tenant_daily_stats;
drop policy operator_access on billing_events;
drop policy operator_access on payment_claims;
drop policy operator_access on subscriptions;
drop policy operator_access on users;
drop policy operator_access on tenants;
delete from outbox where kind in ('billing_notice', 'operator_digest');
alter table outbox drop constraint outbox_tenant_unless_digest;
alter table outbox alter column tenant_id set not null;
alter table outbox drop constraint outbox_kind_check;
alter table outbox add constraint outbox_kind_check check (kind in (
  'low_stock', 'password_reset', 'manager_invite', 'daily_summary', 'weekly_summary', 'billing_reminder'
));
drop table operator_digest_runs;
drop table receipt_counters;
alter table operators drop column last_login_at, drop column totp_last_step;
