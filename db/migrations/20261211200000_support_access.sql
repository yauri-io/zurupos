-- migrate:up

-- Support access (SPEC §20.2–§20.5, S1, D-105). The owner grants Zuru support
-- time-limited access; the operator opens the shop through a 60-second
-- single-use handoff and works in a dashboard session of kind `support`, in the
-- shop's own tenant context, as the shop's one `support` user. zuru_operator
-- gains only a read of the grant's dates and the handoff rows; it still can't
-- read or write menus, orders or stock.

-- The operator's name, shown to the owner as *Zuru Support (name)* (D-106).
alter table operators add column name text check (length(btrim(name)) between 1 and 80);

-- The support user: one per shop, no email, no password, no PIN (§20.3).
alter table users drop constraint users_role_check;
alter table users add constraint users_role_check
  check (role in ('owner', 'manager', 'cashier', 'employee', 'support'));
alter table users alter column pin_hash drop not null;
alter table users add constraint users_pin_by_role check ((role = 'support') = (pin_hash is null));
create unique index users_one_support on users (tenant_id) where role = 'support';

-- Grants (§20.2): at most one live per shop, enforced in the service under an
-- advisory lock (a partial unique index can't use now()).
create table support_grants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id),
  granted_by_user_id uuid not null,
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by_user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, granted_by_user_id) references users (tenant_id, id),
  foreign key (tenant_id, revoked_by_user_id) references users (tenant_id, id),
  constraint support_grants_window check (expires_at > starts_at),
  constraint support_grants_revoked_by check ((revoked_at is null) = (revoked_by_user_id is null))
);
create index support_grants_tenant_idx on support_grants (tenant_id, expires_at desc);
create trigger set_updated_at before update on support_grants for each row execute function set_updated_at();

alter table support_grants enable row level security;
alter table support_grants force row level security;
create policy tenant_isolation on support_grants
  using (tenant_id = (select app_current_tenant()))
  with check (tenant_id = (select app_current_tenant()));

-- Support sessions (§20.3): tied to their grant, with the operator's id and a
-- snapshot of the name (operators is a system table zuru_app can't read).
alter table sessions drop constraint sessions_kind_check;
alter table sessions add constraint sessions_kind_check check (kind in ('dashboard', 'staff', 'support'));
alter table sessions
  add column support_grant_id uuid,
  add column support_operator_id uuid,
  add column support_operator_name text check (length(support_operator_name) between 1 and 80),
  add foreign key (tenant_id, support_grant_id) references support_grants (tenant_id, id),
  add constraint sessions_support_by_kind check (
    (kind = 'support') = (support_grant_id is not null)
    and (kind = 'support') = (support_operator_id is not null)
    and (kind = 'support') = (support_operator_name is not null)
  );
create index sessions_support_grant_idx on sessions (tenant_id, support_grant_id) where kind = 'support';

-- Handoffs (§20.4): a system table (no tenant RLS), like signup_invites. Only
-- the token's SHA-256 hash is stored.
create table support_handoffs (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (length(token_hash) = 32),
  tenant_id uuid not null references tenants (id),
  operator_id uuid not null references operators (id),
  operator_name text not null check (length(operator_name) between 1 and 80),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_handoffs_expires_idx on support_handoffs (expires_at);
create trigger set_updated_at before update on support_handoffs for each row execute function set_updated_at();

-- The operator's *Minta akses* email to the owner (§20.2).
alter table outbox drop constraint outbox_kind_check;
alter table outbox add constraint outbox_kind_check check (kind in (
  'low_stock', 'password_reset', 'manager_invite', 'daily_summary', 'weekly_summary', 'billing_reminder',
  'billing_notice', 'operator_digest', 'support_request'
));

-- zuru_app: the grant card and the support session checks; the handoff is read
-- and marked used, nothing else (§20.4).
grant select, insert, update on support_grants to zuru_app;
grant select on support_handoffs to zuru_app;
grant update (used_at) on support_handoffs to zuru_app;

-- zuru_operator (§20.5): the grant's dates, and the handoff rows it writes and
-- cleans up. The cleanup's WHERE reads expires_at, so that one column is
-- readable too (D-106); the token hash and the rest stay write-only.
create policy operator_access on support_grants for select to zuru_operator using (true);
grant select (tenant_id, expires_at, revoked_at) on support_grants to zuru_operator;
grant insert on support_handoffs to zuru_operator;
grant select (expires_at), delete on support_handoffs to zuru_operator;

-- migrate:down
revoke all on support_handoffs, support_grants from zuru_operator;
revoke all on support_handoffs, support_grants from zuru_app;
drop policy operator_access on support_grants;
delete from outbox where kind = 'support_request';
alter table outbox drop constraint outbox_kind_check;
alter table outbox add constraint outbox_kind_check check (kind in (
  'low_stock', 'password_reset', 'manager_invite', 'daily_summary', 'weekly_summary', 'billing_reminder',
  'billing_notice', 'operator_digest'
));
drop table support_handoffs;
delete from sessions where kind = 'support';
drop index sessions_support_grant_idx;
alter table sessions
  drop constraint sessions_support_by_kind,
  drop column support_grant_id,
  drop column support_operator_id,
  drop column support_operator_name;
alter table sessions drop constraint sessions_kind_check;
alter table sessions add constraint sessions_kind_check check (kind in ('dashboard', 'staff'));
drop table support_grants;
-- The support user leaves rows behind it in audit_log (its actor), so the down
-- migration only works before anyone used support access.
delete from users where role = 'support';
drop index users_one_support;
alter table users drop constraint users_pin_by_role;
alter table users alter column pin_hash set not null;
alter table users drop constraint users_role_check;
alter table users add constraint users_role_check check (role in ('owner', 'manager', 'cashier', 'employee'));
alter table operators drop column name;
