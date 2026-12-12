# ZuruPOS — Technical Specification (MVP)

| | |
|---|---|
| **Version** | 1.0 — final for MVP build |
| **Date** | 2026-11-16 |
| **Companion doc** | `docs/PRD.md` (read it first — this spec implements it) |
| **Audience** | The build agent and any engineer working on ZuruPOS |

---

## 0. Rules for the build agent

1. **Do not deploy** anything to any server, and do not connect to any remote host, unless the user explicitly asks in that moment. Local development only (Docker Compose on the dev machine).
2. Correctness of **money, stock and tenant isolation** outranks speed. Any change touching §3, §6, §7 or §8 must come with tests.
3. Code style: **functional over OOP** (plain functions and modules, no class hierarchies for business logic), **strict file separation** (one concern per file; route handlers, validation schemas, services and SQL queries in separate files), **small single-purpose commits** with clear messages.
4. Follow the milestone order in §16. Each milestone has exit criteria; don't start the next one until they pass.
5. When this spec is ambiguous, choose the option that is simpler and safer for money/stock, write the decision in `docs/DECISIONS.md`, and continue.
6. Never weaken an RLS rule, a test, or a validation to make something pass.

---

## 1. Architecture overview

```
┌──────────────────────────┐        ┌──────────────────────────┐
│  Cashier app (Flutter)   │        │  Dashboard (Nuxt 4)      │
│  Android tablet/phone    │        │  owner + manager, web    │
│  - ordering, payments    │        │  - reports, menu, stock  │
│  - PIN staff sessions    │        │  - settings, users       │
│  - BT / LAN printing     │        │                          │
└────────────┬─────────────┘        └────────────┬─────────────┘
             │ HTTPS JSON (/v1)                   │ HTTPS JSON (/v1, cookie session)
             └──────────────┬─────────────────────┘
                            ▼
              ┌──────────────────────────┐
              │  API (Node + Fastify)    │──────► Email provider (HTTP API)
              │  - auth, RLS context     │            ▲
              │  - pricing + stock txns  │            │
              │  - outbox worker         │────────────┘
              └────────────┬─────────────┘
                           ▼
              ┌──────────────────────────┐
              │  PostgreSQL 16+          │
              │  RLS on every tenant tbl │
              └──────────────────────────┘
```

- The **API is the only thing that talks to Postgres.** Both clients are untrusted.
- The **server is authoritative** for prices, totals, stock and permissions. The cashier app computes the same totals locally for instant display using the identical algorithm (§6), verified by shared test fixtures.
- One API process runs both HTTP and the outbox worker in MVP (worker can be split out later).
- Post-pilot (§12.7, O1–O3): a public online menu app (`apps/menu`, Nuxt SSR) at `menu.zurupos.com`. It reads only through the API's public routes; it has no database access and no credentials.

## 2. Tech stack and repository layout

### Stack

| Layer | Choice |
|---|---|
| API runtime | Node.js 22 LTS, TypeScript (strict) |
| HTTP framework | Fastify 5, schemas with TypeBox, `@fastify/swagger` to emit OpenAPI 3.1 |
| DB access | Kysely + `pg` (node-postgres). Raw `sql` template where needed. No heavy ORM. |
| Migrations | `dbmate` with plain `.sql` files (RLS policies live in SQL) |
| Database | PostgreSQL 16+ |
| Password/PIN hashing | `argon2` (argon2id) |
| Logging | `pino` (Fastify default), request id on every log line |
| Email | `EmailProvider` interface; default implementation: Resend HTTP API; second implementation: SMTP via `nodemailer` |
| Online menu (§12.7) | Nuxt 4 SSR (`apps/menu`), TailwindCSS, no Nuxt UI (small pages); page components, templates and the colour function in `packages/menu-ui`, shared with the dashboard preview |
| Images (§12.7) | `sharp` in the API; `@fastify/multipart` for uploads |
| Media storage (§12.7) | `MediaStore` interface: S3 API (Cloudflare R2, public via `media.zurupos.com`) in production, a local folder served by the API in dev/test |
| Dashboard | Nuxt 4, Nuxt UI, TailwindCSS, `@nuxtjs/i18n` (id default, en), charts via a lightweight lib (e.g. `vue-echarts` or Chart.js wrapper) |
| Cashier app | Flutter (current stable), Dart 3, Riverpod for state, `dio` for HTTP, `drift` (SQLite) for local cache/outbox, `flutter_secure_storage` for device token, `intl` for formatting/i18n |
| Printing | ESC/POS byte generation (e.g. `esc_pos_utils_plus` or equivalent); Bluetooth classic SPP plugin for Android (evaluate maintained options, wrap behind interface); `dart:io` `Socket` for network printers |
| API tests | Vitest; integration tests against a real Postgres (Docker) — never mocks for DB |
| Flutter tests | `flutter_test`, widget tests for cart/payment |
| Local dev | Docker Compose: `postgres`, `api`, `dashboard`, `mailpit` (catches emails locally) |

### Repository layout (monorepo)

```
zurupos/
  docs/
    PRD.md
    SPEC.md
    DECISIONS.md
  db/
    migrations/            # dbmate .sql files
    seeds/                 # dev + demo seed (sample coffee shop)
  apps/
    api/
      src/
        app.ts             # fastify instance, plugins
        server.ts          # entrypoint
        config/            # env parsing (validated)
        db/                # kysely instance, types, withTenant()
        auth/              # dashboard sessions, device pairing, PIN sessions, guards
        modules/
          menu/            # routes.ts, schemas.ts, service.ts, queries.ts
          inventory/
          recipes/
          orders/
          discounts/
          reports/
          users/
          devices/
          settings/
          online-menu/     # owner/manager endpoints, §12.7
          public-menu/     # unauthenticated read + view beacon, §12.7
        media/             # MediaStore (s3 | local), image pipeline
        domain/
          pricing.ts       # pure functions, §6
          recipe-resolve.ts# pure functions, §7
          avg-cost.ts      # pure functions, §7.4
        outbox/            # enqueue + worker + email templates
      test/
        fixtures/pricing-cases.json   # shared with Flutter
        rls/               # isolation suite, §3.6
    dashboard/             # Nuxt 4 app
    cashier/               # Flutter app
    menu/                  # public online menu, Nuxt 4 SSR (§12.7)
  packages/
    api-client-ts/         # generated from OpenAPI for dashboard
    menu-ui/               # online menu components, templates, accent colour (§12.7)
  docker-compose.yml
  .env.example
```

- OpenAPI emitted by the API is the **contract**. Generate the TS client for the dashboard from it; the Dart client can be generated (`openapi-generator` dart-dio) or hand-written from it — keep it in `apps/cashier/lib/api/`.
- `apps/api/test/fixtures/pricing-cases.json` is copied/symlinked into the Flutter test folder by a script so both sides test the same cases.

## 3. Multi-tenancy and Row Level Security

Every shop is a **tenant**. Every tenant-owned row has `tenant_id uuid not null`. Isolation is enforced twice: by the API (every query filters by tenant) and by Postgres RLS (safety net that must hold even if the API has a bug).

### 3.1 Database roles

| Role | Purpose | Attributes |
|---|---|---|
| `zuru_owner` | Owns schema, runs migrations | `NOLOGIN` in prod (migrations run via a login role that `SET ROLE zuru_owner`), owns all tables |
| `zuru_app` | The API's runtime login | `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`, **does not own any table** |
| `zuru_operator` | The operator console's login (B3, §19.5, D-104) | as `zuru_app`; created by `db/init/01-operator-role.sh`. Reaches tenant tables only through their `operator_access` policies and the §19.5 column grants |

- `zuru_app` gets only `SELECT, INSERT, UPDATE` (and `DELETE` only where explicitly listed) on tenant tables, `USAGE` on sequences, `EXECUTE` on the `auth.*` functions in §3.4.
- **Never** connect the API as `postgres`, as a superuser, or as the table owner. Superusers and table owners bypass RLS silently.
- `zuru_operator` (§19.5) runs the operator API and its jobs with the same startup guard. It never sets `app.tenant_id`; it may call `app_current_tenant()` only because every `tenant_isolation` policy is evaluated next to `operator_access`.
- **Support access (S1, §20, D-105):** `zuru_operator` additionally gets `SELECT (tenant_id, expires_at, revoked_at)` on the tenant table `support_grants` (with an `operator_access` policy, `for select using (true)`), `INSERT` on the system table `support_handoffs`, and `SELECT (expires_at)` + `DELETE` there for the daily cleanup of rows older than a day (the `SELECT` on the one column is what the cleanup's `WHERE` needs; D-106). It never reads or writes anything else inside a shop: work inside a shop happens through the dashboard API as `zuru_app`, in a `support` session (§5.6).
- **Startup guard (D-024):** on boot the API (and the worker) checks `current_user` and refuses to start if the role is superuser, has `BYPASSRLS`, is a member of `zuru_owner`, or owns any table in `public`/`auth`. `zuru_app` and `zuru_worker` have no `CREATE` on schemas `public` and `auth`.

### 3.2 Table rules

For **every** tenant table:

```sql
alter table <t> enable row level security;
alter table <t> force row level security;

create policy tenant_isolation on <t>
  using (tenant_id = app_current_tenant())
  with check (tenant_id = app_current_tenant());
```

Helper (owned by `zuru_owner`, `SECURITY INVOKER`, `STABLE`):

```sql
create function app_current_tenant() returns uuid
language sql stable as $$
  select nullif(current_setting('app.tenant_id', true), '')::uuid
$$;
```

- `current_setting(..., true)` returns NULL when unset → `tenant_id = NULL` is never true → **no rows visible and no writes allowed without a tenant context.** This is the intended fail-closed behaviour.
- The `tenants` table uses `using (id = app_current_tenant())`.
- All views must be created `with (security_invoker = true)`.
- **No `SECURITY DEFINER` functions** touch tenant data, except the explicitly reviewed `auth.*` functions in §3.4.
- Child tables carry their own `tenant_id` (denormalised) and composite foreign keys `(tenant_id, parent_id) references parent(tenant_id, id)` so a child can never point at another tenant's parent. Parents therefore need `unique (tenant_id, id)`.
- **Narrower `zuru_app` access on the billing tables (§19.4, D-101).** Besides `tenant_isolation`, two tables carry a `RESTRICTIVE` insert policy `to zuru_app`, so zuru_app can write only what signup writes: `subscriptions.signup_row_only` (no payment, pause, end, yearly offer or free period; trial ending at most 90 days ahead, §20.7) and `billing_events.trial_started_only`. Column privileges keep `billing_events.note_internal` unreadable and limit inserts on `billing_events` and `payment_claims` to the columns zuru_app fills. zuru_app has no `UPDATE` on `subscriptions`, `billing_events` or `payment_claims`; the operator changes those (B3).

### 3.3 Request lifecycle

Every authenticated request that touches tenant data runs inside `withTenant(tenantId, fn)`:

```ts
// apps/api/src/db/with-tenant.ts
export const withTenant = <T>(db: Kysely<DB>, tenantId: string, fn: (trx: Transaction<DB>) => Promise<T>) =>
  db.transaction().execute(async (trx) => {
    await sql`select set_config('app.tenant_id', ${tenantId}, true)`.execute(trx); // true = LOCAL to this txn
    return fn(trx);
  });
```

- `set_config(..., true)` is equivalent to `SET LOCAL`: the value disappears at commit/rollback, so a pooled connection can never carry one tenant's context into another request. **Never use session-level `SET`.**
- `tenantId` comes **only** from the verified session/device token, never from the request body, query or path.
- Route handlers never receive a raw `db`; they receive `trx` from `withTenant`. Enforce with a Fastify decorator, e.g. `request.tenantTx(fn)`.
- Queries still include `where tenant_id = :tenantId` (defence in depth).

### 3.4 Pre-tenant lookups (the only RLS exceptions)

Login and token verification happen before a tenant is known. These use a small set of `SECURITY DEFINER` functions in a dedicated `auth` schema, owned by `zuru_owner`, with `set search_path = pg_catalog, public, pg_temp` pinned (`pg_temp` last), each returning the minimum columns needed:

| Function | Returns |
|---|---|
| `auth.find_login_by_email(email text)` | `user_id, tenant_id, role, password_hash, is_active` for owner/manager |
| `auth.find_session(token_hash bytea)` | `session_id, user_id, tenant_id, role, kind, device_id, expires_at, revoked_at` |
| `auth.find_device(token_hash bytea)` | `device_id, tenant_id, revoked_at` |
| `auth.find_password_reset(token_hash bytea)` | `user_id, tenant_id, expires_at, used_at` |
| `auth.report_schedule()` (R3, D-075; widened in B2, D-103) | `tenant_id, timezone, business_day_cutoff_hour, daily_summary_enabled, weekly_summary_enabled` for every shop whose owner is active and has an email (report emails on or off: billing reminders go to all) |
| `auth.find_public_menu(slug citext)` (O2, D-081) | `tenant_id, current_slug`, only for a published menu of a shop with an active owner |

Because §3.2 forces RLS on the owner too, each looked-up table (`users`, `sessions`, `devices`, `password_resets`) has one extra policy, `auth_definer_lookup`: `for select to zuru_owner using (true)`. It is SELECT-only and only for the NOLOGIN owner role; `zuru_app` is never a member of `zuru_owner` (see D-024).

After the lookup, all further work (PIN check, session creation, etc.) runs inside `withTenant`. These functions are the **complete** list of exceptions; adding one requires a `DECISIONS.md` entry and an isolation test. All six are live; the sixth came with O2 (migration `20261127200000_find_public_menu`, D-081, deployed 2026-11-27). Its `auth_definer_lookup` policies (SELECT-only, `zuru_owner`) are on `menu_slugs`, `menu_profiles` and `users`.

### 3.5 System tables (no tenant RLS)

- `outbox` (§10): `zuru_app` gets `INSERT` only. The worker uses a separate login role `zuru_worker` with `SELECT, UPDATE` on `outbox` only and no access to tenant tables. Email content is fully rendered at enqueue time inside the tenant transaction.
- `schema_migrations` (dbmate).
- `support_handoffs` (S1, §20.4): one-use, 60-second tokens from the console into a shop's dashboard (`token_hash`, `tenant_id`, `operator_id`, `operator_name`, `expires_at`, `used_at`). `zuru_app` gets `SELECT` and `UPDATE (used_at)` only (the handoff is spent before any tenant is known, so it can't be a tenant table, and it is not a definer function); `zuru_operator` gets `INSERT`, `SELECT (expires_at)` and `DELETE` (§3.1). Rows hold a token hash and an operator's display name, no shop data.
- Operator tables (§19.4, B1): `operators`, `operator_sessions`, `operator_log`: no `zuru_app` or `zuru_worker` access. `signup_invites`: `zuru_app` gets `SELECT` and `UPDATE (used_at, used_by_tenant_id)` only. They hold no shop data (invites store only a token hash). `receipt_counters` and `operator_digest_runs` (B3): `zuru_operator` only. `outbox` rows of kind `operator_digest` and `signup_invite` (§20.7) have no `tenant_id` (a check keeps every other kind tied to a shop); `zuru_operator` may insert into `outbox`.

### 3.6 Mandatory isolation test suite

Location: `apps/api/test/rls/`. Runs in CI against real Postgres as `zuru_app`. Must pass before any milestone after M1 is considered done.

