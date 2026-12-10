-- migrate:up

-- Free subscriptions (D-102, SPEC §19.2): the operator can let a shop use
-- ZuruPOS for free, open-ended (free_until null) or until a date. A fact like
-- the others; the status is still derived by subscriptionState().
alter table subscriptions
  add column free_since timestamptz,
  add column free_until date,
  add constraint subscriptions_free_until_needs_since check (free_until is null or free_since is not null);

alter table billing_events drop constraint billing_events_kind_check;
alter table billing_events add constraint billing_events_kind_check check (kind in (
  'trial_started', 'days_added', 'payment_recorded', 'paused', 'resumed',
  'dates_corrected', 'ended', 'reactivated', 'claim_rejected', 'free_started', 'free_ended'
));

-- zuru_app still creates only the signup row: never a free one.
drop policy signup_row_only on subscriptions;
create policy signup_row_only on subscriptions as restrictive for insert to zuru_app
  with check (
    paid_until is null and paused_manually_at is null and pause_reason_public is null
    and ended_at is null and not yearly_offered and free_since is null and free_until is null
    and trial_ends_at <= (now() at time zone 'UTC')::date + 31
  );

-- migrate:down
drop policy signup_row_only on subscriptions;
create policy signup_row_only on subscriptions as restrictive for insert to zuru_app
  with check (
    paid_until is null and paused_manually_at is null and pause_reason_public is null
    and ended_at is null and not yearly_offered
    and trial_ends_at <= (now() at time zone 'UTC')::date + 31
  );
alter table billing_events drop constraint billing_events_kind_check;
alter table billing_events add constraint billing_events_kind_check check (kind in (
  'trial_started', 'days_added', 'payment_recorded', 'paused', 'resumed',
  'dates_corrected', 'ended', 'reactivated', 'claim_rejected'
));
alter table subscriptions
  drop constraint subscriptions_free_until_needs_since,
  drop column free_until,
  drop column free_since;
