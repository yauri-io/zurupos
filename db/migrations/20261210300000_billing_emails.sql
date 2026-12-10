-- migrate:up

-- Billing reminder emails (SPEC §19.7, D-103): sent by the scheduler (§12.6).

-- One row per (shop, kind, coverage end) emailed. Inserted in the same
-- transaction as the outbox row, so a reminder goes out at most once even with
-- parallel scheduler passes; a new coverage end (a payment, extra days) is a new
-- anchor, so the reminders start over. Append-only for zuru_app.
create table billing_email_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id),
  kind text not null check (kind in (
    'trial_ending', 'coverage_ending', 'coverage_ends_today', 'past_due_1', 'past_due_7', 'paused', 'ended'
  )),
  anchor date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, kind, anchor)
);

alter table billing_email_runs enable row level security;
alter table billing_email_runs force row level security;
create policy tenant_isolation on billing_email_runs
  using (tenant_id = (select app_current_tenant()))
  with check (tenant_id = (select app_current_tenant()));
create trigger set_updated_at before update on billing_email_runs
  for each row execute function set_updated_at();

grant select, insert on billing_email_runs to zuru_app;

alter table outbox drop constraint outbox_kind_check;
alter table outbox add constraint outbox_kind_check check (kind in (
  'low_stock', 'password_reset', 'manager_invite', 'daily_summary', 'weekly_summary', 'billing_reminder'
));

-- D-075's auth.report_schedule() now lists every shop with an active owner who
-- has an email, report emails on or not: billing reminders go to all of them
-- (D-103). Same columns, still no names, emails or money; the scheduler still
-- skips report emails that are off.
create or replace function auth.report_schedule()
returns table (
  tenant_id uuid,
  timezone text,
  business_day_cutoff_hour smallint,
  daily_summary_enabled boolean,
  weekly_summary_enabled boolean
)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select t.id, t.timezone, t.business_day_cutoff_hour, t.daily_summary_enabled, t.weekly_summary_enabled
  from public.tenants t
  where exists (
    select 1 from public.users u
    where u.tenant_id = t.id and u.role = 'owner' and u.is_active and u.email is not null
  )
$$;

-- migrate:down
create or replace function auth.report_schedule()
returns table (
  tenant_id uuid,
  timezone text,
  business_day_cutoff_hour smallint,
  daily_summary_enabled boolean,
  weekly_summary_enabled boolean
)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select t.id, t.timezone, t.business_day_cutoff_hour, t.daily_summary_enabled, t.weekly_summary_enabled
  from public.tenants t
  where (t.daily_summary_enabled or t.weekly_summary_enabled)
    and exists (
      select 1 from public.users u
      where u.tenant_id = t.id and u.role = 'owner' and u.is_active and u.email is not null
    )
$$;
delete from outbox where kind = 'billing_reminder';
alter table outbox drop constraint outbox_kind_check;
alter table outbox add constraint outbox_kind_check
  check (kind in ('low_stock', 'password_reset', 'manager_invite', 'daily_summary', 'weekly_summary'));
drop table billing_email_runs;