1. **DB-level:** with no `app.tenant_id` set, `select count(*)` on every tenant table returns 0, and every `insert` fails.
2. **DB-level:** with tenant A set, rows of tenant B are invisible; `update`/`delete` targeting B's ids affect 0 rows; `insert` with `tenant_id = B` fails the `with check`.
3. **DB-level:** a script enumerates `pg_class` for all tables in `public` and asserts every table except the allowlist (`outbox`, `schema_migrations`, the §19.4 operator tables `operators`, `operator_sessions`, `operator_log`, `signup_invites`, the B3 tables `receipt_counters`, `operator_digest_runs`, and `support_handoffs` (S1)) has `relrowsecurity = true` and `relforcerowsecurity = true`. New tables without RLS fail the build.
4. **DB-level:** assert `zuru_app` is not superuser, has no `BYPASSRLS`, owns no tables, is not a member of `zuru_owner`, and neither `zuru_app` nor `zuru_worker` has `CREATE` on schemas `public` or `auth`.
5. **DB-level:** assert the only `SECURITY DEFINER` functions are the six in §3.4. The only policies besides `tenant_isolation` are the §3.4 `auth_definer_lookup` ones the two `zuru_app` insert limits in §3.2, and `operator_access` (B3) on `tenants`, `users`, `subscriptions`, `payment_claims`, `billing_events`, `tenant_daily_stats`, `menu_profiles` and (S1) `support_grants`.
6. **API-level:** create shops A and B with full data. For **every** route in the OpenAPI document, call it with A's credentials using B's resource ids → expect 404 (never 200, never B's data). The test iterates the OpenAPI spec so new routes are covered automatically. **From S1** the sweep runs once more with a `support` session of shop A (§5.6): B's ids are still 404 on every route, and every route the `support` role isn't allowed answers 403, never data.
7. **API-level:** a device token from shop A plus a PIN of a user from shop B → rejected.
8. **Pooling:** run 50 concurrent requests alternating tenants A/B on a small pool (size 2); every response contains only its own tenant's data.
9. **Public routes** (`/v1/public/*`, O2): they take a slug, not credentials, and are meant to show a shop's published data, so the #6 sweep skips them. Instead: A's slug never returns any of B's rows; an unpublished menu, an unknown slug and a shop without an active owner are `404`; hidden, inactive and archived items and categories never appear; the response holds exactly the fields in §12.7 (schema with `additionalProperties: false`); the page data is read in a `read only` transaction. Include them in #8 (concurrent public requests for A's and B's slugs).
10. **Billing (§19.5, from B1):** `zuru_app`'s table and column privileges on the billing and operator tables equal the lists in §3.2, §3.5 and §19.4; `zuru_app` can't read `note_internal`, can't update `subscriptions`, `billing_events` or `payment_claims`, can't insert a `billing_events` row other than `trial_started` nor a `subscriptions` row other than signup's, can't decide a claim, and has no privilege on `operators`, `operator_sessions` or `operator_log`. From B3, `test/rls/operator.test.ts`: the §19.5 `zuru_operator` checks (role attributes, grants equal the allowlist column by column, no privilege on orders, menus, stock or staff, `operator_access` only on its tables, owners only in `users`, menus can only be switched off).
11. **Support access (§20.5, from S1),** `test/rls/support.test.ts`, `test/support-access/` and the additions to #3, #5, #6 and #10: the operator's new grants are exactly the §3.1 columns; `support_handoffs` is in the allowlist with `zuru_app` limited to `SELECT` + `UPDATE (used_at)`; a revoked or expired grant ends an open support session on its next request; the support user never appears in staff, picker, roster or users responses; PIN login, pairing and password login refuse it; a handoff token works once and only within 60 s; one support user per shop (unique index) with no PIN and no password.

## 4. Data model

Conventions:
- Primary keys `uuid` (generated by `gen_random_uuid()` server-side, or supplied by client where noted for idempotency/offline readiness).
- **Money:** `bigint`, whole rupiah. Never floats, never `numeric` for money.
- **Percentages:** integer **basis points** (`1000` = 10.00%).
- **Ingredient quantities:** `numeric(14,3)` in the ingredient's base unit.
- **Unit cost:** `numeric(16,4)` rupiah per base unit (only cost may have fractions; converted to whole rupiah when it becomes money in reports, rounded half-up).
- Timestamps `timestamptz`, stored UTC. Business dates are `date` computed in the tenant's timezone (§12.1).
- `created_at`, `updated_at` on every table; `updated_at` maintained by trigger (needed later for offline sync).
- Soft delete via `archived_at` for menu entities and ingredients referenced by history. Never hard-delete rows referenced by orders or movements.
- Every tenant table: `tenant_id uuid not null references tenants(id)`, RLS per §3.2, `unique (tenant_id, id)`.

### 4.1 Tables

**tenants**
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| name, address, phone | text | |
| timezone | text | default `Asia/Jakarta`; validated against IANA list |
| business_day_cutoff_hour | smallint | 0–6, default 0 (orders before cutoff count to previous day) |
| receipt_header, receipt_footer | text | |
| service_charge_enabled | bool | default false |
| service_charge_bps | int | 0–10000 |
| tax_enabled | bool | default false |
| tax_name | text | default `PB1` |
| tax_bps | int | 0–10000 |
| tax_on_service_charge | bool | default true |
| enabled_payment_methods | text[] | default all six |
| low_stock_alerts_enabled | bool | default true |
| alert_extra_emails | text[] | default `{}` |
| idle_lock_minutes | smallint | default 15; 0 = off |
| daily_summary_enabled, weekly_summary_enabled | bool | default true; report emails (§12.6, R3) |

**users**
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| tenant_id | uuid | |
| name | text | |
| role | text | check in (`owner`,`manager`,`cashier`,`employee`) |
| email | citext null | required for owner/manager; **globally unique** where not null (MVP: one email = one shop) |
| password_hash | text null | owner/manager only |
| pin_hash | text | argon2id of 4–6 digit PIN |
| locale | text | `id` (default) \| `en` — UI and email language |
| is_active | bool | |
| last_login_at | timestamptz null | |
- Exactly one active `owner` per tenant (partial unique index).

**pin_attempts** — `tenant_id, user_id, device_id, failed_count, locked_until` (unique on user+device).

**devices** — `id, tenant_id, name, token_hash bytea unique, paired_by_user_id, last_seen_at, revoked_at, app_version`.

**sessions** — `id, tenant_id, user_id, kind ('dashboard'|'staff'), device_id null, token_hash bytea unique, expires_at, revoked_at, last_used_at`.

**password_resets / invites** — `id, tenant_id, user_id, token_hash, purpose ('reset'|'invite'), expires_at, used_at`.

**categories** — `id, tenant_id, name, sort, is_active, archived_at`.

**items**
| column | type | notes |
|---|---|---|
| id, tenant_id | uuid | |
| category_id | uuid | composite FK |
| name | text | |
| price | bigint | ≥ 0, excludes tax |
| color | text | tile colour token |
| sort | int | |
| is_active | bool | shown in POS at all |
| is_available | bool | sold-out toggle |
| show_online | bool | default true; shown on the online menu (§12.7, O1) |
| is_recommended | bool | default false; at most 5 non-archived per tenant (§12.7) |
| photo_media_id | uuid null | composite FK to `media`; online menu only, never in bootstrap |
| archived_at | timestamptz null | |

**modifier_groups** — `id, tenant_id, name, selection ('single'|'multiple'), min_select int, max_select int, sort, archived_at`. Validation: `0 ≤ min ≤ max`; single ⇒ `max = 1`; required ⇔ `min ≥ 1`.

**modifier_options** — `id, tenant_id, group_id, name, price_delta bigint (may be 0; negative not allowed in MVP), is_default bool, sort, is_active, archived_at`. Single-select groups: at most one default.

**item_modifier_groups** — `tenant_id, item_id, group_id, sort`, pk `(item_id, group_id)`.

**ingredients**
| column | type | notes |
|---|---|---|
| id, tenant_id | uuid | |
| name | text | unique per tenant among non-archived |
| base_unit | text | check in (`g`,`ml`,`pcs`) |
| stock_qty | numeric(14,3) | may be negative |
| low_stock_threshold | numeric(14,3) | ≥ 0; 0 disables alerts for this ingredient |
| avg_cost | numeric(16,4) | rupiah per base unit, ≥ 0 |
| purchase_unit_name | text null | e.g. `Karton` |
| purchase_unit_size | numeric(14,3) null | base units per purchase unit, > 0 |
| low_stock_alerted_at | timestamptz null | §8 |
| archived_at | timestamptz null | |

**recipe_lines** — `id, tenant_id, item_id, ingredient_id, qty numeric(14,3) > 0`, unique `(item_id, ingredient_id)`.

**modifier_option_effects**
| column | type | notes |
|---|---|---|
| id, tenant_id | uuid | |
| option_id | uuid | |
| effect | text | `add` \| `remove` \| `replace` |
| ingredient_id | uuid | for `add`: ingredient to add; for `remove`: ingredient to remove; for `replace`: the **new** ingredient |
| target_ingredient_id | uuid null | for `replace` only: the ingredient being replaced |
| qty | numeric(14,3) null | `add`: required > 0. `remove`: null. `replace`: null = keep original qty, else new qty |
| sort | int | |

**discounts** — `id, tenant_id, name, kind ('percent'|'fixed'), value bigint (bps for percent, rupiah for fixed), scope ('item'|'order'), is_active, archived_at`.

**order_counters** — `tenant_id, business_date, last_number int`, pk `(tenant_id, business_date)`.

**orders**
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| tenant_id | uuid | |
| client_order_id | uuid | generated by device; `unique (tenant_id, client_order_id)` — idempotency key |
| order_number | int | daily sequence |
| business_date | date | |
| status | text | `paid` \| `voided` (check constraint; must stay extensible — see §14.2) |
| source | text | `pos` (only value in MVP); `qr` reserved for QR table ordering |
| order_type | text | `dine_in` \| `takeaway` |
| customer_name, note | text null | |
| subtotal | bigint | Σ line gross |
| item_discount_total | bigint | |
| order_discount_id | uuid null | |
| order_discount_name | text null | snapshot |
| order_discount_kind / value | text / bigint null | snapshot (custom discounts have null id) |
| order_discount_amount | bigint | |
| net_sales | bigint | |
| service_charge_bps / amount | int / bigint | snapshot + result |
| tax_name / tax_bps / tax_on_service_charge / tax_amount | | snapshot + result |
| total | bigint | |
| paid_total | bigint | = total |
| change_due | bigint | |
| cogs_total | bigint | Σ line cogs, rounded |
| created_by_user_id | uuid | |
| device_id | uuid | |
| client_created_at | timestamptz | device clock, informational |
| paid_at | timestamptz | server time |
| voided_at, voided_by_user_id, void_approved_by_user_id, void_reason, void_restock | | |

**order_lines** — `id, tenant_id, order_id, line_no, item_id, item_name (snapshot), category_name (snapshot), unit_price (item price snapshot), modifiers_unit_total, qty int > 0, line_gross, discount_id null, discount_name null, discount_kind null, discount_value null, discount_amount, line_net (= line_gross − discount_amount), note, cogs numeric(16,4)`.

**order_line_modifiers** — `id, tenant_id, order_line_id, option_id, group_name (snapshot), option_name (snapshot), price_delta (snapshot)`.

**payments** — `id, tenant_id, order_id, seq, method ('cash'|'qris'|'debit'|'credit'|'transfer'|'other'), amount bigint > 0, tendered bigint null (cash only, ≥ amount), provider text null, reference text null`.

**stock_movements** (append-only: `zuru_app` has no `UPDATE`/`DELETE` grant)
| column | type | notes |
|---|---|---|
| id, tenant_id | uuid | |
| ingredient_id | uuid | |
| type | text | `sale` \| `void_return` \| `stock_in` \| `waste` \| `count_adjust` |
| qty_delta | numeric(14,3) | negative for sale/waste |
| unit_cost | numeric(16,4) | avg cost at time (or purchase unit cost for stock_in) |
| total_cost | bigint null | stock_in: amount paid |
| balance_after | numeric(14,3) | |
| order_id | uuid null | sale / void_return |
| reason | text null | waste reason code / note |
| counted_qty | numeric(14,3) null | count_adjust |
| created_by_user_id | uuid | |
| created_at | timestamptz | |

**audit_log** (append-only) — `id, tenant_id, actor_user_id, action, entity_type, entity_id, data jsonb, created_at`. Actions logged at minimum: void, custom discount, price change, recipe change, user create/deactivate/role change/PIN reset, device pair/revoke, settings change, stock count.

**Online menu tables** (O1, §12.7; all tenant tables with RLS per §3.2)

**media** — `id, tenant_id, purpose ('item'|'logo'|'cover'|'gallery'), storage_key text unique (random, 32 hex; never contains a tenant or item id), width int, height int (of the largest variant), bytes int (of the upload), created_at`. Variants are derived from the key (§12.7).

**menu_profiles** — one row per tenant, pk `tenant_id`.
| column | type | notes |
|---|---|---|
| tenant_id | uuid pk | |
| is_published | bool | default false |
| published_at | timestamptz null | |
| description | text null | ≤ 160 characters |
| template | text | check in (`foto`,`papan`,`hangat`), default `papan` |
| accent_color | text | check `^#[0-9a-f]{6}$`, default `#6b4f3a` |
| background_color, text_color | text null | check `^#[0-9a-f]{6}$`; null = the template's colour (D-096) |
| load_animation | text | check in (`none`,`fade`,`rise`,`cascade`), default `none` (D-096) |
| logo_media_id, cover_media_id | uuid null | composite FKs to `media` |
| whatsapp | text null | digits only, `62` + 8–13 digits |
| instagram | text null | handle, `^[a-z0-9._]{1,30}$` |
| maps_url | text null | `https://` on `google.com/maps`, `maps.google.com`, `maps.app.goo.gl` or `goo.gl/maps` only |

The shop name and address come from `tenants.name` and `tenants.address` (the same as the receipt).

**menu_slugs** — `slug citext pk, tenant_id, is_current bool, created_at`; partial unique `(tenant_id) where is_current`. The primary key on `slug` alone makes a slug unique across all shops; constraint checks aren't filtered by RLS, so a slug taken by another shop fails the insert. Rows are never deleted (D-080).

**menu_hours** — `tenant_id, weekday smallint (1 = Monday … 7), opens time, closes time`, pk `(tenant_id, weekday)`, check `opens <> closes`. `closes < opens` means it closes after midnight. A weekday without a row is closed; no rows at all hides the hours.

**menu_gallery** — `id, tenant_id, media_id (composite FK), created_at`; at most 6 per tenant; ordered by `created_at`.

**menu_views_daily** — `tenant_id, business_date, source ('qr'|'link'), views int`, pk `(tenant_id, business_date, source)`.

**outbox** (system table, §3.5) — `id, tenant_id, kind, to_addresses text[], subject, html, text, status ('pending'|'sent'|'failed'), attempts, next_attempt_at, last_error, created_at, sent_at`.

## 5. Authentication and authorization

### 5.1 Dashboard (owner, manager)
- `POST /v1/auth/login` email + password → argon2id verify → create `sessions(kind='dashboard')`, 30-day sliding expiry → httpOnly, `Secure`, `SameSite=Lax` cookie containing a random 32-byte token (DB stores SHA-256 hash only).
- CSRF: state-changing requests require header `X-Requested-With: zuru` and same-origin check.
- Login rate-limited per IP and per email (e.g. 10/15 min). Generic error message.
- Password rules: ≥ 8 chars, checked against a small common-password list.
- Password reset and manager invite via emailed single-use token (expires 1 h / 72 h).

### 5.2 Device pairing
1. Cashier app first launch → *Pair this device* → owner/manager enters email + password and a device name.
2. `POST /v1/devices/pair` → verifies credentials and role → creates `devices` row → returns a random 32-byte **device token** once. DB stores SHA-256 hash.
3. App stores token in `flutter_secure_storage`. Every request from the app sends `X-Device-Token`.
4. Owner can revoke a device in the dashboard → all its staff sessions are revoked immediately.

### 5.3 Staff PIN sessions (on a paired device)
- `GET /v1/device/staff` (device token only) → list of active users `{id, name, role}` for the picker. No other data.
- `POST /v1/device/sessions` `{user_id, pin}` + device token → checks `pin_attempts`; on success creates `sessions(kind='staff', device_id)` valid 12 h, returns staff token (sent as `Authorization: Bearer`). Every app request then carries **both** device token and staff token; both must be valid and belong to the same tenant.
- 5 consecutive failures for (user, device) → `locked_until = now + 5 min`; reset on success. Also rate-limit per device (30 attempts / 5 min).
- *Switch user* and idle auto-lock revoke the current staff session client-side and server-side (`DELETE /v1/device/sessions/current`).
- PINs: 4–6 digits, argon2id hashed, not required to be unique (user is picked first). Reject trivially weak PINs (`0000`, `1234`, `1111`… list).

### 5.4 Manager approval (step-up)
For actions a cashier can't do alone (void), the request includes `approval: {user_id, pin}`. The API verifies, inside the tenant transaction, that the approver is an active owner/manager of the same tenant, the PIN matches (same lockout rules on that device), and records `void_approved_by_user_id` + audit log. Approval is single-use per request.

### 5.5 Authorization
- Roles: `owner`, `manager`, `cashier`, `barista`, and (S1, §20.3) `support`: one hidden user per shop, no PIN, no password, no email, that only a `support` session uses. It holds `menu.manage`, `menu.availability`, `stock.adjust`, `stock.view`, `settings.view`, `dashboard.access` and `online_menu.items`; nothing on orders, reports, costs, users, devices, settings changes, billing, support access or the audit log. `support.manage` (grant, extend, turn off) and `audit.view` are owner-only.
- Implement the PRD §6 permission matrix as one table in code: `apps/api/src/auth/permissions.ts` mapping `permission → roles[]`. Routes declare `requires: 'orders.void'` etc. One guard function checks it. No inline role checks scattered in handlers.
- Owner-only data (avg cost, cogs, margin, stock value, sales reports) is **removed from responses** for other roles (separate response schemas), not just hidden in UI.

### 5.6 Support sessions (S1, §20.3–§20.4, D-105)
- Session kinds are `dashboard`, `staff` and `support`. A `support` session belongs to the shop's support user, carries `support_grant_id`, `support_operator_id` and `support_operator_name`, and lasts 2 h or until the grant ends, whichever is first (no sliding expiry). It uses the normal dashboard cookie.
- `POST /v1/auth/support` `{token}` (no session; CSRF rules of §5.1; rate-limited per IP, 20 / 15 min) spends a `support_handoffs` row in one `UPDATE … WHERE used_at IS NULL AND expires_at > now()`; used, expired and unknown tokens get the same `400`. Then, in `withTenant(handoff.tenant_id)`, it requires an active grant and a shop that hasn't ended, creates the support user if missing and the session, and writes `support.session_start` to the audit log.
- Every request of a support session re-reads its grant: revoked or past `expires_at` → `401`, so turning access off ends an open session on its next request. A session's kind and its user's role must agree (`support` ↔ `support`).
- Every audit entry written in a support session carries `data.support = {operator_id, operator_name}`; the owner's audit log shows it as *Zuru Support (name)*.
- The support user never appears in users, staff, picker or void-approver lists, and password login, PIN login and pairing refuse it.

## 6. Pricing engine (pure functions)

`apps/api/src/domain/pricing.ts` and a Dart port `apps/cashier/lib/domain/pricing.dart`. Identical behaviour, verified by `pricing-cases.json` (≥ 40 cases: no tax, tax only, service only, both, tax on/off service, percent/fixed item and order discounts, discount larger than line, multi-qty, rounding .5 boundaries, zero-price items, split payments).

### 6.1 Rounding
All money results are integers. Percentage application:
```
pct(amount, bps) = floor((amount * bps + 5000) / 10000)   // half-up, amount ≥ 0
```
Use `bigint` in TS and `int` (64-bit) in Dart. No floating point anywhere in money paths.

### 6.2 Line
```
modifiers_unit_total = Σ selected option.price_delta
unit_total          = item.price + modifiers_unit_total
line_gross          = unit_total * qty
line_discount:
  none     → 0
  percent  → pct(line_gross, value)
  fixed    → min(value * qty, line_gross)       // fixed item discount is per unit
line_net            = line_gross − line_discount
```

### 6.3 Order
```
subtotal            = Σ line_gross
item_discount_total = Σ line_discount
after_items         = subtotal − item_discount_total
order_discount:
  none     → 0
  percent  → pct(after_items, value)
  fixed    → min(value, after_items)
net_sales           = after_items − order_discount
service_charge      = service_enabled ? pct(net_sales, service_bps) : 0
tax_base            = net_sales + (tax_on_service_charge ? service_charge : 0)
tax                 = tax_enabled ? pct(tax_base, tax_bps) : 0
total               = net_sales + service_charge + tax
```

### 6.4 Payments validation
- `Σ payment.amount == total` exactly (reject otherwise with `PAYMENT_MISMATCH`).
- Cash lines: `tendered ≥ amount`; `change_due = Σ (tendered − amount)` over cash lines.
- Non-cash lines: `tendered` must be null.
- Method must be in tenant's `enabled_payment_methods`.
- `total == 0` (fully discounted) → zero payment lines allowed; record method-less order.
- UI helper for split: the remaining amount pre-fills the next payment line.

### 6.5 Validation of selections
- Item must be active, available, not archived, same tenant.
- Every modifier group attached to the item: selected count within `[min_select, max_select]`; options must belong to that group and be active.
- Options from groups not attached to the item → reject.
- Discount: preset must be active and match scope; custom discount allowed only for owner/manager sessions; percent `1..10000` bps, fixed `> 0`.
- `qty` integer 1–999.

## 7. Recipes and stock

### 7.1 Recipe resolution (pure function)
`resolveIngredients(itemRecipe, selectedOptionsWithEffects, qty) → Map<ingredient_id, qty>`

1. Start: `M = { ingredient_id → qty }` from `recipe_lines` of the item.
2. Order selected options by `(group sort, option sort)`; within each option order effects by `sort`. Apply effects in **three passes** across all selected options: all `remove`, then all `replace`, then all `add`:
   - `remove(ing)`: delete `M[ing]` (no-op if absent).
   - `replace(target → ing, qty?)`: if `M[target]` exists: `q = qty ?? M[target]`; delete `M[target]`; `M[ing] = (M[ing] ?? 0) + q`. If `target` absent: no-op (log at debug).
   - `add(ing, qty)`: if `ing` was the `target` of a `replace` applied in this resolution, redirect to that replace's new ingredient (`ing = replacement`). Then `M[ing] = (M[ing] ?? 0) + qty`. (So *Large* "+50 ml fresh milk" combined with *Oat milk* adds 50 ml **oat** milk.)
3. Multiply every value by line `qty`.
4. Drop zero entries. Values are never negative (inputs are validated `> 0`).

Examples that must be unit tests:
- Kopi Susu (beans 18, milk 150, aren 20, cup12 1, lid 1) + *Oat milk* (replace milk→oat, qty null) + *Extra shot* (add beans 18) + *Less sugar* (replace aren→aren qty 10) ×2 → beans 72, oat 300, aren 20, cup12 2, lid 2.
- Kopi Susu ×1 + *Large* (replace cup12→cup16; add fresh milk 50) + *Oat milk* (replace milk→oat) → beans 18, **oat 200, fresh milk 0** (add redirected), aren 20, cup16 1, lid 1. Test this explicitly.
- If a modifier adds an ingredient that was **not** replaced (e.g. *Vanilla syrup* add 15 ml), it is simply added.
- Item with no recipe → empty map.

The dashboard recipe editor shows a **preview**: pick modifier options → see exact deduction for 1 unit (calls the same resolution via `POST /v1/recipes/preview`).

### 7.2 Order completion transaction (`POST /v1/orders`)
Single DB transaction inside `withTenant`:

1. **Idempotency:** `select` by `(tenant_id, client_order_id)`. If found → return the existing order (HTTP 200, same body). Otherwise continue; the unique constraint also guards races (on conflict → re-read and return existing).
2. Load items, options, effects, recipes, discounts referenced; validate (§6.5).
3. Compute pricing (§6) server-side. If the client sent `expected_total` and it differs → reject `PRICE_CHANGED` with the new breakdown (menu changed between cache and submit; the app shows the new total and asks the cashier to confirm).
4. Validate payments (§6.4).
5. Compute `business_date` (§12.1). Allocate order number:
   ```sql
   insert into order_counters (tenant_id, business_date, last_number) values ($1, $2, 1)
   on conflict (tenant_id, business_date) do update set last_number = order_counters.last_number + 1
   returning last_number;
   ```
6. Insert `orders`, `order_lines`, `order_line_modifiers`, `payments`.
7. Resolve ingredients per line (§7.1); aggregate across lines into `{ingredient_id → total_qty}`.
8. Lock ingredient rows **in ascending id order** (`select … for update` ordered by id) to avoid deadlocks.
9. For each ingredient: `stock_qty -= qty`; insert `stock_movements(type='sale', qty_delta=-qty, unit_cost=avg_cost, balance_after, order_id)`.
10. Line COGS = Σ(ingredient qty × avg_cost) for that line; `orders.cogs_total = round_half_up(Σ line cogs)`.
11. Low-stock check (§8) for touched ingredients; enqueue alert email in the same transaction.
12. Usage count (§19.4, B1): upsert the shop's `tenant_daily_stats` row for the order's `business_date` (`orders_paid + 1`, `first_order_at`/`last_order_at` from `paid_at`). It is the transaction's last write, so its row lock is always taken last. A repeated `client_order_id` never reaches it (step 1 returns, or the lost race at step 6 rolls back), so each order counts once.
13. Commit. Return full order (lines, payments, totals, order number) for printing.

Stock never blocks a sale. Archived ingredients still deduct (recipes keep working until edited).

### 7.3 Void (`POST /v1/orders/:id/void`)
Body: `{reason, restock: bool, approval?}`. Transaction:
1. Lock the order row; must be `paid`.
2. Permission: owner/manager directly; cashier requires valid `approval` (§5.4).
3. Set `status='voided'`, voided fields.
4. If `restock`: for each `sale` movement of this order, lock ingredient (id order), add back qty, insert `void_return` movement with the **original** `unit_cost`. Avg cost is not recalculated on void return.
5. Low-stock check for touched ingredients (may clear alert state).
6. Audit log.
7. Usage count (§19.4, B1): `orders_voided + 1` on the shop's business date at the time of the void (D-101), as the last write. A refused approval PIN commits its lockout count but no void count.

### 7.4 Stock-in, waste, count
- **Stock-in** `{ingredient_id, qty (base units) | purchase_qty, total_cost (rupiah)}`:
  - `qty = purchase_qty × purchase_unit_size` when purchase units are used.
  - Weighted average: `on_hand = max(stock_qty, 0)`; `new_avg = (on_hand × avg_cost + total_cost) / (on_hand + qty)` (numeric, 4 dp). If `on_hand + qty = 0` → `new_avg = total_cost/qty`.
  - `stock_qty += qty`; movement `stock_in` with `unit_cost = total_cost/qty`, `total_cost`.
- **Waste** `{ingredient_id, qty > 0, reason ('spilled'|'expired'|'mistake'|'other'), note?}` → `stock_qty -= qty`, movement `waste` at `avg_cost`.
- **Stock count** `{counts: [{ingredient_id, counted_qty ≥ 0}], note?}` → for each, `delta = counted_qty − stock_qty`; if `delta ≠ 0` insert `count_adjust` with `counted_qty`, set `stock_qty = counted_qty`. One audit log entry for the count.
- All three lock ingredient rows in id order, run the low-stock check, and record `created_by_user_id`.
- `zuru_app` cannot `update` `stock_qty` except through these service functions — enforce by code review + a test that every `stock_qty` change has a matching movement (sum of movements == stock_qty for every ingredient; run as an invariant check in integration tests and as an admin endpoint).

## 8. Low-stock alerts

Run after any stock change, inside the same transaction, for the touched ingredients:

```
for each ingredient where low_stock_threshold > 0:
  if stock_qty <= threshold and low_stock_alerted_at is null:
      set low_stock_alerted_at = now(); add to `crossed` list
  elif stock_qty > threshold and low_stock_alerted_at is not null:
      set low_stock_alerted_at = null      // re-arm
if crossed non-empty and tenant.low_stock_alerts_enabled:
   enqueue ONE outbox email listing all crossed ingredients
```

- Recipients: the active owner's email + `alert_extra_emails` (deduplicated).
- Subject (id): `[ZuruPOS] Stok menipis: {names, max 3, "+n lainnya"}`.
- Body: table of ingredient, current stock (formatted with unit; show kg/L when ≥ 1000 g/ml), threshold, link to `/{dashboard}/inventory`.
- Emails are rendered (HTML + text) at enqueue time — see §10.

## 9. API

Base path `/v1`. JSON. Errors:
```json
{ "error": { "code": "PAYMENT_MISMATCH", "message": "Human readable (id/en by Accept-Language)", "details": {} } }
```
Codes include: `VALIDATION`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `PIN_LOCKED`, `PAYMENT_MISMATCH`, `PRICE_CHANGED`, `ITEM_UNAVAILABLE`, `RATE_LIMITED`, `FILE_TOO_LARGE` (§12.7).
Cross-tenant ids always return `NOT_FOUND`. List endpoints use cursor pagination (`?cursor=&limit=`, max 100).

Auth headers: dashboard = cookie; cashier app = `X-Device-Token` + `Authorization: Bearer <staff token>` (except pairing/staff list/PIN login).

| Area | Endpoints (permission) |
|---|---|
| Auth | `POST /auth/signup` (flag-gated), `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password/forgot`, `POST /auth/password/reset`, `POST /auth/invite/accept` |
| Devices | `POST /devices/pair` (owner, manager creds), `GET /devices` (owner), `POST /devices/:id/revoke` (owner), `GET /device/staff` (device token), `POST /device/sessions`, `DELETE /device/sessions/current`, `POST /device/heartbeat` |
| Bootstrap | `GET /device/bootstrap` → tenant settings subset, categories, items, groups, options, item-group links, discounts, `menu_version` (max `updated_at`). Cached by the app. `GET /device/bootstrap?since=<menu_version>` → 304 if unchanged. |
| Users | `GET/POST /users`, `PATCH /users/:id`, `POST /users/:id/reset-pin`, `POST /users/:id/deactivate` (owner) |
| Settings | `GET/PATCH /settings` (owner; GET subset for others) |
| Menu | CRUD `/categories`, `/items`, `/modifier-groups`, `/modifier-options`, `PUT /items/:id/modifier-groups`, `PUT /modifier-groups/:id/items` (D-054), `PATCH /items/:id/availability` (owner, manager; availability also cashier) |
| Ingredients | CRUD `/ingredients` (owner, manager; cost fields owner-only), `GET /ingredients/:id/movements` |
| Recipes | `GET/PUT /items/:id/recipe`, `GET/PUT /modifier-options/:id/effects`, `POST /recipes/preview` (owner, manager) |
| Stock | `POST /stock/in`, `POST /stock/waste`, `POST /stock/count` (owner, manager, employee) |
| Discounts | CRUD `/discounts` (owner, manager) |
| Orders | `POST /orders` (owner, manager, cashier), `GET /orders` (filters: date range, status, method, user, q), `GET /orders/:id`, `POST /orders/:id/void`, `GET /orders/today` (device: all roles, employee gets no money fields beyond totals) |
| Reports (owner) | `GET /reports/summary?from&to`, `/reports/daily`, `/reports/hourly`, `/reports/items`, `/reports/categories`, `/reports/payments`, `/reports/margin`, `/reports/voids`, `/reports/stock-value`, `/reports/heatmap` (§12.4), `/reports/menu-matrix` (§12.5) |
| Online menu (§12.7) | `GET/PATCH /online-menu`, `PUT /online-menu/hours`, `POST /online-menu/publish`, `POST /online-menu/unpublish`, `PUT/DELETE /online-menu/logo`, `PUT/DELETE /online-menu/cover`, `POST /online-menu/gallery`, `DELETE /online-menu/gallery/:id`, `GET /online-menu/preview`, `GET /online-menu/views` (owner); `PUT/DELETE /items/:id/photo`, and `show_online`, `is_recommended` via `PATCH /items/:id` (owner, manager) |
| Public (§12.7, no auth) | `GET /public/menus/:slug`, `POST /public/menus/:slug/views` |
| Admin | `GET /admin/stock-invariant` (owner; returns ingredients where Σ movements ≠ stock_qty — should always be empty) |

`POST /orders` request:
```json
{
  "client_order_id": "uuid",
  "client_created_at": "2026-11-28T08:15:02+07:00",
  "order_type": "takeaway",
  "customer_name": "Dina",
  "note": null,
  "lines": [
    { "item_id": "uuid", "qty": 2, "option_ids": ["uuid","uuid"], "note": "less ice",
      "discount": { "discount_id": "uuid" } }
  ],
  "order_discount": { "kind": "percent", "value": 1000 },
  "payments": [
    { "method": "cash", "amount": 20000, "tendered": 20000 },
    { "method": "qris", "amount": 34400, "provider": "GoPay", "reference": "8821" }
  ],
  "expected_total": 54400
}
```

## 10. Outbox and email

- `enqueueEmail(trx, {tenantId, kind, to, subject, html, text})` inserts into `outbox` inside the caller's transaction (atomic with the business change).
- Worker loop (every 5 s): `select … from outbox where status='pending' and next_attempt_at <= now() order by created_at limit 10 for update skip locked` → send via `EmailProvider` → `sent` or retry with backoff (1 m, 5 m, 30 m, 2 h, 6 h) → `failed` after 6 attempts (logged at error).
- Templates in `apps/api/src/outbox/templates/` as plain functions returning `{subject, html, text}`; Bahasa Indonesia default, English if the recipient user's locale is `en`.
- Kinds in MVP: `low_stock`, `password_reset`, `manager_invite`. Post-pilot (R3, §12.6): `daily_summary`, `weekly_summary`.
- Local dev: SMTP to Mailpit. Config via env: `EMAIL_PROVIDER=resend|smtp`, `EMAIL_FROM`, `RESEND_API_KEY`, `SMTP_URL`.

## 11. Cashier app (Flutter)

### 11.1 Screens
1. **Pair device** — email, password, device name.
2. **Staff picker** — grid of names with role badges → **PIN pad** (large keys). Lockout message with countdown.
3. **Order screen** (cashier/manager/owner) — tablet landscape: left = category tabs + item grid (colour tiles, sold-out greyed with label, a count badge for items already in the cart, a short pop on each add); right = cart (lines with modifiers summary, qty stepper, line note, swipe/delete, line discount), order type toggle, customer name, totals, big **Bayar (Pay)** button. Phone portrait: grid full screen, cart as bottom sheet with total bar.
4. **Modifier sheet** — groups in order, required marked, defaults pre-selected, price deltas shown, qty, note, *Add* disabled until valid.
5. **Payment screen** — total large; method buttons (enabled methods only); cash: quick amounts + numeric pad + change; non-cash: optional provider chips + reference; *Add split payment*; remaining amount shown; *Selesai (Complete)* enabled only when fully covered and online.
6. **Done screen** — order number huge, change due huge (if cash), print status per printer with *Retry*, *Tutup (Close)* back to the menu and *New order* back to the cart (auto-return to the menu after 5 s configurable).
7. **Orders today** — list, search, detail, reprint, void (with approval PIN sheet for cashier).
8. **Stock** (employee, manager, owner) — ingredient list with levels and low/negative badges; actions: stock-in, waste, stock count (count mode = list with number inputs, submit all).
9. **Settings** (manager/owner on device) — printers, auto-print, paper width, idle lock, language, sold-out toggles.
10. **Employee home** — Orders today (read-only, ticket reprint only) + Stock. No order screen.

Role determines navigation; the API enforces it regardless.

### 11.2 Local data and offline readiness
- `drift` database tables: `menu_cache` (bootstrap payload + `menu_version`), `pending_orders` (full `POST /orders` payload + status), `print_jobs` (rendered ESC/POS bytes + status), `settings`.
- On *Complete*: write the order payload to `pending_orders` **first**, then POST. On success mark synced and enqueue print jobs from the server response. On network error: keep it pending, show *"Menunggu koneksi…"* with retry; the cashier cannot start a new paid order until it's resolved in MVP (prevents stacking unsynced orders before offline mode exists). Retries reuse the same `client_order_id`.
- Bootstrap refresh: on app start, on staff login, every 5 min, and on `PRICE_CHANGED`.
- Connection indicator: heartbeat every 30 s + dio error tracking. Offline → banner + *Pay* disabled.

### 11.3 Printing
- `PrinterTransport` interface: `connect()`, `write(Uint8List)`, `disconnect()`, `status()`. Implementations: `BluetoothClassicTransport` (Android SPP; handle Android 12+ `BLUETOOTH_CONNECT`/`BLUETOOTH_SCAN` runtime permissions; pair via system settings, select from bonded devices list) and `NetworkTransport` (`Socket.connect(ip, port=9100, timeout 3 s)`).
- `PrinterConfig`: `{id, name, transport, address, paper: 58|80, roles: {receipt, ticket}, autoPrint: {receipt, ticket}}`; up to 2 printers.
- Rendering functions (pure): `renderReceipt(order, tenant, paper) → bytes`, `renderTicket(order, paper) → bytes`. Char widths: 58 mm = 32 cols, 80 mm = 48 cols. Text only (no images) in MVP; codepage handling for Indonesian text (ASCII-safe; strip unsupported chars).
- **Receipt:** shop name (double size), address, phone, header text; order no., date/time (tenant tz), cashier name, order type, customer name; lines `qty x name ... line_gross`, modifiers indented with deltas, line discount; subtotal, discounts, service charge (with %), tax name (with %), **TOTAL**; payments per line (method, provider, amount), tendered/change for cash; footer text; *"VOID"* banner on reprint of voided order.
- **Barista ticket:** order no. (quad size), customer name (double), order type, time; lines `qty x name` with each modifier on its own line and notes in bold; no prices.
- No cash-drawer kick: the app never sends `ESC p` (D-067).
- Print jobs run after order commit, async, with timeout; failures shown on Done screen and in Orders today. **Never** roll back or block an order on print failure.
- Test print button prints a sample receipt with column ruler.

### 11.4 UX requirements
- Touch targets ≥ 48 dp; item tiles ≥ 96 dp on tablet.
- Typical 2-item order with modifiers + cash payment ≤ 20 s for a trained cashier (≤ 8 taps for a default item + exact cash).
- IDR formatting `Rp 25.000` everywhere via one formatter.
- Bahasa Indonesia default; English toggle in settings.
- Keep screen awake while on order screen.

## 12. Dashboard (Nuxt 4)

### 12.1 Business day
`business_date = date((paid_at at time zone tenant.timezone) - interval 'cutoff_hour hours')`. Computed in the API; reports filter on `orders.business_date`. Hourly report uses local hour of `paid_at`.

### 12.2 Report definitions (exclude voided orders unless stated)
| Metric | Definition |
|---|---|
| Gross sales | Σ `subtotal` |
| Discounts | Σ (`item_discount_total` + `order_discount_amount`) |
| Net sales | Σ `net_sales` |
| Service charge | Σ `service_charge_amount` |
| Tax | Σ `tax_amount` |
| Total collected | Σ `total` |
| Orders | count |
| Average order value | Net sales / orders (integer, half-up) |
| By payment method | Σ `payments.amount` grouped by method (and provider) |
| Item sales | Σ qty and Σ `line_net` per `item_id` (name = latest snapshot) |
| Item net sales after order discount | order discount allocated to lines proportionally to `line_net` for item/category reports; rounding remainder to the largest line |
| COGS | Σ `cogs_total` |
| Gross margin | Net sales − COGS; margin % = margin / net sales |
| Voids | count and Σ `total` of voided orders, with reason, voider, approver |
| Stock value | Σ `max(stock_qty,0) × avg_cost` (owner) |

### 12.3 Pages
- `/login`, `/forgot`, `/reset`, `/invite/:token`
- `/` Home (today; auto-refresh 60 s) — owner; managers land on `/menu`
- `/reports/sales`, `/reports/payments`, `/reports/items`, `/reports/margin`, `/reports/voids` — owner
- `/reports/heatmap` (§12.4, R1), `/reports/menu` (§12.5, R2) — owner
- `/orders`, `/orders/:id` — owner
- `/inventory` (levels), `/inventory/:id` (movements), `/inventory/stock-in`, `/inventory/waste`, `/inventory/count` — owner, manager
- `/menu` (categories + items), `/menu/items/:id` (details, modifier groups, recipe with preview), `/menu/modifiers` (groups, options, effects) — owner, manager
- `/ingredients` — owner, manager (cost columns owner only)
- `/discounts` — owner, manager
- `/users`, `/devices` — owner
- `/online-menu` (§12.7, O1) — owner; the item page's *Menu online* card (photo, *Tampilkan online*, *Rekomendasi*) — owner, manager
- `/settings` — owner (profile, tax & service with live example calculation, payment methods, receipt text, alerts, business day cutoff, timezone)

Mobile-first: every page usable at 375 px width; tables collapse to cards. Use Nuxt UI components; date range picker with presets (Hari ini, Kemarin, 7 hari, Bulan ini, Bulan lalu).

### 12.4 Operational heatmap (PRD F15, D-071)

`GET /v1/reports/heatmap?from&to` (owner). `from`/`to` are business dates, inclusive, at most 92 days apart. The page defaults to the 28 business days ending yesterday, with presets 4, 8 and 12 weeks.

Integer division with half-up rounding, used in §12.4–12.6:
```
div(a, b) = floor((2·a + b) / (2·b))   // b > 0; floor, not truncation, so negative a rounds correctly
```
It equals `pct` (§6.1) for non-negative values. No floating point.

- **Source:** paid orders with `business_date` in range.
- **Row:** ISO weekday of `business_date` (1 = Monday … 7 = Sunday). **Column:** local hour of `paid_at` in the tenant timezone.
- **Hour order:** `cutoff_hour … 23`, then `0 … cutoff_hour − 1`, so orders after midnight that belong to the previous business day sit at the end of that day's row. Only hours from the first to the last one with any order in range are returned; empty hours in between are 0.
- `trading_days[w]` = number of distinct business dates in range with weekday `w` and at least one paid order. Closed days don't lower the averages.
- **Cell** (`w`, `h`): `orders` = count, `net_sales` = Σ `net_sales`, `avg_orders_x10 = div(orders × 10, trading_days[w])` (one decimal, as tenths), `avg_net_sales = div(net_sales, trading_days[w])`. A weekday with `trading_days = 0` has all cells `null` ("tidak ada data").
- `weeks_of_data` = min of `trading_days[w]` over weekdays with `trading_days > 0`; `reliable = weeks_of_data ≥ 3`.
- **Insight**, per metric, only when `reliable`: `busiest` = the cell with the highest average, `quietest` = the cell with the lowest **non-zero** average (ties: earlier weekday, then earlier hour in display order); `ratio = div(busiest avg, quietest avg)` when `busiest avg ≥ 2 × quietest avg` (compared exactly, so 1.6× never shows as 2×), else `null`. The dashboard renders the sentence from these fields through i18n keys.
- Response: `{ from, to, cutoff_hour, hours: int[], weekdays: [{ weekday, trading_days, cells: [{ hour, orders, net_sales, avg_orders_x10, avg_net_sales } | null] }], weeks_of_data, reliable, insight: { orders, net_sales } }` with `insight.*` = `{ busiest: { weekday, hour, avg }, quietest: { weekday, hour, avg }, ratio } | null`.
- **Page:** grid with a metric switch (*Jumlah pesanan* / *Penjualan bersih*), the sentence above it, the trading days per row, and a banner when not `reliable`. Cells are shaded by rank among the non-empty cells (4 shades), not linearly against the maximum, so one unusually big order doesn't flatten the rest; each cell shows its average, orders to one decimal (`2,5`) and net sales abbreviated (`45rb`, `1,2jt`; D-077) with a line explaining the abbreviation; tapping a cell shows its full averages and the number of days behind them. At 375 px the grid scrolls sideways inside its card (the page itself doesn't), with the weekday column pinned.

