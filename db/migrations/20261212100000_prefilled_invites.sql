-- migrate:up
-- Pre-filled invites (SPEC §20.7, S3). An invite may carry the shop and its
-- owner: the signup page shows them, and the owner's email is locked to the
-- invite. All null for a plain invite, as before. promoter_name is free text
-- until promoters exist (B4, D-109).
alter table signup_invites
  add column shop_name text check (length(shop_name) between 1 and 120),
  add column owner_name text check (length(owner_name) between 1 and 80),
  add column owner_email citext check (length(owner_email) between 3 and 254),
  add column owner_phone text check (owner_phone ~ '^\+?[0-9]{6,20}$'),
  add column promoter_name text check (length(promoter_name) between 1 and 80),
  add constraint signup_invites_prefilled_together check (
    (shop_name is null) = (owner_email is null)
    and (owner_name is null) = (owner_email is null)
    and (owner_phone is null or owner_email is not null)
  );

-- The pilot's 90-day trial (§20.7).
alter table signup_invites drop constraint signup_invites_trial_days_check;
alter table signup_invites add constraint signup_invites_trial_days_check check (trial_days between 1 and 90);

-- The subscriptions insert policy's cap, from 30 to 90 business days ahead
-- (the business date is at most a day ahead of UTC's, and §20.7 sets + 92).
drop policy signup_row_only on subscriptions;
create policy signup_row_only on subscriptions as restrictive for insert to zuru_app
  with check (
    paid_until is null and paused_manually_at is null and pause_reason_public is null
    and ended_at is null and not yearly_offered and free_since is null and free_until is null
    and trial_ends_at <= (now() at time zone 'UTC')::date + 92
  );

-- The invite email from the operator process: to a shop that doesn't exist
-- yet, so no tenant, like the operator's digest.
alter table outbox drop constraint outbox_kind_check;
alter table outbox add constraint outbox_kind_check check (kind in (
  'low_stock', 'password_reset', 'manager_invite', 'daily_summary', 'weekly_summary', 'billing_reminder',
  'billing_notice', 'operator_digest', 'support_request', 'signup_invite'
));
alter table outbox drop constraint outbox_tenant_unless_digest;
alter table outbox add constraint outbox_tenant_unless_digest
  check ((tenant_id is null) = (kind in ('operator_digest', 'signup_invite')));

-- migrate:down
delete from outbox where kind = 'signup_invite';
alter table outbox drop constraint outbox_tenant_unless_digest;
alter table outbox add constraint outbox_tenant_unless_digest
  check ((tenant_id is null) = (kind = 'operator_digest'));
alter table outbox drop constraint outbox_kind_check;
alter table outbox add constraint outbox_kind_check check (kind in (
  'low_stock', 'password_reset', 'manager_invite', 'daily_summary', 'weekly_summary', 'billing_reminder',
  'billing_notice', 'operator_digest', 'support_request'
));
drop policy signup_row_only on subscriptions;
create policy signup_row_only on subscriptions as restrictive for insert to zuru_app
  with check (
    paid_until is null and paused_manually_at is null and pause_reason_public is null
    and ended_at is null and not yearly_offered and free_since is null and free_until is null
    and trial_ends_at <= (now() at time zone 'UTC')::date + 31
  );
update signup_invites set trial_days = 30 where trial_days > 30;
alter table signup_invites drop constraint signup_invites_trial_days_check;
alter table signup_invites add constraint signup_invites_trial_days_check check (trial_days between 1 and 30);
alter table signup_invites
  drop constraint signup_invites_prefilled_together,
  drop column promoter_name,
  drop column owner_phone,
  drop column owner_email,
  drop column shop_name,
  drop column owner_name;