### 12.5 Menu matrix (PRD F16, D-073)

`GET /v1/reports/menu-matrix?from&to[&category_id]` (owner, `costs.view`). Same range rules as §12.4; the page defaults to the 30 business days ending yesterday. Without `category_id` the API picks the category with the highest net sales; an id that isn't the shop's is `404 NOT_FOUND`. Items are grouped by their **current** category (archived items still appear if they sold in range).

- **Lines:** order lines of paid orders in range with the order discount allocated (§12.2, "Item net sales after order discount"). Per item: `qty` = Σ qty, `net` = Σ net after order discount, `cogs` = round(Σ `cogs`), `margin = net − cogs` (may be negative), `margin_per_portion = div(margin, qty)`.
- **Cost complete** (all three must hold, otherwise the item goes to `incomplete` with every reason that applies):
  1. the item has at least one `recipe_lines` row now (else `no_recipe`);
  2. every ingredient in its recipe, and every `ingredient_id` in the effects of the active options of the modifier groups currently linked to it, has `avg_cost > 0` (else `ingredient_without_cost`, with those ingredient names);
  3. no line of the item in range has `cogs = 0` (else `sold_without_cost`).
- **Included set I** = cost-complete items with `qty > 0`. `N = |I|`, `Q = Σ qty`, `M = Σ margin` over I.
- `coverage_bps = div(Σ net over I × 10000, Σ net over all items sold in the category)`; `null` when that total is 0.
- `state`: `no_sales` if nothing in the category sold in range; else `incomplete_costs` if `Σ net over I × 2 < Σ net over all items sold` (compared exactly, so 49,999 % never rounds past the guard); else `too_few_items` if `N < 3`; else `ok`. Only `ok` returns quadrants.
- **Popular** iff `qty_i × N × 10 ≥ Q × 7` (share ≥ 70% of an equal share). **High margin** iff `margin_i × Q ≥ M × qty_i` (margin per portion ≥ the weighted average, cross-multiplied, no division).
- **Quadrant:** `andalan` (popular, high), `naikkan_harga` (popular, low), `promosikan` (not popular, high), `evaluasi` (not popular, low). UI labels *Andalan*, *Naikkan harga*, *Promosikan*, *Evaluasi*, each with a one-line explanation (i18n). Never the classic English names.
- `avg_margin_per_portion = div(M, Q)`. For `naikkan_harga` items only: `gap = max(avg_margin_per_portion − margin_per_portion, 0)`, `suggested_increase` = `gap` rounded **up** to a multiple of Rp 1.000, at least Rp 1.000, but at most `cap` = 10 % of `div(net, qty)` (what a portion actually sells for) rounded up the same way (D-076); `extra_30d = div(suggested_increase × qty × 30, days_in_range)`. The UI labels it as an estimate "jika jumlah terjual tetap".
- Response: `{ from, to, category_id (null without sales), categories: [{ id, name, net }] (categories with sales, highest first, for the picker), state, coverage_bps, avg_margin_per_portion, items: [{ item_id, name, archived, qty, net, cogs, margin, margin_per_portion, quadrant, suggested_increase?, extra_30d? }], incomplete: [{ item_id, name, net, reasons: [...], ingredients: [names] }] }`.
- **Page:** a category picker, the coverage line ("HPP lengkap untuk X dari Y menu, Z% dari penjualan"), the four groups as lists (a scatter chart is optional; the lists are the source of truth and work at 375 px), and the *HPP belum lengkap* list linking to each item's recipe. `incomplete_costs` shows *Lengkapi HPP dulu* with that list instead of the groups.

### 12.6 Report emails (PRD F17, D-074, D-075)

Two outbox kinds, rendered at enqueue time like every email (§10):

| Kind | When (shop time) | Covers | Skipped when |
|---|---|---|---|
| `daily_summary` | 07:00 | the previous business date `D` | never (sent also when `D` has no paid orders) |
| `weekly_summary` | Monday 07:30 | the previous Monday–Sunday business dates | the week has no paid orders |

- **Daily content:** net sales, orders, average order value for `D`; change against `D − 7` (same weekday), as a whole percent with `div`, or "—" when `D − 7` had no orders; totals per payment method; top 3 items by net after order discount; voids count and total when > 0; number of ingredients at or below threshold now; a link to the dashboard Home. When `D` has no paid orders the email says *Tidak ada transaksi tercatat* instead of the sales figures, and still shows the comparison with `D − 7`, voids and the low-stock count.
- **Weekly content:** net sales and orders against the week before; the §12.4 insight over the 4 weeks ending that Sunday (left out when not reliable); up to 3 menu actions from §12.5 over the same 4 weeks, taken from every category whose state is `ok` (`naikkan_harga` items by `extra_30d` desc, then `promosikan` by `qty` asc); a coverage nudge when any category with sales is `incomplete_costs`; while the online menu is published (O3), one line with its views that week against the week before (§12.7).
- Money through the API's one IDR formatter. Subject (id): `[ZuruPOS] Ringkasan {Kamis, 26 Nov}: Rp …` and `[ZuruPOS] Ringkasan minggu {23–29 Nov}`. Locale of the owner.
- **Recipient:** the active owner only (not `alert_extra_emails`).
- **Settings:** `tenants.daily_summary_enabled`, `tenants.weekly_summary_enabled` (bool, default true), in Settings → Alerts.
- **Once only:** tenant table `report_email_runs` — `tenant_id, kind, period_start date, created_at`, pk `(tenant_id, kind, period_start)`, normal RLS (§3.2). The run row and the outbox row are inserted in the same `withTenant` transaction; a conflict means already sent, and the transaction does nothing.
- **Scheduler:** a separate process (`node dist/scheduler/scheduler.js`, Compose service `scheduler`) connecting as `zuru_app` with the startup role guard. Every 5 minutes it gets the list of shops and their schedule fields from `auth.report_schedule()` (see D-075), works out which periods are due with a pure function (`domain/report-schedule`), and handles each shop in its own `withTenant` transaction. Catch-up is bounded: a daily summary is sent at most 24 h late and a weekly at most 72 h late; older periods are skipped, so a long outage never sends a backlog.
- Needs a fifth reviewed `auth.*` function (§3.4, D-075, approved 2026-11-25), added with its isolation tests in R3.

### 12.7 Online menu (PRD F18–F19, D-078 to D-083)

A public, read-only page per shop at `menu.zurupos.com/<slug>`. Nothing is ordered or paid on it. Off until the owner publishes it.

**Routing.** Caddy serves `menu.zurupos.com`: `/v1/public/*` goes to the API (same origin, so the dashboard-only CORS rule stays), everything else to the `menu` service (Nuxt SSR, Compose service `menu`, port 3001 locally). The SSR server fetches from the API over the internal network. `/` redirects (302) to the landing page. `media.zurupos.com` is the R2 bucket's custom domain (`MEDIA_PUBLIC_BASE_URL`); locally the API serves `MEDIA_LOCAL_DIR` under `/media/*`.

**Slugs (D-080).** `^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,39}$`, not in the reserved list (`apps/api/src/modules/online-menu/reserved-slugs.ts`). The dashboard suggests one from `tenants.name` (lowercase, accents removed, spaces to hyphens). Setting a slug inserts a new `menu_slugs` row with `is_current = true` and sets the previous one to false in the same transaction; a slug of another shop gives `409 CONFLICT` (`details.reason = 'slug_taken'`), a reserved or badly formed one `VALIDATION`. Setting a slug this shop used before makes that row current again. Publishing needs a current slug.

**Images (D-079).**
- Upload: `multipart/form-data`, one file, field `file`, route body limit 2 MB (`413 FILE_TOO_LARGE` above it). The dashboard downsizes to ≤ 2000 px on the long side (JPEG, quality 0.85) in the browser before sending.
- Server: decode with `sharp` (`limitInputPixels` 40 MP, first frame only); accept only when the decoded format is `jpeg`, `png` or `webp`, else `VALIDATION`. `rotate()` by EXIF, no metadata kept. Variants as WebP (quality 80), never upscaled, fitted inside the box:

| purpose | variants (long side, px) |
|---|---|
| `item`, `gallery` | 480, 1200 |
| `cover` | 800, 1600 |
| `logo` | 128, 512 |

- Object keys `m/<storage_key>-<size>.webp`, `Cache-Control: public, max-age=31536000, immutable`.
- Order of work: process → put objects → `withTenant` transaction (insert `media`, point the item/profile/gallery row at it, delete the replaced `media` row) → after commit, delete the replaced objects. If the transaction fails, delete the new objects. A failed delete only leaves an orphan; log it at warn.
- Restoring an older database dump can point at objects deleted since; the page treats a missing image as no image.

**Limits** (checked in the service while holding `select … for update` on the shop's `menu_profiles` row, created on first use, so two parallel requests can't both pass): at most 5 non-archived items with `is_recommended` (`409 CONFLICT`, `reason = 'recommended_limit'`); at most 6 gallery photos (`reason = 'gallery_limit'`).

**Dashboard endpoints** (§9). `GET /online-menu` returns the profile, current slug, public URL, hours, gallery, logo and cover URLs, and `recommended_count`. `PATCH /online-menu` takes `slug, description, template, accent_color, background_color, text_color, load_animation, whatsapp, instagram, maps_url` (any subset; `null` clears; `null` colours mean the template's own). `PUT /online-menu/hours` replaces the week: `[{ weekday, opens, closes }]`, times `HH:MM`, at most one per weekday. Publish, unpublish, slug change and profile changes are written to the audit log (`online_menu.publish`, `online_menu.unpublish`, `online_menu.slug`, `settings.change`). `GET /online-menu/preview` returns the public payload below for this shop whether or not it is published, with optional unsaved `template` and `accent_color` query values; the dashboard applies the whole unsaved look (template, colours, animation) to the payload itself, so the preview follows the form without refetching (D-096). Changing `show_online`, `is_recommended` or the photo bumps the item's `updated_at`, so devices refetch bootstrap once; bootstrap leaves these fields out.

**Public read.** `GET /v1/public/menus/:slug` (rate limit 120/min per IP):
1. `auth.find_public_menu(slug)` (D-081). No row → `404 NOT_FOUND`.
2. `slug ≠ current_slug` → `200 { kind: 'moved', slug: current_slug }`; the SSR app answers `308` to `/<current_slug>`, keeping `?s=qr`.
3. Otherwise `withTenant(tenant_id)` with `set transaction read only`, reading through `public-menu/queries.ts` only:

```
{ kind: 'menu',
  shop: { name, description, address, timezone, template, accent_color,
          background_color|null, text_color|null, load_animation,
          logo: Img|null, cover: Img|null, whatsapp, instagram, maps_url,
          hours: [{ weekday, opens, closes }],
          price_note: { tax_name|null, service_charge: bool } | null },
  recommended: [item_id],
  categories: [{ id, name, items: [{ id, name, price, sold_out, recommended, photo: Img|null,
                                    modifiers: [{ name, options: [{ name, price_delta }] }] }] }],
  gallery: [Img],
  menu_version }
Img = { url_small, url_large, width, height }
```
- Categories: `is_active`, not archived, with at least one listed item, by `sort`. Items: `is_active`, not archived, `show_online`, by `sort`; `price` = `items.price` (base, without tax); `sold_out = not is_available`. `recommended` keeps category then item order. `modifiers` (D-098): the item's linked groups that aren't archived, in the item's group order, each with its active, non-archived options in option order (`name`, `price_delta` in whole rupiah); a group without such an option is left out. No modifier effects, defaults or selection rules, and no costs, recipes, stock or staff fields. `price_note` is set when tax or service charge is enabled.
- The SSR app keeps each slug's response in memory for 15 s, so a sold-out tap shows on the page within about 15 s. The HTML is sent with `Cache-Control: no-cache`.

**Page** (`packages/menu-ui`, rendered by `apps/menu` and by the dashboard preview):
- Fixed order (D-078): cover → logo, name, description → *Hari ini 07.00–22.00* / *Hari ini tutup* (today in the shop's timezone, by calendar day; a range past midnight shows as `18.00–01.00`) with the week below it → address, *Buka peta*, *WhatsApp* (`https://wa.me/<digits>`), *Instagram* → *Rekomendasi* → category tabs (sticky, scroll to section) and sections → gallery → *Harga belum termasuk PB1 dan biaya layanan* (only what applies) → footer *Menu oleh ZuruPOS* linking to the landing page. Missing parts are left out without gaps.
- Item: name, price via the package's one IDR formatter (`Rp 25.000`), *Habis* badge (item stays, muted), recommended badge (a thumbs-up icon in the accent pill, named *Rekomendasi* for screen readers; D-098), photo when there is one. An item with modifiers shows *Lihat pilihan* and its group names (`Ukuran · Gula · Es`); the button covers the card and opens a bottom sheet (native `popover`, works before hydration) with the item name and price, each group and its options, and `+Rp 5.000` for options that cost extra. Templates must look right with no photos, some and all; *Foto* falls back to a text card without the photo slot when an item has none.
- Templates *Foto*, *Papan*, *Hangat* are token sets on the same markup (D-082). Accent: `accent.ts` returns `{ accent, on_accent, accent_text }`: `on_accent` is `#ffffff` or `#111111`, whichever contrasts more with `accent`; `accent_text` is `accent` moved in OKLCH lightness steps of 0.02 until it has at least 4.5:1 contrast against the page background (darker on a light background, lighter on a dark one).
- Page colours (D-096): `palette()` in `templates.ts` takes the template plus the owner's `background_color` and `text_color` (null = the template's). Text, secondary text and accent text always reach 4.5:1 against the background and the card surface: a picked text colour that doesn't is moved in OKLCH lightness (the dashboard says so), and a dark background with no text colour gets light text. Cards are derived from the background; *Papan* stays flat. The root gets `color-scheme: dark` on dark backgrounds.
- Load animation (D-096): `none`, `fade` (blocks fade in in page order), `rise` (blocks rise and fade in) or `cascade` (items one after another). CSS only, opacity and translate, delays from server-rendered `--zm-i`/`--zm-j` indexes (capped, all done in about 1.2 s); the cover and header never animate; nothing animates under `prefers-reduced-motion: reduce`.
- Language: Bahasa Indonesia; English when the browser's first preferred language is English. Text through i18n keys.
- Head: `<title>{name} — Menu dan harga</title>`, meta description (the description, or a generated line with the categories), canonical URL, `robots: index, follow, max-image-preview:large`, Open Graph and Twitter tags (cover 1600, else logo 512, with size and alt), `<link rel="alternate" type="text/markdown" href="/<slug>.md">`, JSON-LD `FoodEstablishment` with `@id`, address, `telephone` (from WhatsApp), `priceRange`, logo, `openingHoursSpecification` and `hasMenu` (`inLanguage`, sections with their `#zm-c-<id>` URL, items with `offers` in IDR). Published pages are indexable; 404 pages get `noindex`. The page and the Markdown copy send `Vary: Accept-Language`.
- Markup (D-097): `<main>` (a `<div>` in the dashboard preview), one `<h1>`, an `<h2>` per section with the section named by it, an `<h3>` per item, `<address>`, prices as `<data value="25000">Rp 25.000</data>`, gallery photos with alt text, category tabs as real `#` links.
- For AI agents (D-097): `/<slug>.md` returns the menu as Markdown (`text/markdown`, same data and 15 s cache as the page, `X-Robots-Tag: noindex`, `Link: <canonical>; rel="canonical"`, old slug → 308 to the current `.md`, unknown → 404); `/llms.txt` describes the site and the `.md` copies; `robots.txt` allows everything except `/_data/` and `/v1/`. No sitemap: listing every published menu needs a cross-tenant read (D-097).
- Budget: HTML + CSS + JS under 150 KB compressed before images; images below the first screen lazy-loaded with width and height set; usable at 360 px; LCP under 2.5 s on a mid-range Android over 4G with the cover photo.
- 404 page: *Menu tidak ditemukan* with a link to the landing page.

**Dashboard `/online-menu`** (owner, mobile-first): status card (publish switch, link with copy, QR download as PNG 1024 px and a printable A6 card, *Buka halaman*), *Tampilan* (three template choices, colour picker), *Profil* (logo, cover, description with counter, address shown read-only with a link to Settings, WhatsApp, Instagram, Maps link), *Jam buka* (seven rows, closed switch), *Galeri* (up to 6, delete), *Dilihat* (F19, O3). A phone-sized live preview from `/online-menu/preview` sits beside the form on desktop and behind a *Pratinjau* button on mobile. QR codes are drawn in the browser (`qrcode`), encoding `<MENU_PUBLIC_BASE_URL>/<slug>?s=qr`, error correction M. The item page gets a *Menu online* card: photo, *Tampilkan online*, *Rekomendasi* (with `n/5`, and the limit message when full). The Home setup checklist (D-056) is not changed.

**Views (O3, D-083).** After load the page calls `navigator.sendBeacon('/v1/public/menus/<slug>/views', JSON.stringify({ source }))` once, with `source = 'qr'` when the URL had `s=qr`, else `'link'`. The dashboard preview never sends it. `POST /v1/public/menus/:slug/views` (rate limit 30/min per IP) always answers `204`. It counts only when the slug resolves to a published menu, the user agent isn't on the bot list (`apps/api/src/modules/public-menu/bots.ts`: WhatsApp, facebookexternalhit, Instagram link preview, Twitterbot, TelegramBot, Slackbot, Discordbot, Googlebot, bingbot and generic `bot|crawler|spider|preview` matches), and the same IP + user agent + slug wasn't counted in the last 30 minutes (in-memory, capped at 100 000 entries, never written anywhere). Counting is an upsert `views = views + 1` on `menu_views_daily` for the current business date (§12.1) in its own short `withTenant` transaction. `GET /online-menu/views?days=7|30|90` returns `{ today, last_7, previous_7, days: [{ business_date, qr, link }] }` with empty days as 0. The card says *kali dibuka* and explains in a help tip that the number is approximate.

## 13. Seed data

`db/seeds/demo.sql` (dev only): one shop *"Kopi Demo"* with timezone Asia/Jakarta, PB1 10% and service 5% **off** by default, users (owner, manager, cashier, employee with known dev PINs), ~12 ingredients (espresso beans, fresh milk, oat milk, palm sugar syrup, vanilla syrup, caramel syrup, ice, cup 12oz, cup 16oz, lid, straw, water bottle), categories (Kopi, Non-Kopi, Makanan), ~10 items (Americano, Kopi Susu Gula Aren, Latte, Cappuccino, Matcha Latte, Chocolate, Croissant, Air Mineral …), modifier groups (Ukuran, Gula, Es, Susu, Tambahan) with effects as in §7.1 examples, two preset discounts, and ~200 historical orders over 14 days for dashboard development. Online menu (O1): slug `kopi-demo`, unpublished, template `papan`, a description, opening hours 07:00–22:00 Monday–Saturday and 08:00–20:00 Sunday, three recommended items, no photos.

## 14. Next-phase readiness (design constraints now, features later)

### 14.1 Offline readiness

The MVP is online-only, but these constraints keep offline mode a feature addition rather than a rewrite:
1. Orders are created with **client-generated UUIDs** (`client_order_id`) and submitted idempotently.
2. The client already computes totals with the same pricing engine and fixture tests.
3. The client already persists the full order payload locally before sending (`pending_orders`).
4. Stock may go negative, so late-synced sales never fail on stock.
5. Every table has `updated_at`; bootstrap supports `since` for delta sync later.
6. Order numbers are assigned by the server today. **Future offline plan** (do not build now): device shows a provisional number `A-017` from a per-device local counter; server keeps the daily number; receipts show both if they differ. Keep `order_number` server-side and nothing in the client may assume it is known before sync except in the Done screen after success.
7. `paid_at` is server time; `client_created_at` is stored separately so offline orders can later be reported by their real time.

### 14.2 QR table ordering readiness (deferred until the pilot shows the need, D-069 — do not build now)

Planned feature: the owner defines tables; ZuruPOS generates one **static QR code per table**; customers scan, browse the menu on their phone, and submit an order tagged with the table; the order appears on the counter device; the cashier records payment as usual.

Constraints to respect in the MVP so this is an addition, not a rewrite:
1. `orders.source` exists now (`pos` only). QR orders will use `qr`.
2. `orders.status` is a check-constrained text column, not a Postgres enum, so new states (e.g. `pending`, `accepted`) can be added by migration. Report queries must filter on `status = 'paid'` explicitly, never on "not voided".
3. Pricing (§6) and recipe resolution (§7.1) are pure functions independent of who submits the order, so a public QR ordering endpoint can reuse them.
4. Stock deduction stays tied to the **paid** transition (§7.2), not to order creation, so unpaid QR orders won't move stock.
5. The future `tables` table will be a normal tenant table (`id, tenant_id, name, qr_token, is_active`). The QR encodes a URL with an unguessable `qr_token` (random, ≥ 128 bits), never a sequential id or tenant id; the public endpoint resolves the token via a reviewed `auth.*` function (§3.4 process).
6. The `/device/bootstrap` menu payload shape should be reusable for the public QR menu (minus staff-only fields). The view-only online menu (§12.7) already has a public read path through `auth.find_public_menu` and a read-only transaction; QR ordering would add per-table tokens and write paths, under their own decision.

## 15. Non-functional, security and operations

- HTTPS only (TLS terminated by reverse proxy in deployment — not part of this build). HSTS on dashboard.
- Security headers via `@fastify/helmet`; CORS: dashboard origin only (app uses tokens, not cookies).
- All input validated by TypeBox schemas; unknown properties rejected.
- Rate limits: login, PIN, password reset, signup, and the public menu routes (§12.7).
- Public online menu (§12.7): the only unauthenticated routes that read tenant data, through `auth.find_public_menu` and a read-only transaction; uploads decoded and re-encoded by the server, never stored as sent; `menu.zurupos.com` sends a CSP allowing images only from itself and `MEDIA_PUBLIC_BASE_URL`, no third-party scripts, and no `X-Robots-Tag: noindex` (unlike app/api, D-061).
- Media env vars, documented in `.env.example` with O1: `MEDIA_DRIVER` (`local`|`s3`), `MEDIA_LOCAL_DIR`, `MEDIA_PUBLIC_BASE_URL`, `MEDIA_S3_ENDPOINT`, `MEDIA_S3_BUCKET`, `MEDIA_S3_ACCESS_KEY_ID`, `MEDIA_S3_SECRET_ACCESS_KEY`, `MENU_PUBLIC_BASE_URL`.
- Secrets only from env; `.env.example` documents all vars. Never commit secrets.
- Structured logs; never log PINs, passwords, tokens or full request bodies of auth routes.
- Health endpoint `GET /healthz` (db ping).
- Dockerfiles for `api` and `dashboard`; `docker-compose.yml` for local dev only. Backups/deployment are documented in `docs/DEPLOY.md` as a later task — **not executed by the agent**.

## 16. Build plan and milestones

Each milestone ends with its tests green and a short note appended to `docs/PROGRESS.md`.

| # | Milestone | Exit criteria |
|---|---|---|
| M0 | Repo scaffold: monorepo, Docker Compose (postgres, mailpit), API skeleton with `/healthz`, Nuxt skeleton, Flutter skeleton, lint/format/typecheck, CI workflow running tests | `docker compose up` works; CI green |
| M1 | DB roles, migrations for all §4 tables, RLS (§3), `withTenant`, auth (§5.1–5.3), permission table, audit log helper | **§3.6 isolation suite passes**; auth tests pass |
| M2 | Menu, modifiers, ingredients, recipes, discounts, settings APIs + dashboard pages; recipe resolution + preview | Unit tests for §7.1 examples; CRUD integration tests; owner can build the demo menu in the dashboard |
| M3 | Pricing engine (TS) + fixtures; `POST /orders` transaction; void; stock-in/waste/count; low-stock outbox + worker + email templates | ≥ 40 pricing fixtures pass; order/void/stock integration tests incl. **concurrency** (20 parallel orders on the same ingredients → exact final stock, no deadlocks) and **idempotency** (same `client_order_id` ×5 → one order); stock invariant holds; low-stock email arrives in Mailpit exactly once per crossing |
| M4 | Flutter: pairing, staff picker + PIN, bootstrap cache, order screen, modifier sheet, cart, Dart pricing port (same fixtures), payment screen with split, done screen, orders today, void with approval, employee stock screens, offline banner + pending order retry | Dart fixture tests pass; widget tests for cart and payment; manual run against local API completes orders |
| M5 | Printing: transports, receipt + ticket renderers, printer settings, auto-print, reprint, drawer kick (removed later, D-067), test print | Renderer golden tests (byte output for sample orders at 58/80 mm); manual test on one Bluetooth and one network printer; print failure doesn't block order |
| M6 | Dashboard reports (§12.2–12.3), home, orders, inventory pages, users/devices, settings with live tax example | Report integration tests against seeded data with hand-computed expected values; mobile layout check at 375 px |
| M7 | Hardening: full regression, seed demo, `docs/USER_GUIDE.id.md` (short owner setup guide in Bahasa Indonesia), UAT checklist run | §17 UAT checklist passes; no open P0 bugs |

**Post-pilot reporting** (PRD F15–F17), in order, local only until the user asks to deploy:

| # | Milestone | Exit criteria |
|---|---|---|
| R1 | Operational heatmap (§12.4): API + `/reports/heatmap` | Integration tests on seeded orders with hand-computed cells, incl. a cutoff of 2 (01:30 order lands at the end of the previous day's row), a closed weekday (null row), 5 vs 4 occurrences of a weekday (averages, not sums), a non-Jakarta timezone and the `reliable` threshold; RLS suite green (new route covered); 375 px check |
| R2 | Menu matrix (§12.5): API + `/reports/menu` | Integration tests for each quadrant boundary (exactly 70% share, exactly the average margin), each `incomplete` reason, the 50% coverage state, `N < 3`, a negative margin, and `suggested_increase` / `extra_30d` by hand; RLS suite green; 375 px check |
| R3 | Report emails (§12.6) | D-075 approved 2026-11-25. Unit tests for `domain/report-schedule` (timezones, cutoff, Monday rollover, bounded catch-up); integration tests: one email per period even with two scheduler passes in parallel, an empty day still sends its email (weekly: skipped), toggles respected, owner-only recipient; the §3.6 suite updated for the fifth `auth.*` function and still green; both emails arrive in Mailpit |

**Online menu** (PRD F18–F19, §12.7), in order, local only until the user asks to deploy. DNS for `menu.` and `media.`, the R2 bucket and its keys are set up by the user at deploy time.

| # | Milestone | Exit criteria |
|---|---|---|
| O1 | Data, images and dashboard: migrations (§4.1 online menu tables and item columns), `MediaStore` (local + S3) and image pipeline, dashboard endpoints, `/online-menu` without preview and views, the item page's *Menu online* card, QR download, seed | Integration tests: 2 MB limit (`413`), a renamed non-image file rejected, EXIF orientation applied and GPS/EXIF gone from every variant, no upscaling, replaced photo's objects deleted after commit and kept when the transaction fails; slug rules (reserved, malformed, taken by another shop → `409`, reusing an own old slug); recommended limit and gallery limit each with two parallel requests (exactly one wins); manager can change item fields and photos but gets `403` on the profile routes; bootstrap response unchanged (no photo fields); RLS suite green with the new tables (#3) and routes (#6); 375 px check |
| O2 | Public page: `auth.find_public_menu` with its tests (D-081), public read route, `packages/menu-ui` with the three templates and `accent.ts`, `apps/menu` SSR, Compose `menu` service (in local dev a Nitro `routeRules` proxy sends `/v1/public/*` to the API; Caddy does it in production), dashboard live preview | §3.6 #5 expects six functions and #9 passes; `accent.ts` unit tests (pale yellow, white, black, mid grey: every result ≥ 4.5:1); old slug → `308` keeping `?s=qr`; Playwright: publish in the dashboard → the page shows the right items, prices, *Habis*, *Rekomendasi* and today's hours, for each template with no photos and with all photos, at 360 px and desktop; the head has canonical, Open Graph and valid JSON-LD; unpublishing → `404` within 15 s; page budget met |
| O3 | Views: beacon route, bot list and 30-minute window, `menu_views_daily`, the *Dilihat* card, the weekly email line | Tests: a bot user agent isn't counted; the same IP + user agent twice in 30 minutes counts once; `?s=qr` → `qr`; a business-day cutoff of 2 puts a 01:30 view on the previous business date; an unpublished slug never counts; the preview never sends a beacon; the weekly email shows the line only while published; RLS suite green |

**Subscriptions and operator console** (§19, D-100): milestones B1–B4 are in §19.9. Not scheduled; build only when the user asks.

**Assisted onboarding** (§20, D-105): milestones S1–S3 are in §20.8. Build only when the user asks.

## 17. UAT checklist (pilot readiness)

Run end-to-end on a real Android tablet + the owner's printer(s):

1. Owner signs up, sets shop profile, PB1 10% on, service charge off; settings preview shows correct example.
2. Owner creates manager (invite email received, password set), cashier, employee with PINs.
3. Manager builds menu with modifiers and recipes from the dashboard; recipe preview shows correct deductions for *Large + Oat + Extra shot*.
4. Owner enters stock-in for all ingredients with purchase units and prices; avg costs look right.
5. Device paired by manager; staff switch via PIN; wrong PIN ×5 locks for 5 min.
6. Cashier: 2× Kopi Susu (Large, Oat, Less sugar) + 1 Croissant, preset 10% item discount on croissant, split Rp 20.000 cash + rest QRIS with reference → totals match hand calculation; receipt + ticket print; stock deducted exactly.
7. Wifi switched off before *Complete* → Pay blocked / pending shown; wifi on → retry → exactly one order exists.
8. Cashier voids an order with manager PIN approval, restock = yes → stock restored, void appears in report with approver.
9. Employee logs in: cannot open order screen, can record waste and do a stock count; count adjusts stock and appears in movements.
10. Push an ingredient below threshold with sales → exactly one low-stock email; more sales → no new email; stock-in above threshold then sell below again → new email.
11. Owner on phone (4G, away from shop): home shows today's numbers; payments report per method matches the day's test orders; margin report shows COGS.
12. Manager on dashboard cannot see reports, costs, users or settings (UI and API both).
13. Unplug/turn off printer → order completes, print failure shown, retry works after printer is back.
14. Two shops on the same server: shop B's owner sees none of shop A's data anywhere.

## 18. Out of scope for this build

Everything listed in PRD §5 non-goals and §11 roadmap. If tempted to add one, write it in `docs/DECISIONS.md` as a proposal instead.

## 19. Subscriptions and operator console (D-100; B1–B3 built, B4 only when the user asks)

Designed with the user on 2026-12-07. B1 (facts, status, usage counts, D-101), B2 (enforcement and the owner side, D-102, D-103) and B3 (the operator console, D-104) are built; B4 is not. B2 is deployed together with B3 (D-103). Each milestone in §19.9 is built only when the user asks (CLAUDE.md rule 8), amends §3 (roles, tables, exceptions, isolation suite) in the same commits as the code, and keeps this section as the source for the rest.

### 19.1 Principles

1. **Direct transfer, no payment gateway.** Owners transfer to ZuruPOS's bank account or static QRIS; the operator (the user) confirms each payment by hand. No webhooks, no gateway fees, no reconciliation job.
2. **The operator edits facts, never a status.** A shop's status is computed from a few stored dates by one pure function. Every operator action changes a fact and writes an append-only `billing_events` row, the way stock changes always come with a `stock_movements` row.
3. **The counter never dies mid-service.** Non-payment is enforced at the door (new staff logins and device pairing), at the start of a business day, never on an order in progress.
4. **The operator never reads shop data.** The console sees billing facts, owner contact details and daily usage counts. It has no grant on orders, payments, menus, stock or staff. Usage counts are written by the shop's own transactions, so no job needs to read across tenants.
5. **Data is never held hostage.** Paused shops keep their dashboard and reports. Ended shops keep a way to pay and a copy of their data on request until deletion.

### 19.2 Facts and derived status

Stored per shop (`subscriptions`, §19.4):

| Fact | Meaning |
|---|---|
| `trial_ends_at date` | Last day of the free trial. Signup sets it to the signup business date + 14 days (or the invite's `trial_days`, §19.6). |
| `paid_until date null` | Last paid day. Null until the first payment. |
| `paused_manually_at timestamptz null`, `pause_reason_public text` | Operator pause. |
| `ended_at timestamptz null` | Operator ended the subscription. |
| `free_since timestamptz null`, `free_until date null` | Operator made the shop free (D-102): open-ended when `free_until` is null, otherwise until that day. |

All dates are inclusive last days. `today` is the shop's current business date (§12.1: shop timezone and cutoff hour), so every change of status happens at the start of a business day.

```
free         = free_since is not null
open_free    = free and free_until is null
coverage_end = null if open_free, else greatest(trial_ends_at, paid_until, free_until if free)

status =
  'ended'    if ended_at is not null or today > coverage_end + 60
  'paused'   if paused_manually_at is not null or today > coverage_end + 14
  'past_due' if today > coverage_end
  'free'     if free and (free_until is null or free_until >= today)
  'active'   if paid_until is not null and paid_until >= today
  'trial'    otherwise
```

Comparisons with a null `coverage_end` are false, so an open-ended free shop is never past due, paused or ended by date; only the operator can pause or end it. Precedence is top to bottom. The 14 and 60 days match the published terms (D-094). `apps/api/src/domain/subscription-status.ts` is a pure function `(facts, today) → { status, coverage_end, pause_from, ends_from, delete_after }` with a table of unit tests (each boundary day, trial-only, paid during the trial, manual pause during trial and active, ended by date and by operator, open-ended and dated free). The dates it returns are null when nothing will ever reach them (open-ended free). The API, the operator console and the emails all use it; nothing else computes a status.

`delete_after` = the date the shop became ended + 30 days (privacy commitment, D-094).

### 19.3 What each status does

| | Cashier app | Dashboard (owner) | Dashboard (manager) | Emails | Online menu |
|---|---|---|---|---|---|
| **trial**, **active**, **free** | normal | normal; *Langganan* page | normal | normal (no billing reminders while open-ended free, D-102) | normal |
| **past_due** | normal; a small notice on the staff picker only (not the order screen, which customers can see) | banner on every page with days until pause and a link to *Langganan* | banner without amounts | reminders (§19.7) | normal |
| **paused** | new staff PIN logins and device pairing refused with a full-screen notice (*Layanan dijeda. Pemilik bisa membayar di dasbor.*); staff sessions that already exist keep working until they expire, are switched or idle-lock | dashboard, reports and *Langganan* still work; device pairing refused | can log in, sees the banner | report emails stop; low-stock alerts stop | normal |
| **ended** | as paused | only *Langganan* (pay to reactivate, with a request-a-copy link) and *Menu online* (so the owner can unpublish it) | cannot log in | one email with the deletion date | normal, until the shop's data is deleted (D-103) |

- Enforcement points: `POST /v1/device/sessions` (checked before the PIN, so a refusal never counts towards a lockout), `POST /v1/devices/pair` (checked after the credentials), `POST /v1/auth/login` for a manager once ended, the report and low-stock enqueue paths, and the dashboard route guard. The online menu is never checked (D-103): the owner unpublishes it in *Menu online*, which stays reachable when ended; the operator can take it down in B3. `POST /v1/orders` is **not** checked: an order a cashier is completing, or a pending order being retried (§14.1), must never fail because of billing.
- Refusals return `403` with code `SUBSCRIPTION_PAUSED` or `SUBSCRIPTION_ENDED`, so the app can show the right screen.
- An operator pause has an extra option, *end staff sessions now*, for abuse cases only; it revokes the shop's staff sessions. A normal pause never does.
- A manual pause doesn't stop the clock: coverage keeps running while paused.
- `/v1/device/bootstrap` gains `subscription: { status, coverage_end }`, part of the hashed payload so a change of status is a new `menu_version` and the 5-minute bootstrap check refreshes it. `GET /v1/device/staff` (device token, what the staff picker loads) carries the same object, and `GET /v1/auth/me` a summary with the dates and day counts the dashboard banners need (never amounts).

### 19.4 Data model

Tenant tables (RLS as §3.2; `zuru_app` access as listed):

**subscriptions** — one row per tenant. `tenant_id pk`, `trial_ends_at date`, `paid_until date null`, `paused_manually_at timestamptz null`, `pause_reason_public text null`, `ended_at timestamptz null`, `reference_code text unique` (`ZURU-` + 4 Crockford base32 characters, no I/L/O/U), `yearly_offered boolean default false`, `promoter_id uuid null`, `free_since timestamptz null`, `free_until date null` (D-102), `created_at`, `updated_at`. `zuru_app`: `SELECT`; `INSERT` only through a policy whose `with check` allows a row created at signup (`paid_until is null`, no pause, no end, not free, `trial_ends_at` at most 90 days ahead, §20.7). No `UPDATE`.

**billing_events** (append-only) — `id`, `tenant_id`, `kind` (`trial_started`, `days_added`, `payment_recorded`, `paused`, `resumed`, `dates_corrected`, `ended`, `reactivated`, `claim_rejected`, `free_started`, `free_ended`), `days int null`, `months smallint null`, `amount bigint null` (whole rupiah), `paid_on date null`, `bank_reference text null`, `claim_id uuid null`, `receipt_number text null`, `reason_public text null` (shown to the owner), `note_internal text null` (operator only; not granted to `zuru_app`), `before jsonb`, `after jsonb` (the §19.2 facts), `actor_operator_id uuid null`, `created_at`. `zuru_app`: `SELECT` on every column except `note_internal`; `INSERT` only for `kind = 'trial_started'` (policy). No `UPDATE`/`DELETE` for anyone.

**payment_claims** — `id`, `tenant_id`, `months` (1, or 12 only when `yearly_offered`), `amount bigint` (set by the server from the price, never from the client), `transferred_on date`, `sender_name text`, `sender_bank text`, `proof_media_key text null`, `status` (`pending`|`accepted`|`rejected`), `reject_reason_public text null`, `created_by_user_id`, `created_at`, `decided_at`, `decided_by_operator_id`. `zuru_app`: `SELECT`, and `INSERT` on the claim's own columns only, never `status`, `reject_reason_public` or the `decided_*` columns (D-101). At most one `pending` claim per tenant (partial unique index).

**tenant_daily_stats** — `tenant_id`, `business_date`, `orders_paid int`, `orders_voided int`, `first_order_at`, `last_order_at`, `staff_logins int`, `last_device_seen_at`; primary key `(tenant_id, business_date)`. Written by the shop's own transactions, never by a cross-tenant job:
- `POST /v1/orders` upserts `orders_paid + 1` and `last_order_at` in the order transaction (§7.2; a change to §7 needs its tests in the same commit).
- Void upserts `orders_voided + 1`, on the business date of the void (D-101).
- Staff session creation upserts `staff_logins + 1`.
- The device heartbeat sets `last_device_seen_at`, at most once every 5 minutes per device (when the device's own `last_seen_at` before this heartbeat is 5 minutes old or more).
- Each upsert is its transaction's last write (`billing/usage-stats.ts`), so the day's row lock never sits in a lock cycle.
No sales amounts, items or staff names. `zuru_app`: `SELECT`, `INSERT`, `UPDATE`.

System tables (no tenant RLS; add to the §3.6 #3 allowlist):

**operators**, **operator_sessions** — operator accounts: email, argon2id password hash, TOTP secret (encrypted with `OPERATOR_TOTP_KEY`), active flag; sessions as dashboard sessions (hashed token) but 12-hour absolute expiry. No `zuru_app` or `zuru_worker` access.

**signup_invites** — `id`, `token_hash bytea`, `trial_days smallint` (1–90), `promoter_id uuid null`, and for a pre-filled invite (§20.7) `shop_name`, `owner_name`, `owner_email citext`, `owner_phone`, `promoter_name` (all null otherwise), `expires_at`, `used_at`, `used_by_tenant_id`, `revoked_at`, `created_by_operator_id`, `created_at`. `zuru_app`: `SELECT`, and `UPDATE (used_at, used_by_tenant_id)` only. Free-text notes about an invite go in `operator_log`, not here.

**operator_log** — append-only record of operator actions that aren't tied to a live tenant (invites, deletions, promoter changes): `id`, `operator_id`, `action`, `tenant_id null`, `tenant_name text null` (kept after deletion), `data jsonb`, `created_at`.

**promoters**, **promoter_commissions** (B4) — `promoters(id, name, phone, commission_amount bigint, is_active)`; `promoter_commissions(id, promoter_id, tenant_id, amount bigint, earned_on date, paid_on date null, payout_reference text null)`.

### 19.5 Roles and isolation

- New login role **`zuru_operator`**: `NOSUPERUSER NOBYPASSRLS`, not a member of `zuru_owner`, owns nothing, no `CREATE` anywhere. The same startup guard as the API (D-024).
- Grants, and nothing else:
  - `tenants`: `SELECT (id, name, phone, timezone, business_day_cutoff_hour, created_at)`;
  - `users`: `SELECT (id, tenant_id, name, email, role, is_active, locale)`, with a policy limiting rows to `role = 'owner'` (`locale`: the language of the owner's emails, D-104);
  - `subscriptions`, `payment_claims`: `SELECT, UPDATE`;
  - `billing_events`: `SELECT, INSERT`;
  - `tenant_daily_stats`: `SELECT`;
  - `menu_profiles`: `SELECT (tenant_id, is_published)`, `UPDATE (is_published)`, with a policy that only lets it switch a menu off (D-104);
  - operator system tables: `operators` (`SELECT, UPDATE`), `operator_sessions`, `signup_invites`, `receipt_counters` (`SELECT, INSERT, UPDATE`), `operator_log`, `operator_digest_runs` (`SELECT, INSERT`);
  - `outbox`: `INSERT` (receipts, rejections, notices, digests; `tenant_id` is null only for a digest);
  - `EXECUTE` on `app_current_tenant()` (the `tenant_isolation` policies sit beside `operator_access`; it never sets a tenant, so they match nothing);
  - no `DELETE` anywhere: shop data is deleted by the deletion command in §19.8, as the owner role.
- Each of those tenant tables gets one extra policy `operator_access ... to zuru_operator using (true)` (plus `with check (true)` where it writes). Tables without a grant stay unreachable even with RLS off for this role, and the suite checks both.
- `auth.*` definer functions: **none added.** Invites are a system table; stats are written in tenant context.
- Isolation suite additions (§3.6):
  - `zuru_operator`'s grants equal the allowlist above, column by column;
  - it has no privilege on `orders`, `order_lines`, `order_line_modifiers`, `payments`, `stock_movements`, `ingredients`, `items`, `audit_log` or `sessions`;
  - `operator_access` policies exist only on the listed tables;
  - every operator route rejects tenant credentials and every tenant route rejects operator sessions;
  - `zuru_app` can't read `note_internal`, can't update `subscriptions`, and can't insert a `billing_events` row other than `trial_started`.

### 19.6 Signup and invites

- The operator creates an invite in the console (`trial_days` default 14, optional promoter, expires in 7 days) and gets a link `app.zurupos.com/signup?undangan=<token>` to send on WhatsApp (shown once). The token is 32 random bytes; only its SHA-256 hash is stored.
- Signup with a valid, unused, unrevoked invite works even when `SIGNUP_ENABLED=false`. This replaces switching the flag on for a few minutes (D-050). Public signup still waits for all of D-050.
- In the signup transaction (D-017): mark the invite used, insert `subscriptions` (trial from the invite, promoter from the invite, a fresh `reference_code`, retried on collision) and a `trial_started` event. Signup without an invite (public, later) gets the default 14 days.
- Existing shops at migration time get a `subscriptions` row with `trial_ends_at` = migration date + 14 days. The operator corrects them by hand.

### 19.7 Owner side: *Langganan*, claims and emails

- **Permissions:** `billing.view` and `billing.claim`, owner only (`permissions.ts`). Managers get the banner, never amounts or the page.
- **The *Langganan* page:**
  - status, coverage end, days left, and the price (Rp 120.000 per month, D-058);
  - the transfer details: bank, account number and holder, static QRIS image, from env;
  - the shop's `reference_code`, with "tulis di berita transfer";
  - a *Saya sudah transfer* form: months (12 only if `yearly_offered`), transfer date, sender name, sender bank, optional photo of the transfer receipt;
  - the pending claim, if any;
  - the history of `billing_events` and claims, with their public reasons, in plain Bahasa (e.g. *Masa uji diperpanjang 7 hari*).
- **API (B2):** `GET /v1/billing` (the page: status summary, reference code, monthly and, if offered, yearly price, transfer details, `can_claim`, the pending claim, the last 20 claims and 50 events, never `note_internal`) and `POST /v1/billing/claims`, one `multipart/form-data` request with the fields `months`, `transferred_on`, `sender_name`, `sender_bank` and an optional file part `proof`; any other part is `400`. The amount is `domain/billing-price.ts` (monthly) or `BILLING_YEARLY_PRICE` (12 months, only when `yearly_offered`). The transfer date may not be in the future or more than 60 days back. `409` with a pending claim (also from a parallel request, by the partial unique index) or while open-ended free (D-102). Claims are accepted in every other status, ended included: paying is how a shop comes back.
- **Transfer receipt photos:** the same upload limits and re-encoding as §12.7 (one WebP, long side 1600 px), stored in a **private** store (`MEDIA_PRIVATE_*`: a folder nothing serves, or an R2 bucket of its own; keys `p/<32 hex>.webp`, which the public store refuses; config refuses the public folder or bucket). They show account names and numbers. The owner's page shows only that a photo exists; the console streams them through the operator API (B3). A photo is deleted 90 days after its claim is decided (B3, with the decisions).
- **Emails** (outbox, rendered at enqueue in the tenant transaction, owner only, Bahasa):
  - trial ends in 3 days;
  - coverage ends in 7 days, and on the day;
  - past due on day 1 and day 7;
  - paused;
  - payment recorded, with a receipt (*kuitansi*, number `ZR-YYYY-NNNNN`; not a tax invoice, see D-058 on PKP);
  - claim rejected, with the reason;
  - ended, with the deletion date.
  The scheduler (§12.6) enqueues the date-based ones once per shop per date, using a unique key so two passes never send twice.
- **Date-based reminders (B2, D-103):** `domain/billing-reminders.ts` picks at most one per pass from the derived state, each with a short window so a missed scheduler day still sends it: trial ending (1–3 days left), coverage ending (1–7 days left, paid or dated free), coverage ends today, past due day 1 (days 1–6 after coverage) and day 7 (days 7–14), paused (first 7 days of a pause by date) and ended (first 7 days of an end by date, with the deletion date). Key `billing_email_runs (tenant_id, kind, anchor)` with the coverage end as anchor, so a payment or extra days start the reminders over. Outbox kind `billing_reminder`, to the owner only, regardless of the report email switches. None while open-ended free, and none for an operator's pause or end, whose actions send their own email (B3). The event emails (payment recorded with the *kuitansi*, claim rejected) come with the operator actions in B3.

### 19.8 Operator console

`apps/operator` (Nuxt 4 + Nuxt UI, i18n like the dashboard) on `ops.zurupos.com`, talking to an operator entrypoint of the API (`pnpm --filter @zurupos/api operator`, port 4100, its own DB pool as `zuru_operator`, like `worker` and `scheduler`) served on the same origin under `/op/v1` (Caddy routes `/op/*` to it). Login: email + password + TOTP (RFC 6238, ±1 step, a code accepted once; the secret sealed with `OPERATOR_TOTP_KEY`); a 12-hour `SameSite=Strict` cookie; rate-limited per IP and per email; unsafe requests need `X-Requested-With: zuru-ops` and the console's origin; `noindex`; a CSP of its own. Operator accounts are created on the server (`deploy/ops.sh operator-create`), as the owner role.

**Pages**

1. **Ringkasan:** counts per status; shops paid this month and the rupiah received (sum of `payment_recorded` amounts); claims waiting; trials ending in 7 days; past due; due for deletion; **shops gone quiet** (trial or active, with no paid orders on the last 2 business days that had orders before, or no device seen in 48 h).
2. **Toko:** list with filters by status and search; columns: name, owner, status, coverage end, last order, paid orders in the last 7 business days, last device seen, promoter.
3. **Detail toko:** the facts and the derived status; 30-day chart of daily paid orders; event timeline (with internal notes); owner contact (email, phone, WhatsApp link); the actions below.
4. **Klaim:** the queue, oldest first, with the photo (streamed by the operator API, `no-store`), amount, sender and reference. *Terima* opens *Record payment* on the shop, filled in from the claim; *Tolak* needs a public reason.
5. **Undangan:** create, copy link, revoke, see used ones.
6. **Promotor** (B4): promoters, the shops they brought, commissions earned and paid.

**Actions** (each one is a transaction: lock the `subscriptions` row, apply, insert one `billing_events` row with before/after, enqueue any email):

| Action | Change |
|---|---|
| Add free days (labelled *Perpanjang masa uji* in a trial) | If `paid_until` is null or ≤ `trial_ends_at`: `trial_ends_at += days`, else `paid_until += days`. Reason required. |
| Record payment | months 1 or 12, amount received, transfer date, bank reference, optional claim. If ended (and not yet deleted): `paid_until = today + months − 1 day`, clear `ended_at` (`reactivated`). Otherwise `paid_until = (coverage_end + 1 day) + months − 1 day`: the period starts where coverage ended, not on the day of payment, so the billing date stays put and paying late saves nothing. Month arithmetic is Postgres `date + interval`, which clamps day 29–31 to the month's end; that drift is accepted. Assigns the receipt number; accepts the linked claim. |
| Pause / Resume | Set or clear `paused_manually_at` with a public reason (D-104: no *end staff sessions now*; the operator role has no access to sessions). |
| Correct dates | Set `trial_ends_at` / `paid_until` directly; reason required; before/after recorded. The escape hatch, not the normal path. |
| End subscription | Confirm by typing the shop name; sets `ended_at`. |
| Toggle yearly offer | `yearly_offered`; logged in `operator_log`, not a billing event (D-104). |
| *Turunkan menu online* (D-103, D-104) | Sets `menu_profiles.is_published = false`, the operator's only write to shop data (a column grant and a `with check (not is_published)` policy); logged in `operator_log`. |
| Make free / end free (D-102) | *Gratiskan*: set `free_since = now()` and `free_until` (a date, or null for open-ended); public reason required. Changing the end date is the same action again. *Akhiri gratis*: set `free_until` to the business date today, so the usual past-due and pause clock starts from there (clearing `free_since` would date coverage back to the trial and could end the shop at once). |
| Delete shop data | Only when `delete_after` has passed (or `--force`). `deploy/ops.sh delete-shop <id> <operator email>` runs `operator/deletion.ts` as the migration role (never the console's DB role): in the shop's tenant context, every row with its `tenant_id` in every table, children first (from the foreign keys), the invite it used, then its media and receipt photos; writes `operator_log` with the shop name. The console only lists the shops due. |

**Digests** to `OPERATOR_EMAIL`: daily at 08:00 Asia/Jakarta when there is anything to act on (claims waiting, shops pausing tomorrow, deletions due, shops gone quiet), and weekly on Monday with the Ringkasan numbers. Each period is claimed in `operator_digest_runs`, so parallel passes send once; a day the job missed entirely isn't caught up. The same job deletes receipt photos 90 days after their claim is decided.

**Emails from actions** (outbox kind `billing_notice`, to the owner, Bahasa or English by the owner's locale): payment recorded with the *kuitansi* (`ZR-YYYY-NNNNN` from `receipt_counters`, the year in Asia/Jakarta; issuer `BILLING_ENTITY_NAME`/`BILLING_ENTITY_ADDRESS`; "bukan faktur pajak"), claim rejected, paused, ended (with the deletion date) and made free.

**Env** (documented in `.env.example`): `OPERATOR_PORT`, `OPERATOR_DATABASE_URL`, `OPERATOR_ORIGIN`, `OPERATOR_TOTP_KEY`, `OPERATOR_EMAIL`, `OPERATOR_JOB_POLL_MS`, `BILLING_ENTITY_NAME`, `BILLING_ENTITY_ADDRESS`, `ZURU_OPERATOR_PASSWORD` (the role, created by `db/init/01-operator-role.sh`), `BILLING_BANK_NAME`, `BILLING_ACCOUNT_NUMBER`, `BILLING_ACCOUNT_HOLDER`, `BILLING_QRIS_IMAGE_URL`, `BILLING_YEARLY_PRICE` (not in the public repo, D-058), `MEDIA_PRIVATE_*`. The monthly price is a constant in `domain/billing-price.ts`.

### 19.9 Milestones

| # | Milestone | Exit criteria |
|---|---|---|
| B1 | Facts and status: migrations for §19.4 (except promoters), `domain/subscription-status.ts`, signup creates the subscription, backfill, stats writes in orders/void/session/heartbeat | Status unit tests for every boundary; signup → `trial_started` event; order concurrency and idempotency tests still pass with the stats upsert (one count per order, also with the same `client_order_id` ×5); RLS suite green with the new tables and `zuru_app` restrictions (§19.5) |
| B2 | Enforcement and owner side: §19.3 checks, banners, cashier notices, *Langganan*, claims with private photos, the date-based reminder emails (the *payment recorded* and *claim rejected* emails and the 90-day photo deletion come with the operator actions in B3, D-103), free shops (D-102) | Integration tests per status (PIN login and pairing refused when paused, `POST /orders` still accepted, existing sessions untouched, report/low-stock emails stop; the online menu unaffected, D-103); the boundary falls at the business-day start with a cutoff of 2; a manager gets `403` on billing routes; claim amount ignores the client; second pending claim rejected; photo never under the public prefix; each email exactly once with two scheduler passes in parallel; 375 px check |
| B3 | Operator console: `zuru_operator`, operator auth with TOTP, the operator API and `apps/operator`, invites, actions (incl. *Gratiskan*, *Akhiri gratis* and *Turunkan menu online*, D-102, D-103), digests, the deletion procedure, the event emails and the 90-day photo deletion | §19.5 isolation additions pass; each action's before/after event and resulting status (incl. late payment keeps the anchor, payment during trial extends from the trial's end, reactivation from ended); invite signup with `SIGNUP_ENABLED=false`, reused/expired/revoked invite refused; deletion leaves no row of the shop in any tenant table; e2e: invite → signup → claim → accept → active |
| B4 | Promoters and commissions (when the first promoter starts) | Commission earned once per shop on its first recorded payment; payouts recorded; promoter list visible only in the console |

## 20. Assisted onboarding: support access, menu import, pre-filled invites (D-105 — build only when the user asks)

Designed with the user on 2026-12-11 for the pilot onboarding (project doc *ZuruPOS-ONBOARDING*). The operator needs to set up a shop's menu, recipes and ingredients for the owner without holding the owner's password and without widening what the console's database role can read. Three parts, built in this order: support access (§20.2–§20.5), menu import (§20.6), pre-filled invites (§20.7).

### 20.1 Principles

1. **Only the owner opens the door.** Support access exists only while the owner has granted it, for a limited time. The operator can ask for access or more time, never grant or extend it.
2. **Support works through the shop's own API.** A support session is a dashboard session in the shop's tenant context (§3.3), with its own role and permissions. `zuru_operator` gains only a read of the grant's dates (§20.5); it still can't read or write menus, orders or stock.
3. **Everything is visible to the owner.** A banner while access is on, every change in the audit log marked as Zuru support, with the operator's name.
4. **Setup, not operations.** Support can do what setting up a shop needs (menu, modifiers, recipes, ingredients, stock, online menu items). It can't take or void orders, see sales, reports or costs, manage staff, devices or settings, or touch billing.

### 20.2 Grants

Tenant table **support_grants**: `id`, `tenant_id`, `granted_by_user_id`, `starts_at`, `expires_at`, `revoked_at null`, `revoked_by_user_id null`, `created_at`, `updated_at`. At most one row per tenant with `revoked_at is null and expires_at > now()` (enforced in the service under a lock on the tenant's `subscriptions` row or an advisory lock; a partial unique index can't use `now()`).

- **Grant** (owner, *Pengaturan → Akses bantuan Zuru*): 1, 3, 7, 14 or 30 days from now. Refused while a grant is active (extend instead).
- **Extend** (owner): +3, +7, +14 or +30 days added to `expires_at`, capped at `now() + 30 days`. Refused when no grant is active (grant instead).
- **Turn off** (owner): sets `revoked_at` and revokes every `support` session of the tenant in the same transaction (§20.3).
- **Ask** (operator console): *Minta akses* / *Minta perpanjangan* enqueues an email to the owner (Bahasa or the owner's locale) with a link to that settings card; the console also shows the link to copy to WhatsApp. At most one request per shop per 24 h (checked against `operator_log`). The email states plainly what support can and can't do (§20.1 #4).
- New permission `support.manage` (owner only). Grant, extend and turn off write audit entries `support.grant`, `support.extend`, `support.revoke` with the dates.
- Any billing status may grant, except **ended** (an ended shop's owner sees only *Langganan* and *Menu online*, D-103).

### 20.3 The support user and sessions

- **Role `support`** added to `users.role` and to `ROLES` in `permissions.ts`. One per tenant, created on the first grant (name *Zuru Support*, no email, no password, no PIN), never deactivated by the owner and never shown in the staff list, the staff picker (`GET /v1/device/staff`), the void-approver roster, the users API, or user counts. Constraint changes: `role in (…, 'support')`; `pin_hash` nullable with `check ((role = 'support') = (pin_hash is null))`; `users_email_by_role` and `users_password_by_role` already keep email and password null for it. PIN sessions, pairing and dashboard password login refuse the role.
- **Permissions of `support`:** `menu.manage`, `menu.availability`, `stock.view`, `stock.adjust`, `online_menu.items`, `settings.view`, `dashboard.access`. Nothing else. Responses already strip owner-only data by role (§5.5); `support` gets the manager-shaped responses. Recipe preview's cost fields stay owner-only.
- **Session kind `support`** added to `sessions.kind`, with `support_grant_id uuid` and `support_operator_id uuid` and `support_operator_name text` (a snapshot; `operators` is a system table `zuru_app` can't read). `expires_at = least(now() + 2 hours, grant.expires_at)`, no sliding. The auth hook rejects a support session whose grant is revoked or past `expires_at` on **every** request (one indexed lookup inside the tenant transaction), so turning off or expiry takes effect immediately even if a revoke was missed.
- **Audit:** the audit helper adds `support: { operator_id, operator_name }` to `data` for every entry written in a support session; `actor_user_id` is the support user. A `support.session_start` entry is written when a session opens. The owner's audit view shows these as *Zuru Support (nama operator)*.

### 20.4 Entering a shop

1. In the console, a shop with an active grant shows *Buka toko* (with the grant's end). The operator API (`zuru_operator`) inserts a row into the system table **support_handoffs** (`id`, `token_hash bytea`, `tenant_id`, `operator_id`, `operator_name`, `expires_at` = now + 60 s, `used_at`) and returns `DASHBOARD_URL/support/masuk#<token>` (fragment, so the token is never in a server log or `Referer`). The console opens it in a new tab.
2. The dashboard page posts the token to `POST /v1/auth/support` (CSRF rules of §5.1). The API looks up the hash in `support_handoffs` (system table: `zuru_app` has `SELECT` and `UPDATE (used_at)`; no definer function), refuses used, expired or unknown tokens with one generic error, marks it used, then in `withTenant(handoff.tenant_id)` checks an active grant, creates the support user if missing, creates the `support` session and sets the normal dashboard cookie.
3. The dashboard shows a fixed bar *Mode bantuan Zuru · <toko> · sampai <jam>* with *Keluar*, and hides what the role can't use. Leaving or expiry returns to a plain "session ended" page, not the login form.
- Rate limits on `POST /v1/auth/support` per IP. Handoff rows older than a day are deleted by the operator job.

### 20.5 Owner, console and isolation changes

- **Owner:** settings card (status, end date, grant/extend/turn off, the last 10 support sessions with operator name and time); a dashboard banner for owner and managers while a grant is active (*Akses bantuan Zuru aktif sampai …*); the support permission list shown in plain Bahasa next to the grant buttons.
- **Console:** shop list column *Bantuan* (active until …, or –); shop detail card with *Buka toko*, *Minta akses* / *Minta perpanjangan*, and the grant history.
- **`zuru_operator`:** `SELECT (tenant_id, expires_at, revoked_at)` on `support_grants` with an `operator_access` policy; `INSERT` on `support_handoffs`; `SELECT (expires_at)` and `DELETE` on `support_handoffs` for the cleanup of rows older than a day (the `SELECT` on that one column is what the cleanup's `WHERE` needs; D-106). Nothing else changes; the isolation suite asserts exactly these columns.
- **Isolation suite (§3.6) additions:** `support_handoffs` in the system-table allowlist; the operator's new grants are exactly these columns; a support session from shop A with B's ids → 404 on every route (the #6 sweep runs once more with a support session, and every route the role isn't allowed returns 403); a revoked or expired grant ends an open session on its next request; the support user never appears in staff, picker, roster or users responses; PIN login, pairing and password login refuse it; a handoff token works once and only within 60 s.

### 20.6 Menu import (spreadsheet)

Dashboard page *Impor menu* (permission `menu.manage`: owner, manager, support). The user downloads a template `.xlsx`, fills it (or exports a Google Sheet as `.xlsx`), uploads it, reviews a preview, then applies it. `.xlsx` only, ≤ 2 MB, ≤ 500 rows per sheet; parsed on the server; formulas are read as their cached values; anything else in the file is ignored.

**Sheets** (Bahasa headers, an *Contoh* sheet with Kopi Demo rows, and a *Petunjuk* sheet):

| Sheet | Columns |
|---|---|
| *Bahan* | Nama, Satuan (`g`/`ml`/`pcs`), Batas menipis, Kemasan beli (nama), Isi kemasan (in Satuan), Stok masuk (in Satuan, optional), Harga beli total (Rp, required with Stok masuk) |
| *Menu* | Kategori, Nama, Harga (Rp), Warna (optional), Pilihan (group names, comma-separated, in order) |
| *Pilihan* | Grup, Jenis (`satu`/`banyak`), Min, Maks, Opsi, Tambahan harga (Rp), Default (`ya`/kosong) |
| *Efek pilihan* | Grup, Opsi, Efek (`tambah`/`hapus`/`ganti`), Bahan, Bahan diganti (for `ganti`), Jumlah |
| *Resep* | Menu, Bahan, Jumlah (in the ingredient's Satuan) |

**Rules**

- Matching is by name, trimmed and case-insensitive, within the shop (categories, items, groups, options per group, ingredients). An existing row with that name is **updated**; a new name is **created**. Nothing is ever archived or deleted by an import. Archived rows with the same name are not revived; the preview flags them.
- A *Resep* sheet that lists an item **replaces** that item's recipe lines (the preview shows before/after). Items not listed keep theirs. The same for *Efek pilihan* per option, and for an item's *Pilihan* list in *Menu*.
- Money cells must be whole rupiah (no decimals, no negatives, `Rp`, dots and spaces tolerated as formatting); quantities up to 3 decimals, > 0. Same validation as the API's own schemas and DB checks (prices, `price_delta >= 0`, `selection`/`min`/`max`, the effects shape check).
- *Stok masuk* creates one `stock_in` movement per row through the existing stock-in service (CLAUDE.md rule 4: same transaction, ingredient rows locked in ascending id order, average cost updated as §7.4). It is a stock-in, not a count: importing the same file twice adds stock twice, so the preview says so and the file's hash is remembered for a warning on re-upload.
- **Two steps.** `POST /v1/menu-import/preview` parses and validates everything and returns per-sheet counts (create / update / unchanged / error) and every error with sheet, row and column, in Bahasa. Nothing is written. `POST /v1/menu-import/apply` takes the same file again (no server-side staging), re-validates, and writes everything in **one tenant transaction**: all or nothing. Any error → nothing applied.
- Audit: one `menu.import` entry (file name, hash, counts) plus the usual per-change entries for price and recipe changes (§4.1 audit list).
- `GET /v1/menu-import/export` returns the shop's current menu in the same template, so a shop can be edited in a spreadsheet and re-imported, and a setup can be checked by eye.
- Pure parsing and validation live in `apps/api/src/domain/menu-import/` (one file per sheet plus the cross-sheet resolver), unit-tested from fixture workbooks; the apply step reuses the existing menu, recipe and stock services, never raw inserts that bypass their checks.

### 20.7 Pre-filled invites

Extends §19.6. In the console, *Daftarkan toko* creates an invite with: shop name, owner name, owner email, owner WhatsApp number, offer (trial days: 14 default, **90 for the pilot**), optional promoter, and an internal note (to `operator_log`). New `signup_invites` columns: `shop_name`, `owner_name`, `owner_email citext`, `owner_phone` (all null for a plain invite, as today; the first three together), and `promoter_name` (free text until promoters exist in B4, D-109; the console shows it on the shop that signed up with the invite).

- The operator process emails the owner the link (Bahasa; outbox kind `signup_invite`, `tenant_id` null, so the `outbox_tenant_unless_digest` check allows both operator kinds) and the console shows it once to copy to WhatsApp. *Kirim ulang* (`POST /op/v1/invites/:id/resend`) issues a new token and revokes the old one; *Ubah email* (`POST /op/v1/invites/:id/email`) likewise. Both copy the old invite into a new row with seven more days, for an invite not used or cancelled (an expired one may be sent again).
- The signup page reads the fields with `POST /v1/auth/invite` (token in the body, rate-limited per IP, the same generic error as signup for unknown, used, revoked and expired) and shows the shop name, owner name and email filled in. The email is **locked** (the server ignores any other email for that invite); the name fields are editable. The owner sets a password and a PIN.
- An unticked checkbox: *Izinkan tim Zuru membantu menyiapkan toko selama 7 hari* (with a link to what that allows). Ticked → the signup transaction also creates a 7-day support grant (§20.2) and its audit entry.
- The pilot's 90-day trial needs the `subscriptions` insert policy's cap raised from `+ 31` to `+ 92` days, and `signup_invites.trial_days` checked `between 1 and 90`. The 14-day default and the free status (D-102) are unchanged.
- Console: *Menunggu aktivasi* list (pre-filled invites not used yet, with sent date, expiry, *Kirim ulang*, *Ubah email*, *Batalkan*). Invite expiry stays 7 days.

### 20.8 Milestones

| # | Milestone | Exit criteria |
|---|---|---|
| S1 | Support access (§20.2–§20.5): migrations (`support_grants`, `support_handoffs`, role and session changes), permissions, the grant card and banner, handoff and support sessions, console *Buka toko* / *Minta akses*, audit marking | All §20.5 isolation additions; grant, extend (cap at 30 days), turn off (open session refused on its next request), expiry mid-session, request rate limit (one per 24 h), handoff single use and 60 s expiry, support can create items and recipes and gets 403 on reports, costs, users, devices, settings and billing, ended shop can't grant; e2e: owner grants → operator *Buka toko* → edits a recipe → owner sees it in the audit log as *Zuru Support (name)*; 375 px check |
| S2 | Menu import (§20.6): template and export, preview, apply | Unit tests per sheet and the resolver (name matching, archived names, replace-recipe semantics, money and quantity parsing incl. `Rp 25.000`, `25000.5` rejected, every effect shape); integration: Kopi Demo template imports into an empty shop and the recipe preview for *Large + Oat + Extra shot* matches §7.1; a file with one bad row writes nothing; re-import of an unchanged export is all *unchanged* (except stock-in rows, which are absent from exports); stock-in rows give the right avg cost and movements; manager and support can import, cashier and employee 403; RLS suite green |
| S3 | Pre-filled invites (§20.7) | Locked email enforced server-side; resend/change revokes the old token; consent box creates the 7-day grant only when ticked; 90-day trial accepted, 93 refused by the policy; invite email arrives in Mailpit; e2e: *Daftarkan toko* → link → signup → console shows the shop as trial with the promoter |
