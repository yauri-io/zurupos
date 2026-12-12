# Decisions Log

Record every product or technical decision that isn't spelled out in `SPEC.md`, or that changes it. Newest at the bottom. Format:

```
## D-xxx — Short title (YYYY-MM-DD)
**Context:** why this came up
**Decision:** what was chosen
**Consequences:** what this affects / what to watch
```

---

## Decisions made during planning (2026-11-15/16)

## D-001: Record payments, never process them
**Decision:** ZuruPOS records how an order was paid (cash, QRIS, debit, credit, transfer, other, split). No payment gateway, no PJSP licensing, no MDR.
**Consequences:** Reconciliation (payments report vs. bank app and cash drawer) is a core value, not an afterthought.

## D-002: Counter-service workflow only for MVP
**Decision:** Order → pay → prepare. No tables, open bills or kitchen routing in MVP.
**Consequences:** Orders are created already paid. QR table ordering (next phase) will introduce unpaid states; see SPEC §14.2.

## D-003: One plan, one flat price, no tiers or add-ons
**Decision:** Single all-inclusive plan. Billing is not part of the MVP; the pilot is free.
**Update (2026-11-24):** the price is set in D-058.

## D-004: Inventory and recipes are in the MVP
**Decision:** Ingredient-level stock with recipes and modifier effects (add / remove / replace), weighted average cost, low-stock alerts.

## D-005: Single-screen counter flow
**Decision:** One cashier device; barista gets a printed ticket. Second-screen barista queue is post-MVP and optional.

## D-006: No shifts in MVP
**Decision:** No shift open/close or cash count. Accountability comes from recording the user on every order, void and stock movement.

## D-007: Four fixed roles, PIN for everyone
**Decision:** Owner, manager, cashier, employee. All use a PIN on the paired counter device; owner and manager also have email + password for the dashboard. No custom roles. Permission matrix: PRD §6.

## D-008: Self-hosted Postgres with RLS, no Supabase
**Decision:** Plain PostgreSQL 16+ on the user's own server, with RLS enforced per SPEC §3, plus a mandatory isolation test suite.

## D-009: Stack
**Decision:** Fastify + Kysely (TypeScript) API, Nuxt 4 + Nuxt UI dashboard, Flutter Android cashier app.
**Context:** User is tech-agnostic and prioritises cashier UX and reliable Bluetooth/network printing, which favours a native app.

## D-010: Online-first MVP, offline-ready design
**Decision:** MVP requires a connection; the architecture follows SPEC §14.1 so offline mode can be added later.

## D-011: Prices exclude tax; tax and service charge optional per shop
**Decision:** Item prices exclude tax. PB1 (name configurable) and service charge are optional percentages; tax on top of service charge by default.

## D-012: Low-stock alerts by email only
**Decision:** Email via a transactional provider. No WhatsApp (pricing).

## D-013: Next phase = offline mode + static per-table QR ordering
**Decision:** After MVP: offline ordering, then QR table ordering with one static QR code per table.

---

## Decisions made at build kickoff (2026-11-17)

## D-014: Database roles are bootstrapped outside migrations
**Context:** SPEC §3.1 wants `zuru_owner` (NOLOGIN) to own the schema, with migrations run by a login role that becomes `zuru_owner`. Roles are cluster-level objects, so they don't belong in per-database dbmate migrations.
**Decision:** A local-only init script (`db/init/`, run by the Postgres container entrypoint as superuser) creates `zuru_owner` (NOLOGIN), `zuru_migrator` (LOGIN, member of `zuru_owner`, with `ALTER ROLE zuru_migrator SET role = zuru_owner` so every object it creates, including `schema_migrations`, is owned by `zuru_owner`), `zuru_app` and `zuru_worker` (LOGIN, `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`), and the `citext` extension. Passwords come from env. dbmate always connects as `zuru_migrator`. Production setup will be documented in `docs/DEPLOY.md` later (not executed).
**Consequences:** Migrations contain tables, RLS, grants and `auth.*` functions only. The isolation suite asserts role attributes and ownership (§3.6 #4).

## D-015: DELETE grants for `zuru_app`
**Context:** SPEC §3.1 says DELETE "only where explicitly listed" but lists none. Three endpoints replace a set of child rows (`PUT /items/:id/modifier-groups`, `PUT /items/:id/recipe`, `PUT /modifier-options/:id/effects`).
**Decision:** `zuru_app` gets DELETE on `item_modifier_groups`, `recipe_lines` and `modifier_option_effects` only. Everything else is archived/revoked, never deleted. `stock_movements` and `audit_log` get INSERT + SELECT only.
**Consequences:** A grants test asserts this exact list.

## D-016: Users and devices APIs are built in M1
**Context:** M1 includes auth (§5.1–5.3), but PIN login can't be exercised without staff users, and device revoke is part of §5.2. No milestone explicitly lists the users API.
**Decision:** M1 builds the backend for `/users` (create, update, reset PIN, deactivate) and `/devices` (pair, list, revoke). Dashboard pages for them stay in M6.

## D-017: Signup creates the tenant without a new SECURITY DEFINER function
**Context:** Signup has no tenant context yet.
**Decision:** The API generates the tenant uuid, opens `withTenant(newId)`, and inserts the tenant and owner in that transaction (the `with check` passes because the ids match). Email uniqueness is the global unique index on `users.email`; a violation returns `CONFLICT`. Signup also takes the owner's PIN (needed for the counter device). Gated by `SIGNUP_ENABLED` (default `false`).
**Consequences:** `CONFLICT` on signup reveals that an email is registered. That's acceptable while signup is flag-gated for the pilot; revisit before public signup.

## D-018: One `password_resets` table for resets and invites
**Decision:** The table is named `password_resets` with `purpose in ('reset','invite')`, matching `auth.find_password_reset`. Reset tokens expire in 1 h, invites in 72 h.

## D-019: Rate limits are in memory; PIN lockout is in the database
**Decision:** Login, signup, password-reset and per-device PIN rate limits use a small in-memory fixed-window limiter (`src/http/rate-limit.ts`; MVP runs one API process). The 5-failure PIN lockout (§5.3) lives in `pin_attempts`, so it survives restarts.
**Consequences:** Move the rate-limit store to Postgres or Redis if the API is ever scaled to more than one process.

## D-020: Dashboard session sliding expiry is written at most hourly
**Decision:** A dashboard session's `expires_at` (30 days) and `last_used_at` are refreshed only when the stored `last_used_at` is more than 1 h old, so authenticated reads don't each cost a write.

## D-021: Tooling choices
**Decision:** pnpm workspaces; Postgres 17 image (SPEC says 16+); dbmate runs from its Docker image via Compose (no host install needed); Kysely table types are generated with `kysely-codegen` from the local migrated DB and committed; GitHub Actions for CI. `COOKIE_SECURE` env var (default `true`; `false` in the dev `.env.example`, because Safari rejects `Secure` cookies on `http://localhost`).

## D-022: How the API-level isolation test (§3.6 #6) covers every route
**Decision:** The test loads the OpenAPI document from the running app. Every route with path params must have an entry in a registry that maps each param to a resource type of shop B. A meta-test fails if any route lacks one, so a new route can't go untested. Each mapped route is called with shop A's credentials and B's ids and must return 404. Every GET route without params is called as A, and the response must not contain any of B's ids or B's marker strings. Ids referenced in request bodies (e.g. `item_id` in `POST /orders`) are covered by per-module tests from M2 onward.

## D-023: How the DB-level insert test (§3.6 #1–2) avoids false passes
**Decision:** Each tenant table has a factory that builds a fully valid row, so an insert can only fail because of RLS. The test asserts SQLSTATE `42501` (RLS violation), not just "an error". A meta-test fails if any RLS table has no factory.

## D-024: The `auth.*` lookup functions need a `zuru_owner`-only SELECT policy (spec conflict)
**Context:** SPEC §3.4 says the four `auth.*` SECURITY DEFINER functions are owned by `zuru_owner`. SPEC §3.2 sets `FORCE ROW LEVEL SECURITY` on every tenant table. FORCE makes RLS apply to the table owner as well, and these lookups run with no tenant set, so as specified they would always return zero rows.
**Decision:** Keep `zuru_owner` as the function owner and keep FORCE RLS. Add one extra permissive policy per looked-up table (`users`, `sessions`, `devices`, `password_resets`): `create policy auth_definer_lookup on <t> for select to zuru_owner using (true)`. It grants SELECT only, and only to `zuru_owner`, which cannot log in. The only `zuru_owner` sessions are the four definer functions and migrations, which own the schema anyway.
**Consequences:** `zuru_app`'s isolation is unchanged. The isolation suite asserts that `zuru_app` is not a member of `zuru_owner` and that `auth_definer_lookup` policies exist only on those four tables, only for SELECT and only `TO zuru_owner`. Rejected alternative: a separate BYPASSRLS role owning the functions. It contradicts §3.4 and adds a role that bypasses RLS on whole tables.
**Approved by the user (2026-11-17) with hardening:** (1) `pg_temp` is last in each `auth.*` function's `search_path` (migration `…10_auth_functions_pg_temp`); (2) a startup guard (`apps/api/src/db/role-guard.ts`) makes the API refuse to boot when its DB role is superuser, has BYPASSRLS, is a member of `zuru_owner`, or owns any table in `public`/`auth`; (3) the isolation suite asserts `zuru_app` and `zuru_worker` have no CREATE on `public` and `auth`. SPEC §3.1, §3.4 and §3.6 #4 now reference this decision.

## D-025: Cash payment lines must record `tendered`
**Context:** SPEC §4.1 makes `payments.tendered` nullable ("cash only, ≥ amount"), and §6.4 computes `change_due` from cash lines.
**Decision:** `tendered` is required on cash lines (`≥ amount`) and must be null on non-cash lines, enforced by a CHECK constraint. The app's *Exact* button sends `tendered = amount`.
**Consequences:** `change_due` is always computable from stored rows; the drawer reconciliation never meets a cash line with an unknown tendered amount.
**Approved by the user (2026-11-17).**

## D-026: The cashier app sends `X-Requested-With: zuru` on every request
**Context:** The CSRF rule (SPEC §5.1) covers every state-changing request that has no device token. `POST /v1/devices/pair` comes from the app before it has a token.
**Decision:** The rule stays as written, with no route exemptions. The Flutter client sends `X-Requested-With: zuru` on every request. Native apps send no `Origin`, so the same-origin check passes.
**Consequences:** The M4 HTTP client must set the header globally.
**Approved by the user (2026-11-17).**

---

## Decisions made during M2 (2026-11-17)

## D-027: A `replace` effect may keep the same ingredient when it sets a quantity
**Context:** SPEC §7.1's *Less sugar* example is `replace aren → aren, qty 10`. The M1 CHECK on `modifier_option_effects` required `target_ingredient_id <> ingredient_id`, which rejects it.
**Decision:** Same-ingredient replace is allowed when `qty` is set (it changes the quantity). Without `qty` it would be a no-op and stays rejected.

## D-028: Quantities and unit costs are decimal strings in JSON; money is an integer
**Context:** `numeric(14,3)` quantities and `numeric(16,4)` costs must never pass through a float, and JSON numbers are floats in JS clients.
**Decision:** The API sends and accepts quantities and costs as decimal strings (`"150"`, `"7.5"`, at most 3 / 4 decimals). The domain parses them into scaled `bigint`s (`src/domain/decimal.ts`). Money (whole rupiah) is a JSON integer, capped at 999 999 999 999 (well inside 2^53), and converted to `bigint` at the API boundary.

## D-029: "CRUD" for menu entities means archive, not delete
**Context:** SPEC §4 says never hard-delete rows referenced by history; §9 lists CRUD.
**Decision:** `DELETE /categories/:id` (and items, modifier groups, modifier options, ingredients, discounts) sets `archived_at` and returns 204. Archived rows disappear from lists and can't be referenced by new menu links, recipes or effects. There is no unarchive in the MVP. Archiving a category with non-archived items is rejected (`CONFLICT`) so no item is orphaned from the POS grid. Archiving a modifier group also detaches it from items.

## D-030: Catalogue lists are not paginated
**Context:** §9 says list endpoints use cursor pagination. Menu, ingredient and discount lists are small per-shop configuration that the dashboard and the app need whole.
**Decision:** `GET /categories`, `/items`, `/modifier-groups`, `/ingredients`, `/discounts` return every non-archived row. Unbounded history lists (`/ingredients/:id/movements`, `/orders`) use cursor pagination (`?cursor=&limit=`, max 100).

## D-031: `GET /device/bootstrap` is built in M4
**Context:** §9 lists bootstrap; M2 builds the menu APIs and dashboard pages, M4 builds the app that consumes bootstrap.
**Decision:** Bootstrap ships with M4 together with its only consumer, so its payload is shaped by the real client. M3's `POST /orders` doesn't need it.

## D-032: An ingredient's `base_unit` is fixed after creation
**Context:** Recipe lines, effects, stock and movements are all expressed in the base unit. Changing `g` → `ml` would silently reinterpret every stored quantity.
**Decision:** `PATCH /ingredients/:id` doesn't accept `base_unit`, `stock_qty` or `avg_cost`. A wrong unit is fixed by archiving and creating a new ingredient. Stock and cost change only through stock operations (M3).

## D-033: Option order for recipe resolution follows the item's group order
**Context:** SPEC §7.1 orders selected options by "(group sort, option sort)". A group has its own `sort`, and the item→group link (`item_modifier_groups.sort`) also has one.
**Decision:** Groups are ordered by the item's link sort (the order set with `PUT /items/:id/modifier-groups`, which is also the modifier sheet order), then the group's own `sort`, then group id; options by `sort`. Selected options must belong to a group attached to the item; otherwise the request is rejected (`option_not_on_item`).

---

## Decisions made during M3 (2026-11-17)

## D-034: M3 order endpoints; the filtered order list is M6
**Context:** §9 lists `GET /orders` (filters), `GET /orders/:id`, `GET /orders/today`, `POST /orders/:id/void`. M3 is about the order transaction; the filtered list serves the M6 dashboard orders page.
**Decision:** M3 builds `POST /orders`, `GET /orders/today`, `GET /orders/:id` and `POST /orders/:id/void`. `GET /orders` with date/status/method/user/q filters ships with the M6 orders page.
- `GET /orders/:id`: the owner reads any order; managers and cashiers only orders of the current business day (for reprint and void). Employees use `GET /orders/today`, which gives them items and the total but no payment details (PRD §6 "view only").
- Cost fields (`cogs`, `cogs_total`, `avg_cost`, movement costs) only for `costs.view` (owner).

## D-035: `order_line_modifiers.seq`
**Context:** A line's modifiers are inserted in one transaction, so `created_at` can't order them, and receipts need a stable order.
**Decision:** New column `seq` (1-based), filled in modifier-sheet order (D-033). Reads order by it.

## D-036: Void approval failures and custom-discount snapshots
**Decision:**
- A wrong approval PIN returns `403 FORBIDDEN` with `details.reason = 'approval_invalid_pin'` (not 401, which the app treats as "your own session ended"). A locked approver returns `423 PIN_LOCKED`. The failure is committed so it counts towards the approver's 5-failure lockout on that device, like PIN login.
- The approver must be an active owner/manager of the same shop and not the requester. Owners/managers void without approval; an `approval` they send is ignored.
- Custom discounts are stored with `discount_id = null` and `name = null` (kind and value are kept); the app labels them at print time. Each order with a custom discount writes an `order.custom_discount` audit entry.

## D-037: Order validation errors
**Decision:** Unknown ids (or another shop's) → `404 NOT_FOUND`. Sold-out, inactive or archived items and options → `422 ITEM_UNAVAILABLE` with the id, so the app can refresh its menu. Modifier counts, options not on the item, discount scope and payment shape → `400 VALIDATION` with a `problem` code. `PRICE_CHANGED` (409) carries the server's full breakdown. Cash lines can't carry provider/reference.

## D-038: Waste note and reason share `stock_movements.reason`
**Context:** §7.4 waste takes a reason code and an optional note; the movement has one `reason` column.
**Decision:** Stored as `"<code>"` or `"<code>: <note>"`, so reports can group by the code prefix.

## D-039: Outbox worker
**Decision:** A separate process (`node dist/worker/worker.js`, Compose service `worker`) connects as `zuru_worker` and runs the same startup role guard as the API. Each pass claims up to 10 due rows with `for update skip locked`, sends them, and sets `sent`, or a retry after 1 m, 5 m, 30 m, 2 h, 6 h, or `failed` after 6 attempts. Only the error message is stored in `last_error`, never the email body. `EMAIL_PROVIDER=resend` uses Resend's HTTP API (not exercised locally; no network calls are made in dev or tests).

---

## Decisions made during M4 (2026-11-17)

## D-040: `GET /device/bootstrap` payload and `menu_version`
**Context:** §9 says `menu_version` is the max `updated_at`. Removing an item→group link deletes a row, and hiding an inactive category or option changes what the app should show without necessarily touching the rows it does show, so a max timestamp can stay the same while the menu changed.
**Decision:**
- `menu_version` is a SHA-256 (first 32 hex chars) of the payload itself. `?since=<menu_version>` → `304` with an empty body when it matches. Any visible change gives a new version, and nothing else does.
- The payload holds the settings subset (no alert settings), active non-archived categories and items (sold-out items included with `is_available: false`), each item's modifier group ids in sheet order (D-033), live groups with their active options, and active preset discounts. No costs, recipes or stock.
- Permission `orders.create` (owner, manager, cashier). Employees have no order screen; they use `GET /settings`, `/ingredients` and `/orders/today`.
**Consequences:** §14.1 #5 (delta sync later) still works: every table keeps `updated_at`; a delta endpoint can be added next to this one.

## D-041: Cashier app structure and tokens
**Decision:**
- Riverpod `Notifier`s per concern (`state/auth`, `menu`, `cart`, `checkout`, `connection`, `locale`); pure Dart domain in `lib/domain` (pricing port, cart, selection, payment); a hand-written client in `lib/api` (`ZuruApi` interface, `HttpZuruApi` over dio) per SPEC §2.
- The device token lives in `flutter_secure_storage`. The staff token is kept in memory only: restarting the app asks for the PIN again (the 12 h server session still ends on its own).
- The API address is a build-time setting: `--dart-define=API_BASE_URL=…` (default `http://10.0.2.2:4000`, the host's localhost from the Android emulator).
- Debug builds allow cleartext HTTP (`src/debug/AndroidManifest.xml`) so the app can reach the local Docker API; release builds keep Android's default and need HTTPS.
- The app mirrors the slice of the permission matrix it needs to choose screens (`lib/domain/permissions.dart`); the API stays the authority.

## D-042: What happens to an order the server didn't accept
**Context:** SPEC §11.2 says the payload is saved before sending and a network error keeps it pending.
**Decision:**
- Network error or 5xx: stays pending (`pending_orders.status = 'pending'`), the cart is cleared, a banner offers *Retry* with the same `client_order_id`, and *Pay* is disabled until it resolves.
- 4xx: the server refused the order for good, so the row becomes `rejected` and the cashier stays on (or returns to) the cart. `PRICE_CHANGED` and `ITEM_UNAVAILABLE` also refresh the menu and re-price the cart with the new prices.
- 401 (the staff session ended): stays pending and the app returns to the staff picker; whoever signs in next retries it. The server records that person as `created_by`, because the retry runs under their session.
- Synced and rejected rows are kept in SQLite for troubleshooting.

## D-043: M4 scope details
- **Sold out:** cashiers may toggle sold out (`menu.availability`), so besides the Settings list (owner, manager) a long press on an item tile toggles it.
- **Reprint and print status** (Orders today, Done screen) arrive with printing in M5. The Done screen's auto-return is fixed at 5 s until the device settings in M5 make it configurable.
- **"Manual run against the local API":** this machine has no Android emulator or device. The run is automated instead: `test/integration/local_api_test.dart` drives the app's own state layer and HTTP client against the Docker API (pair, PIN, bootstrap + 304, split-paid order, idempotent retry, stock deduction, void with approval and restock, `PRICE_CHANGED` refresh). A debug APK builds. Running it on a real tablet is listed for the user in PROGRESS.

---

## Decisions made during M5 (2026-11-18)

## D-044: Printing implementation
- **ESC/POS bytes** come from a small encoder in the app (`lib/printing/escpos.dart`) instead of a package, so the renderer output is exact and golden-testable. Text is ASCII-only: common accents and typographic quotes/dashes are transliterated, anything else prints as `?` (SPEC §11.3 "ASCII-safe").
- **Sizes:** "double" = double height (same 32/48 columns); "quad" = double width and height (16/24 columns). The receipt's shop name and TOTAL are double; the ticket's order number is quad and the customer name double.
- **Bluetooth:** `print_bluetooth_thermal` (Android SPP; most used and recently maintained of the options compared), wrapped in `BluetoothClassicTransport`. Android 12+ `BLUETOOTH_CONNECT`/`BLUETOOTH_SCAN` are requested at runtime via `permission_handler` (pinned to ^12: version 13 needs compileSdk 37, which the current Android Gradle plugin doesn't support). Printers are paired in Android settings and picked from the bonded list.
- **Network:** `Socket.connect(host, port default 9100, timeout 3 s)`.
- **Queue:** one job at a time (the Bluetooth plugin holds a single connection), 10 s limit for connect + write, then `failed` with a reason and a *Retry* button. Jobs are queued only after the server accepted the order, and run asynchronously; a failure never touches the order (SPEC §11.3). Jobs are stored in the `print_jobs` table (drift schema v2).
- **Language:** receipts and tickets use the device's language. A custom discount (no name, D-036) prints as "Diskon" plus its rate.
- **Times** print in the shop's time zone (`timezone` package; unknown zones fall back to Asia/Jakarta).
- **Device settings:** printers (up to 2) and the Done screen's auto-return seconds (default 5, 0 = off) are stored on the device, not on the server.
- **Reprint:** owner, manager and cashier reprint receipts and tickets from the order detail. Employees can't open order detail (D-034), so they reprint tickets from today's list; `GET /orders/today` items now include the line note for this.

---

## Decisions made during M6 (2026-11-18)

## D-045: Report details and charts
- **Charts** are plain CSS bars (`components/BarChart.vue`) instead of a chart library: the dashboard needs two simple bar charts (net sales by day and by hour), which this covers without adding a dependency.
- **Ranges** are inclusive business dates, at most 366 days, kept in the URL (`?from=&to=`). "Today" is the shop's business date (time zone and cutoff come from `/auth/me`).
- **Order-discount allocation** (§12.2): each line gets `floor(order_discount × line_net / Σ line_net)`; the remainder goes to the largest line (ties: lowest line number).
- **Categories** group by the category name stored on the order line (what was sold), not the item's current category. Items are named by their most recent sale.
- **Voids** are reported by the order's business date. **Margin %** is in basis points of net sales, half away from zero, and null when there were no sales. **Stock value** counts negative stock as zero and rounds each ingredient half-up.
- `/reports/margin` and `/reports/stock-value` need `costs.view`; the other reports need `reports.view` (both owner only today).
- `GET /orders` searches order number (exact), customer name and item name (literal text, `%` and `_` escaped), newest first, keyset-paged on `(paid_at, id)`.

---

## Decisions made during M7 (2026-11-18)

## D-046: The demo seed is a script that drives the API
**Context:** SPEC §13 names `db/seeds/demo.sql` with ~200 historical orders. Writing orders, lines, payments, COGS, stock movements and counters by hand in SQL would bypass the pricing, recipe and stock rules, and could break the money CHECKs or the stock invariant.
**Decision:** `pnpm db:seed` runs `apps/api/scripts/seed-demo.ts`, which builds the shop through the API in-process, so all ~200 orders are priced, costed and deducted by the real code. Afterwards, using the migration role, it moves the orders back over 14 days (`paid_at`, `business_date`, numbering per day, counters) and backdates the stock movements. Data is deterministic (fixed pseudo-random seed). Tax 10% and service 5% are configured but off, as §13 says. The script refuses to run if the demo owner already exists. `db/seeds/README.md` points to it.

---

## Decisions made during UAT (2026-11-18)

## D-047: Payment provider "Lainnya" with free text
**Context:** SPEC §11.1 #5 shows optional provider chips for non-cash payments, and `payments.provider` is free text (≤ 40 characters). In UAT the owner needed a provider outside the short chip list (e.g. a QRIS acquired by another bank).
**Decision:** every non-cash method shows its chips plus **Lainnya**, which opens a text field. The typed name (trimmed; empty means no provider) is sent as `provider`. The API already validates the length, and reports group by method and provider. Typed names are not saved as new chips; spelling differences show up as separate rows in the payments report.

## D-048: Unpair the device from the app (`DELETE /v1/device`)
**Context:** SPEC §5.2 only lets the owner revoke a device from the dashboard. In UAT the tester needed to move a tablet between shops, which meant revoking it on the dashboard of the old shop first. The owner will need the same when a tablet is reassigned.
**Decision:** `DELETE /v1/device` revokes the **calling** device, the same way as `POST /devices/:id/revoke` (device and all its staff sessions revoked, `device.revoke` audit entry). It needs a staff session on that device whose role has `devices.pair` (owner, manager: the roles that can pair it). A dashboard session has no device and gets 403; it never takes a device id, so it cannot reach another shop's device. In the app, *Settings → Lepas perangkat dari toko* asks for confirmation. The app refuses while an order is still waiting to be sent (it belongs to the current shop). It then clears the cached menu and print history but keeps device settings (printers, language), and returns to pairing. A dashboard revoke clears the same cache when the app notices it.

## Decisions made for deployment (2026-11-18)

## D-049: Production runs behind Cloudflare on a shared VPS
**Context:** SPEC §15 leaves TLS to a reverse proxy and deployment to `docs/DEPLOY.md`. The VPS the owner provided already runs two other stacks; one of them holds host ports 80 and 443, and the other already runs behind Cloudflare on its own port.
**Decision:**
- ZuruPOS gets its own stack (`deploy/compose.prod.yml`, project `zurupos-prod`) with its own Caddy on port 9443. Cloudflare terminates public TLS and an Origin Rule forwards to 9443.
- Caddy serves a Cloudflare origin certificate (no ACME), refuses connections that don't come from Cloudflare's ranges, and replaces `X-Forwarded-For` with the client IP from `CF-Connecting-IP`. The API runs with `TRUST_PROXY=true`, so its rate limits see real client IPs and a client can't spoof them.
- Domains: `app.zurupos.com` (dashboard) and `api.zurupos.com` (API). Being the same site, the `SameSite=Lax`, `Secure` session cookie works across them.
- Postgres is not published. `db/init/00-roles.sh` creates the same roles as in development; `ZURU_DATABASES=zuru` skips the test database.
- Backups: a `backup` service writes a nightly superuser `pg_dump` (forced RLS hides rows from every other role) and keeps 14 days; `deploy/restore.sh` checks a dump in a scratch database or replaces the live one. Off-server copies are the owner's step (DEPLOY.md).
- The cashier release APK is signed with the owner's key from `android/key.properties`; a release build without it fails instead of using the debug key.
**Consequences:** No change to the other stacks on the VPS. Cloudflare is part of the request path: it has to be set up as DEPLOY.md describes, and Bot Fight Mode must stay off for the cashier app.

## D-050: Requirements before signup opens to the public
**Context:** Signup has no email verification; neither the PRD nor SPEC asks for it. That is acceptable while `SIGNUP_ENABLED` is off in production and only switched on briefly by the operator for a known shop (D-017, DEPLOY.md). On 2026-11-19 the owner asked why signup sends no verification email.
**Decision:** `SIGNUP_ENABLED` stays off in production until all of these exist:
1. **Email verification.** Signup sends a single-use, expiring link (same token handling as `password_resets`). Until the owner verifies, the shop can't pair devices or take orders, and nothing else is emailed to that address except the verification link.
2. **No account enumeration.** Signup returns the same response whether or not the email is already registered (D-017's `CONFLICT` goes away). An existing owner gets an email instead.
3. **Abuse limits** sized for public traffic, beyond the per-IP limit of 5 per hour. For example: a CAPTCHA or Cloudflare Turnstile on the form, and a cleanup of shops that are never verified.
**Consequences:** Until then, new shops are created by the operator turning signup on for a few minutes (DEPLOY.md, "Create the pilot shop"). Each owner should check their address with *Lupa kata sandi?* after signing up. This is next-phase work; it isn't built in the MVP.

## D-051: A one-day sales summary on the tablet, owner only
**Context:** UAT round 1, finding 8 (2026-11-18): the tester asked for a simple report in the cashier app. The PRD puts reports on the owner's phone and makes them owner-only (PRD §6, `reports.view`; UAT item 12 checks that managers can't see them). On 2026-11-20 the owner chose to have a small summary on the tablet anyway.
**Decision:** The app gets a **Laporan** section, shown only to the owner role, after the owner signs in with their PIN. It shows one business day, today or yesterday: total collected, orders and average order, gross sales, discounts, net sales, service charge and tax, the amount per payment method (and provider), the top 5 items by quantity, and voids. It reads the existing owner report endpoints (`/reports/summary`, `/payments`, `/items`, `/voids`) with `from = to` = that day. No new API and no change to the permission matrix. The API still refuses every other role (403), so the tablet can't widen access. The business date is computed as in the dashboard (SPEC §12.1), from the shop's time zone and cutoff hour. Costs, COGS and margin stay off the tablet, since the counter screen is in view of staff.
**Consequences:** Managers and cashiers have no report on the tablet. A cash-drawer count per shift is still the next-phase shift feature. *Ganti pengguna* and the idle lock close the report like any other screen. Anything beyond one day is in the dashboard.

## D-052: Off-site backups to Cloudflare R2, and outside monitors
**Context:** The nightly dumps (D-049) stay on the VPS, so losing the VPS loses them too. On 2026-11-20 the owner chose Cloudflare R2 for the off-site copy; droplet backups get turned on as well. Production also had no uptime or backup monitoring.
**Decision:**
- The `backup` service image adds rclone (`deploy/backup.Dockerfile`). After each nightly dump it runs `rclone copy` to the bucket in `R2_BUCKET`. `copy` uploads every local dump the bucket doesn't have yet, so a failed upload is retried the next night. It never deletes in the bucket. An R2 lifecycle rule deletes dumps 90 days after upload. With `R2_BUCKET` empty, nothing leaves the server.
- The R2 token has *Object Read & Write* on that one bucket only. It lives in `deploy/.env.prod` like the other secrets.
- The dumps aren't encrypted by us before upload. The bucket is private and R2 encrypts at rest. Whoever can read the token can already read the live database on the same server. A second encryption key would be one more secret whose loss makes every backup useless.
- Monitoring runs off the server: UptimeRobot checks `/healthz` (which pings the database) and the dashboard. Healthchecks.io gets a ping after every good backup and a `/fail` ping after a bad one (`BACKUP_PING_URL`), so a missing or failed backup alerts by morning.
**Consequences:** A failed R2 copy keeps the local dump, marks the run as failed, and alerts. Restoring on a new server needs `deploy/.env.prod` (for the R2 settings), so it must be kept off the server, as DEPLOY.md already says. The local rehearsal uses `rclone serve s3` as a stand-in for R2.

## D-053: Error reporting with Sentry
**Context:** On 2026-11-20 the user asked for Sentry in the system. Before this, a 500 in the API or a crash on the tablet was only visible in container logs or not at all.
**Decision:**
- Sentry SDKs in the API and outbox worker (`@sentry/node`), the dashboard (`@sentry/vue`) and the cashier app (`sentry_flutter`). Each is off unless its DSN is set: `SENTRY_DSN` (API and worker), `NUXT_PUBLIC_SENTRY_DSN` (dashboard), `--dart-define=SENTRY_DSN` (app). Local dev and the tests send nothing.
- Errors only. No tracing, profiling, session replay or screenshots: replay and screenshots would record customer names and amounts.
- The API reports from one place, the 500 branch of `http/error-handler.ts`, with the request id, tenant id, method and route as tags. Sentry's automatic Fastify integration is removed, because it would also report Postgres constraint errors that the handler turns into 400/404/409, and its copy carries no request id. The worker reports a crashed batch and an email that failed for good (outbox id and kind only; the provider's error text can name the recipient, so it stays in `outbox.last_error`).
- Privacy: SDK 11's `dataCollection` is switched off for bodies, cookies, query strings, user info and headers (the API keeps only user-agent, content-type and accept-language). A `beforeSend` scrubber in the API and the dashboard removes them again in case an integration adds them, and the dashboard cuts invite tokens (in the path) and reset tokens (in the query) out of every URL and breadcrumb. Unit tests cover both scrubbers.
- The dashboard and the app drop expected API failures (4xx, and lost connections on the tablet); the API reports its own 5xx.
- The production CSP allows `connect-src https://*.sentry.io`.
- `@sentry/node` and `@sentry/vue` are pinned at 11.14.0: 11.15.0 was released the day before and is inside pnpm's minimum release age.
**Consequences:** The tenant id (an opaque UUID) goes to Sentry, a third party, so support can find the shop; nothing else that identifies a shop or person does. Turning Sentry on is a config change (DEPLOY.md, "Error reporting"). The Sentry CLI handoff (it creates the projects and DSNs) couldn't run from the build environment because sentry.io isn't on its network allowlist, so the projects are created by hand.

## D-054: Choosing the items that offer an add-on group, from the group's side
**Context:** On 2026-11-23, while setting up the pilot menu, the owner reported that attaching an add-on group (e.g. *Topping*) meant opening every item one by one. SPEC §9 only has `PUT /items/:id/modifier-groups`, which sets one item's groups.
**Decision:**
- New `PUT /v1/modifier-groups/:id/items` with `{ item_ids }`: the complete list of live items that should offer the group, saved in one transaction. Same permission as the rest of the menu (`menu.manage`: owner, manager).
- Items that gain the group get it last on their modifier sheet (D-033 order); items that keep it keep their position; unpicked items lose it. Other groups on those items are untouched.
- Unknown, archived or other shops' items and an archived group → 404, and nothing changes. An item that would go over 20 groups (the `PUT /items/:id/modifier-groups` limit) → 400 `too_many_groups`.
- The dashboard's add-ons page gets a "Pakai di menu" dialog per group: items listed by category with checkboxes, plus a tick-all per category.
**Consequences:** One extra menu route; the RLS route table covers it. The tablet picks the change up through the bootstrap's `menu_version` like any other menu edit. The order of groups within an item is still set on the item's page.

## D-055: Automatic production builds of the cashier APK, hosted on R2
**Context:** On 2026-11-23 the owner asked for the release APK to be built automatically and downloadable from zurupos.com, for production builds only. Until now it was built by hand on the owner's computer (`build_release.sh`) and installed with `adb`.
**Decision:**
- A GitHub Actions workflow (`cashier-release.yml`) runs only for a `cashier-vMAJOR.MINOR.PATCH` tag on a commit that is on `main`. Normal pushes never build a release.
- The signing keystore and passwords live as secrets in a `production` GitHub environment that needs the owner's approval. The job restores them for the build and deletes them right after.
- The version comes from the tag. The version code is `MAJOR*10000 + MINOR*100 + PATCH`, so it grows with every version without anything to store. Minor and patch are capped at 99.
- Before publishing, the workflow checks that the APK is signed with the release certificate (a fingerprint stored as an environment variable). A wrong key in the secrets would produce an APK that tablets refuse as an update.
- The workflow publishes to its own public R2 bucket on `dl.zurupos.com`, not to the VPS. That way GitHub never holds an SSH key to the server, and a release doesn't touch Caddy or the landing page. The bucket token can write only that bucket. Versioned APKs are never overwritten (the workflow refuses an existing version) and are kept for rollback. `zurupos-cashier.apk` and `latest.json` point at the newest version and are uploaded last.
- The download is public. The APK holds only the API URL and the Sentry DSN, both already public, and the app does nothing without a shop pairing.
- The landing page links to the latest APK from the footer, next to "Masuk dashboard", not as a main call to action. The app has no signup, only pairing by an existing owner or manager, and signup stays off in production (D-050), so the link is for shops that already have an account.
**Consequences:** Whoever can approve a run in the `production` environment can ship a signed update, so only the owner should be a required reviewer. If the key leaks from GitHub, the owner can't rotate it without reinstalling every tablet (Android has no key rotation for sideloaded APKs without v3 lineage). The offline copies stay the master. `latest.json` is published now so a later in-app "update available" check can use it, but that check isn't built.

## D-056: Setup checklist, empty states and help tips for new owners
**Context:** On 2026-11-24 the owner asked to help new shop owners use the dashboard without confusion. A new shop landed on Settings and then on a Home page full of zeros, with nothing saying what to do next or in what order.
**Decision:**
- Signup now lands on Home. Home shows a **Siapkan toko Anda** card with six steps: shop profile, menu, ingredients and recipes (optional), staff (optional), cashier tablet, first test order.
- Each step is ticked from the shop's real data, read from existing endpoints, never from a stored flag: address or phone set, at least one item, at least one ingredient, more than one user, at least one device that isn't revoked, at least one order in the last 365 days. This needs no migration and no new endpoint, and doesn't touch money, stock or RLS. The rules are a pure function (`utils/setup.ts`) with unit tests.
- The card disappears once the required steps are done. "Sembunyikan" hides it in that browser only (`localStorage`, per tenant). It's a convenience, so losing it only brings the card back.
- Empty lists (menu, items in a category, modifier groups, ingredients, stock, discounts, devices) explain what the page is for, with an example, and offer the first action. The devices page links the release APK (D-055) and lists the three pairing steps.
- A (?) next to terms owners may not know (day cutoff, tax, service charge, tax on service, base and purchase unit, average cost, recipe, modifier selection and min/max, staff role, discount scope) opens a short explanation. The text lives in the i18n files (`help.*`), in Bahasa and English.
**Consequences:** Home (owner-only) makes five more small requests on each load, unless the card was hidden in that browser. A shop older than a year with no recent order would see the "first order" step again, which is harmless.

## D-057: Build version, shown in the dashboard, with a reload offer after a deploy
**Context:** On 2026-11-24 the owner couldn't tell whether they were seeing the new dashboard after a deploy. A tab opened before a deploy keeps running the old build until it's reloaded, and nothing showed which version was running.
**Decision:**
- The version is the deployed commit's date (Asia/Jakarta) and short hash, e.g. `2026.11.24-debc0cb`. `deploy/prod.sh` works it out from git on every call, so nobody bumps a number by hand. It adds `-modified` if tracked files on the server differ from the commit.
- It's passed as a build argument and baked into the API and dashboard images (`ZURU_VERSION`, `NUXT_PUBLIC_APP_VERSION`). It's set at build time, not as a runtime env var: that way `prod.sh up -d` without `--build` after a pull can't show a new version on old code. Local builds are `dev`.
- The API returns it in `/healthz`. The dashboard shows it in the sidebar footer and on the login page.
- The dashboard server answers `GET /_version` (`no-store`). Each tab compares it with the version it loaded, every 5 minutes and whenever the tab becomes visible. When they differ, a toast that stays open offers **Muat ulang**. It never reloads by itself, because a form may be half filled in.
- Sentry uses the version as the release unless `SENTRY_RELEASE` is set.
**Consequences:** Every rebuild after a new commit changes the version, even a docs-only commit; that's honest, since the image was rebuilt. The cashier app keeps its own version from its release tag (D-055).

## D-058: Price: Rp 120.000 per outlet per month, including PPN, shown as Rp 4.000 per day
**Context:** On 2026-11-24 the owner set the price, after comparing Indonesian POS prices (November 2026, per outlet per month, before PPN): Majoo Starter Rp 249.000 (with ingredients and recipes), Moka Basic Rp 299.000, and Qasir Pro Rp 699.000 per year (retail-oriented, no recipes listed). The landing page needed a price section (D-003).
**Decision:**
- One plan, everything included, for **Rp 120.000 per outlet per month, PPN included**. No tiers, add-ons or per-transaction fees, and no limit on staff, PINs or cashier devices. A second outlet is a second subscription (multi-outlet isn't built anyway).
- The landing page leads with **Rp 4.000 per hari** (120.000 / 30) and always shows the monthly amount and "Sudah termasuk PPN" in the same block, so the per-day figure never hides what is billed. That keeps the BRAND.md rule against pricing gimmicks.
- A yearly plan exists but is offered privately by the owner. It isn't on the website, and its price isn't recorded here because this repository is public.
- PPN is included in the price, not added on top. With PPN at 12% on a tax base of 11/12 (11% effective), Rp 120.000 is Rp 108.108 plus Rp 11.892 PPN. This only applies if the business is registered as PKP. Without PKP, PPN can't be charged, and the page shouldn't say "termasuk PPN".
- Billing is still manual (invoice plus QRIS or bank transfer). Subscription billing stays a next-phase feature (CLAUDE.md rule 8).
**Consequences:** Changing the price means changing the landing page (including the JSON-LD offer and FAQ, D-059) and this entry together. The "termasuk PPN" text depends on the owner's PKP status.

## D-059: Landing page SEO and lead capture
**Context:** On 2026-11-24 the owner asked for an SEO review of zurupos.com aimed at getting shops to sign up. Shops arrive through WhatsApp, since public signup stays off (D-050). The page ranked for nothing useful: the title and h1 were only the tagline, and "kafe/cafe", a common search word, wasn't on the page.
**Decision:**
- The `<title>` and the h1 contain the search term: *Aplikasi Kasir Kedai Kopi, Kafe & Bakery*. The h1 wraps the eyebrow line, so the page looks the same; the tagline stays in og:title.
- "kafe" sits next to "kedai kopi" where the page lists the kinds of shops. The shop is still a *kedai* in the tagline (BRAND.md).
- A visible **Tanya jawab** section answers the questions owners ask before they chat (QRIS, price, hardware, internet, stock, more cashiers, tables, how to start). The same text goes in `FAQPage` JSON-LD; the two must change together.
- JSON-LD `Organization` and `SoftwareApplication` with the real price (`Offer`, IDR 120000). **No `aggregateRating` or reviews** until there are real ones, since made-up ratings break Google's rules and the brand rule on honesty.
- The final call to action shows three steps to get started, and its WhatsApp message is prefilled with *Jenis kedai / Jumlah kasir / Printer*. A message that starts that way came from the final button, and the hero/sticky buttons keep the short message.
- `sitemap.xml` with a pointer to it in `robots.txt`.
**Consequences:** Changing the price means changing the JSON-LD `Offer` too (D-058). The FAQ answers state product facts, so they change whenever those facts do (e.g. tables, offline).

## D-060: A free HPP calculator on the landing site
**Context:** The SEO review (D-059) found that the homepage alone can't rank for what small shop owners search before they want a POS. The owner chose a free HPP calculator (`zurupos.com/hitung-hpp/`) as the next acquisition page on 2026-11-24.
**Decision:**
- A static page under `apps/landing/hitung-hpp/`, no build step, like the rest of the landing site. The math is in `hpp-math.js` (pure functions, ES module) and the page wiring in `hpp.js`. Both are served from the site's own origin, so the CSP stays `script-src 'self'`.
- The money rules match the product: whole rupiah and quantities in thousandths as `BigInt`, shares in basis points, half-up rounding, no floating point. Each ingredient's cost is kept in thousandths of a rupiah and the HPP is rounded once, so the shown row costs can differ from the total by Rp 1. The suggested price is the lowest price that meets the target, rounded up to Rp 500. Tests: `node --test apps/landing/test/*.test.mjs`.
- Inputs are saved only in the visitor's browser (`localStorage`, best effort). Nothing is sent anywhere. The page says so.
- Below the calculator, a short guide in Bahasa (what HPP is, how to count it, what share is reasonable, why it drifts) with the same worked example the calculator starts with. The "25–35%" figure is presented as a common rule of thumb, not a rule.
- The page's pitch only claims what the product does: recipes per item, stock that follows recipes, COGS from the weighted-average purchase cost, and an HPP and margin report for the shop (not per item). Its WhatsApp message says it came from the calculator.
- The homepage links to it from the stock card and the footer; it is in `sitemap.xml`. Caddy serves its HTML, CSS and JS with `no-cache` like the homepage.
**Consequences:** If the product's price changes, this page's pitch changes too (D-058). If the margin report gains a per-item view, the pitch can say so.

## D-061: New printers don't auto-print; the printer list shows which roles do
**Context:** On 2026-11-24 the owner reported that receipts still printed after a sale with auto-print switched off. It didn't reproduce: a saved "off" setting is respected. The likely causes are a change left without tapping *Simpan*, the separate ticket switch (which started ON), or a second printer still set to auto-print.
**Decision:**
- `PrinterConfig` defaults `autoReceipt` and `autoTicket` to `false`, so a newly added printer prints only when switched on. Saved printers keep their stored values; nothing is migrated.
- Settings → printers lists each role with "(otomatis)" / "(automatic)" when that role auto-prints, so a role that is still on can be seen without opening the printer.
**Consequences:** After adding a printer, the owner has to switch on auto-print for it to print after *Complete*. The Done screen's manual print button (planned next) covers roles that don't auto-print.

## D-062: The Done screen's auto-return waits for printing
**Context:** On 2026-11-24 the owner reported that the Done screen went back to the menu before printing finished. The countdown (default 5 s) started when the screen opened, while one print job can take up to 10 s and jobs run one after another. Printing carried on in the background, but a failure after the screen closed was never seen, because *Retry* is only on the Done screen. This refines SPEC §11.1 #6.
**Decision:**
- The countdown starts only when all of this order's print jobs have printed, or right away if there are none. Until then the screen says "Kembali otomatis setelah selesai mencetak".
- If any job fails, auto-return is off for that screen, even if other jobs are still printing. The cashier leaves with *New order*. A successful *Retry* does not restart the countdown (owner's choice), and neither does any touch.
- *New order* always leaves at once. Printing carries on in the background, and *Orders today* still has reprint.
- No extra cap: each job ends within the 10 s print timeout, so the wait always ends.
**Consequences:** With a slow or failing printer the cashier sees the screen longer, or has to tap *New order*. The manual print button (next) follows the same rule: tapping it is a touch, so the countdown stays off.

## D-063: Manual print buttons on the Done screen
**Context:** With auto-print off (D-061 makes that the default for new printers), the cashier had no way to print a sale's first receipt or ticket from the Done screen. The owner asked for a manual print button on 2026-11-24.
**Decision:**
- For each role (receipt, ticket) that has a printer which doesn't auto-print it, the Done screen shows *Cetak struk* / *Cetak tiket*. With every role on auto, or no printers, there's no button.
- The button prints only on those manual printers, never on a printer that already auto-printed the role, so nothing prints twice. Same queue, timeout and rule as auto-print: printing never touches the order (SPEC §11.3).
- The button hides once its printers have a job for this order. A failure shows *Retry* like any job; extra copies come from *Orders today*.
- Tapping it counts as a touch: auto-return stays off for that screen (D-062). If the cashier doesn't tap it, the countdown returns to the menu without printing.
**Consequences:** No permission check on the button: it's the first print of the sale the cashier just made, and every role may reprint receipts anyway.

## D-061: The dashboard and API stay out of search engines
**Context:** On 2026-11-24, while setting up Google Search Console, the owner asked that `app.zurupos.com` not be exposed in search. A search for "zurupos" could otherwise show the login page or API URLs above the landing page.
**Decision:** Caddy sends `X-Robots-Tag: noindex, nofollow` on every response from the app and API domains. There is no `robots.txt` Disallow for them, because a crawler that is told not to fetch a page never sees its noindex header and can still list the bare URL.
**Consequences:** This only affects search engines. Both domains stay publicly reachable, as they must be for owners on their phones and for the cashier app; access is still controlled by login and device tokens. If either domain was already indexed, it drops out after the next crawl, or sooner with a removal request in Search Console.

## D-064: Cloudflare Turnstile on dashboard login
**Context:** On 2026-11-24 the owner asked for Cloudflare Turnstile on the dashboard login page. Login already has per-IP and per-email rate limits (D-019); Turnstile adds a bot check before a password is ever tried.
**Decision:**
- Off unless configured. The API reads `TURNSTILE_SECRET_KEY`; the dashboard reads `NUXT_PUBLIC_TURNSTILE_SITE_KEY` (`TURNSTILE_SITE_KEY` in `deploy/.env.prod`). Local dev and every API test run without it and never call Cloudflare.
- When the secret is set, `POST /v1/auth/login` requires `turnstile_token` and checks it with Cloudflare's siteverify (with the client IP) after the rate limits and before the password. A missing, rejected or uncheckable token is `400 VALIDATION` with `{ field: 'turnstile_token', problem: 'captcha_failed' }`, so the response never says whether the password was right.
- Fails closed: if siteverify can't be reached within 5 s, the login is refused and logged. Simpler and safer than letting logins through unchecked; the widget itself can't load during a Cloudflare outage anyway.
- Login only. Signup is off in production (D-017), password reset never reveals whether an account exists, and the cashier app uses device and staff tokens, not this endpoint.
- The dashboard loads the script from `challenges.cloudflare.com` only on the login page (Cloudflare requires that exact URL), keeps *Masuk* disabled until the widget passes, and resets the widget after every attempt because tokens are single-use. The app domain's CSP allows that origin for `script-src` and `frame-src`.
**Consequences:** Setting only the secret locks every owner out of the dashboard; `.env.example`, `env.prod.example` and DEPLOY.md say to set both or neither. Turning it off is emptying both keys and recreating the api, dashboard and caddy containers.

## D-065: Dashboard theme follows the brand colours
**Context:** On 2026-11-25 the owner asked for the dashboard theme to follow `docs/BRAND.md` §5. It still used Nuxt UI's default green and grey.
**Decision:**
- Two Tailwind scales in `apps/dashboard/app/assets/css/main.css`: `gula` (500 = amber `#C8873A`, 700 = amber dark `#8F5B1E`) and `kertas`, warm neutrals from Paper (100, `#F6F0E4`) to Ink (900, `#1A1A1A`). `app.config.ts` sets them as Nuxt UI's `primary` and `neutral`.
- Light mode: Paper background. `--ui-primary` is amber dark, because Nuxt UI uses primary for links, text, rings and small fills, and brand amber on paper (2.7:1) is decoration only. Muted text (`kertas-500`) keeps 4.5:1 on paper.
- Solid primary buttons are brand amber with an ink label (5.8:1) in both modes, like the landing page, via a `button` compound-variant override.
- Dark mode: Ink background, `--ui-primary` is brand amber. Light-mode overrides are scoped to `:root:not(.dark)` so they don't beat Nuxt UI's `.dark` tokens.
- Success, warning and error colours stay Nuxt UI defaults: they carry meaning, not brand.
**Consequences:** No layout or component changes. Charts use `--ui-chart-1` = primary, so the first series is amber dark (light) or amber (dark).

## D-066: User guide PDFs on the landing site
**Context:** On 2026-11-25 the owner asked for the user guide PDFs in `docs/user/` to be downloadable from the landing site. That folder also holds *ZuruPOS — Panduan Sales*, a deck for the sales team.
**Decision:**
- A static page at `zurupos.com/panduan/` lists the three guide parts (who each is for, what's inside, page count and size) with a download button each. Linked from the footer of every landing page and listed in the sitemap.
- The PDFs are hosted in the R2 downloads bucket behind `dl.zurupos.com` (the one the cashier APK uses, D-055), under `panduan/`, with URL-safe names: `zurupos-panduan-1-pengantar-persiapan.pdf`, `zurupos-panduan-2-di-kasir.pdf`, `zurupos-panduan-3-stok-laporan.pdf`. They stay out of git and off the VPS.
- The sales deck is not published: the owner chose to keep it off the public site.
**Consequences:** *(Superseded by D-093: the PDFs are now in git and a workflow uploads them.)* Uploading is manual (Cloudflare dashboard → R2 → `zurupos-downloads` → `panduan/`). When the guide changes, upload over the same names and update the page counts and sizes on the page. Cloudflare may serve the old copy until its cache expires; purge `dl.zurupos.com/panduan/*` after replacing a file.

## D-067: No cash-drawer kick
**Context:** On 2026-11-25 the owner asked to remove *Open the cash drawer after a cash receipt* from the cashier's printer settings. SPEC §11.3 and the PRD had it as an optional per-printer setting (`ESC p 0 25 250` after a receipt with a cash payment).
**Decision:** The feature is removed, not just hidden: no toggle, no `drawerKick` in `PrinterConfig`, no `drawerKick` option on `renderReceipt`, no `ESC p` in the encoder. A printer config saved before this change with `drawer_kick: true` still loads; the key is ignored and dropped on the next save, so those tablets stop opening the drawer once updated.
**Consequences:** The cashier opens the drawer by hand. SPEC §11.3, the PRD and the Indonesian user guide are updated. The published guide PDFs (D-066) still mention *Buka laci kas* until they are regenerated and re-uploaded.


## D-068: Cashier app keeps clear of the system navigation bar
**Context:** On 2026-11-25 the owner reported buttons hidden behind Android's bottom bar: *Tambah — Rp …* in the modifier sheet and *Tes cetak* in printer settings. The app targets SDK 36, so Android 15+ draws it edge to edge, under the navigation bar. Only the phone cart bar and the Done screen used `SafeArea`. Flutter's `useSafeArea` on bottom sheets skips the bottom, and lists with their own `padding:` don't add the bottom inset. A probe with a 48dp bar found the modifier Add button, the tablet Pay button, the printer form's last row and the end of the report list underneath it.
**Decision:** One `SafeArea(top: false)` around every route, in `MaterialApp.builder`, on the theme's surface colour. Pages, bottom sheets and dialogs all lay out above the navigation bar (and clear of side cutouts); the status bar stays with the app bars. No per-screen insets.
**Consequences:** The app gives up drawing behind the navigation bar, which a POS has no use for. When the keyboard is up, Flutter reports no bottom padding, so there is no extra gap above it. `test/widgets/system_insets_test.dart` simulates a 48dp bar and checks the modifier Add, tablet Pay, phone cart bar and printer Test/Save buttons.

## D-069: QR table ordering deferred until the pilot shows the need
**Context:** On 2026-11-25 the owner started scoping QR table ordering (D-013, PRD §11). A brainstorm found that in a counter-service shop the feature depends on when the customer pays, and ZuruPOS records payments but never processes them. The options were: pay at the counter before the order is made, pay with the shop's QRIS sticker from the table and have the cashier check the bank app, an open tab per table (excluded so far), or pay at pickup. The strongest customer job was "order a second round without leaving my seat", not "skip the queue". There is no evidence yet that the pilot shop has the problem.
**Decision:** Not built at this stage; ZuruPOS stays in its counter-service scope. CLAUDE.md rule 8 and SPEC §14.2 still apply. It comes back only with evidence from the pilot shop. Signs to watch: seated customers often getting up to order again, a queue at rush hour that people leave, customers asking to order from their phone. If wifi trouble shows up first, offline ordering comes before it (D-013 order).
**Consequences:** PRD §3 and §11 call it deferred. Post-pilot reporting (D-071 to D-075) is the next phase instead.

## D-070: Flat price covers every feature; the marginal-cost test
**Context:** PRD §3 already has one plan at one flat price with everything included (price in D-058). On 2026-11-25 the owner confirmed the new reports are included too, for owners and as a selling point.
**Decision:** Every feature is in the one plan. A feature that costs more for each shop or each message (WhatsApp, SMS, paid AI calls) needs a design that stays free to run, or it doesn't ship. Public wording stays at "semua fitur termasuk, satu harga"; no "gratis selamanya" or "harga tidak akan naik" promises.
**Consequences:** PRD §3 states the test. Report emails go by email only (D-072).

## D-071: Operational heatmap
**Context:** The owner wants to see order and revenue density by weekday and hour. The current hourly report (SPEC §12.2) sums over the whole range by local hour, with no weekday.
**Decision:** SPEC §12.4. Averages per trading day, not sums, so a weekday that occurs 5 times in the range doesn't look busier than one that occurs 4 times, and closed days don't lower the averages. Rows by the weekday of the business date, hours in business-day order (the cutoff hour first), so orders after midnight stay with their business day. Less than 3 weeks of data per weekday is flagged and hides the summary sentence. All maths in integers with half-up division (`div`).
**Consequences:** Milestone R1. Over a long range, a menu or opening-hours change shows up averaged with the older weeks; presets are 4, 8 and 12 weeks for that reason.

## D-072: Report emails go by email only, never through unofficial WhatsApp
**Context:** D-012 chose email over WhatsApp for alerts because of price. Owners in Indonesia read WhatsApp more than email, so the owner asked on 2026-11-25 whether WhatsApp could be sent for free.
**Decision:** Email only, for every report email. Unofficial WhatsApp Web libraries (e.g. Baileys, whatsapp-web.js) are never used: they break WhatsApp's terms and the numbers using them get banned. The only free official route seen so far is the WhatsApp Cloud API's free replies when the customer messages first (the owner sends "laporan" and gets the summary back within the 24-hour window). It still needs Meta setup and template approval, and Meta changes its pricing often. Recorded for later, not planned.
**Consequences:** Report emails reuse the outbox and worker (SPEC §10). If the owners don't open the emails, revisit with this route and the marginal-cost test (D-070).

## D-073: Menu matrix, with an incomplete-cost guard
**Context:** The owner wants a menu matrix to help shops optimise their menu. It depends on accurate cost of goods. An item without a recipe has `cogs = 0`, and an ingredient without a cost adds 0, so such items would look like the most profitable on the menu. The owner doesn't know yet whether the pilot shop has recipes for every item, and agreed to assume they don't.
**Decision:** SPEC §12.5. The classic popularity × margin matrix, per category, with margin per portion in rupiah from what was actually sold (net after discounts, allocated order discount, line COGS with modifiers). Thresholds: popular at 70% of an equal share; high margin at the weighted average, compared by cross-multiplying, no division. Items without a recipe, with an ingredient without a cost (in the recipe or in a linked modifier), or sold with zero COGS in range are never placed; they are listed under *HPP belum lengkap* with links. Below 50% cost coverage of the category's sales the matrix isn't shown. Group names are actions in Bahasa Indonesia: *Andalan*, *Naikkan harga*, *Promosikan*, *Evaluasi*. The classic names are never used (*Anjing* is an insult in Indonesian). The price-rise estimate is labelled as assuming the same number sold.
**Consequences:** Milestone R2. The guard also pushes owners to finish their cost setup, which supports the Home checklist (D-056). Cost completeness uses today's recipes and costs while the margins use the costs at the time of sale; an item whose recipe was finished mid-range is excluded until its zero-COGS sales fall out of the range.

## D-074: Daily and weekly summary emails
**Context:** The PRD's main owner request is reports away from the shop. A daily summary email was a P1 item that wasn't built before opening, and weekly reports were on the "later" list.
**Decision:** SPEC §12.6. A daily summary at 07:00 shop time for the previous business day (7:00 is after every allowed cutoff, 0–6), and a weekly one on Monday 07:30 with the heatmap insight and up to 3 menu actions. The daily email is sent every day, also when no orders were recorded (owner's choice on 2026-11-25: an email that always arrives is easier to trust, and "no sales" is itself worth knowing); the weekly one is skipped for a week without orders. To the active owner only: unlike low-stock alerts, these contain the shop's money figures, and the extra alert addresses are often staff. Each can be turned off in Settings; both on by default. A `report_email_runs` row, inserted in the same transaction as the outbox row, makes each period send at most once. Catch-up after an outage is bounded (24 h daily, 72 h weekly).
**Consequences:** Milestone R3 (D-075). The outbox worker keeps its no-tenant-access role (SPEC §3.5, D-039); the emails are rendered by the new scheduler inside the tenant transaction, like every other email.

## D-075: A fifth reviewed `auth.*` function for the report scheduler
**Status:** Proposed and **approved by the user on 2026-11-25**. It changes the list of RLS exceptions in SPEC §3.4 when R3 ships.
**Context:** A scheduled email has no session or device token, but SPEC §3.3 says a tenant id comes only from one, and RLS hides the `tenants` table without a tenant context. The scheduler has to find which shops are due without being able to see any shop.
**Decision:**
- `auth.report_schedule()`: `SECURITY DEFINER`, owned by `zuru_owner`, `search_path = pg_catalog, public, pg_temp`, `STABLE`, no arguments. Returns only `tenant_id, timezone, business_day_cutoff_hour, daily_summary_enabled, weekly_summary_enabled` for tenants with an active owner and at least one email enabled. No names, emails or money. `EXECUTE` to `zuru_app` only. The `tenants` table gets an `auth_definer_lookup` select policy for `zuru_owner`, like the other looked-up tables.
- The scheduler uses each returned `tenant_id` only to open `withTenant`; everything it reads and writes after that is under normal RLS. The tenant id comes from the database, never from a request, so the reason behind §3.3 (no client-supplied tenant ids) still holds.
- Tests in the same commit: §3.6 #5 expects exactly these five functions; a new DB-level test checks the function returns no other columns and that `zuru_worker` can't execute it; the scheduler integration tests check that a shop's email contains only that shop's data.
**Alternatives rejected:** letting the worker read tenant tables (breaks the worker's no-tenant-access role); a system table copying each shop's schedule outside RLS (duplicates tenant settings and must be kept in sync); building the email when the owner opens the dashboard (not "sent to the owner").
**Consequences:** Built in R3, with its tests in the same commit. R1 and R2 don't depend on it.

## D-076: Suggested price rises are capped at about 10 %
**Context:** On 2026-11-25, checking the first weekly summary email on the demo shop, the menu advice read "Air Mineral (Non-Kopi): … Jika harga naik Rp 9.000". SPEC §12.5 suggested closing the whole gap to the category's average margin per portion, which for a cheap item next to expensive ones means nearly tripling its price. Owners may act on that advice, in the dashboard (*Evaluasi menu*, deployed in R2) and in the weekly email.
**Decision:** The suggested rise for *Naikkan harga* items is the gap rounded up to Rp 1.000, but at most 10 % of the item's actual net selling price per portion (net sales after discounts ÷ portions), also rounded up to Rp 1.000, and never under Rp 1.000. The 30-day estimate uses the capped amount. The item stays in *Naikkan harga*; only the size of the suggestion changes.
**Consequences:** SPEC §12.5 and the user guide say so. A Rp 8.000 item gets at most Rp 1.000; a Rp 25.000 item at most Rp 3.000. The estimate still assumes the same number sold, as labelled.


## D-077: Heatmap cells show short net-sales amounts
**Context:** On 2026-11-26 the owner saw *Penjualan bersih* on **Jam ramai** as having no data while *Jumlah pesanan* had it, and wondered whether items without ingredients were the cause. They weren't: net sales comes from paid orders (`orders.net_sales`) and needs no recipe. The page printed the average in each cell for orders only; net-sales cells were shaded with no text, and the amount showed only after tapping a cell, so the grid read as empty.
**Decision:** Net-sales cells show the average in short form via `formatIdrShort` in `apps/dashboard/app/utils/money.ts`, next to `formatIdr` so money formatting stays in one module: below Rp 1.000 as is, then one decimal below 10 of a unit and whole units from 10 up (`4,5rb`, `45rb`, `1,2jt`, `12jt`; `k`/`M` in English), integers only, half-up. A line under the legend explains it (`45rb = Rp 45.000`). Tapping a cell still shows the full `formatIdr` amount. No hint about recipes or ingredients, since they don't affect this report.
**Consequences:** `formatIdrShort` is for cramped display only; totals people check or copy keep `formatIdr`. SPEC §12.4 and the Indonesian user guide are updated; the published guide PDFs (D-066) still describe the old cells until regenerated.

## D-078: Online menu with a mini shop profile (2026-11-27)
**Context:** On 2026-11-27 the owner asked for an online menu shown through a QR code, to help shops be seen online: people can look at the menu without going to the shop. The pilot shop owner will put the link in their Instagram bio. A brainstorm separated this from QR table ordering (D-069): nothing is ordered, so the payment-timing question that blocked QR ordering doesn't come up, and CLAUDE.md rule 8 doesn't apply.
**Decision:** PRD F18–F19, SPEC §12.7, milestones O1–O3. A public, read-only page per shop at `menu.zurupos.com/<slug>`, off until the owner publishes it. Its edge is that it comes from the POS data, so prices, new items and sold-out (*Habis*) are always current, with no work for the owner. It is a **template with slots, not a website builder**: the owner fills in facts about the shop, ZuruPOS makes the design decisions. Fixed section order: cover → logo, name, description → today's hours → address, map, WhatsApp, Instagram → *Rekomendasi* → menu by category → gallery → footer. Base prices (without tax, the same `items.price` the POS uses), no modifiers. Weekly opening hours only; the page shows "Hari ini 07.00–22.00", never a live "Buka sekarang", because without one-off closures a live "open" label would sometimes be wrong. Included in the flat price, with a "Menu oleh ZuruPOS" footer linking to the landing page.
**Not now (parked):** GoFood, GrabFood and TikTok links; one-off closures and a live open/closed label; custom domains; more templates; a sitemap of all shop menus; suggesting recommended items from the menu matrix (§12.5); an "I'd like to order from here" tap to measure QR-ordering demand.
**Consequences:** A new public surface: an SSR app `apps/menu`, public API routes, image storage (D-079), a sixth `auth.*` function (D-081). Marginal-cost test (D-070): storage is a few MB per shop on R2 with free egress, the page runs on the existing server; it passes.

## D-079: Photos for the online menu only, stored as WebP on R2 (2026-11-27)
**Context:** PRD §5 listed item photos as a non-goal. A text-only online menu looks thin next to a delivery-app listing, so the owner wants photos, but only on the online menu, not in the cashier app.
**Decision:** The non-goal now reads "item photos in the cashier app or on receipts". Photos: one optional photo per item, a logo, one cover and a simple gallery of up to 6 photos (no captions, ordered by upload, delete only). Uploads are JPEG, PNG or WebP, at most **2 MB**, checked by decoding the image on the server (not by the declared type). The API (with `sharp`) rotates by EXIF orientation, strips all metadata (phone photos carry GPS), and stores WebP variants under random keys that never contain a tenant id or item id. Storage is behind a `MediaStore` interface: Cloudflare R2 (S3 API, a bucket separate from backups, public through `media.zurupos.com`) in production, a local folder served by the API in development and tests. Keys are immutable and cached for a year; replacing a photo writes a new key and deletes the old object after the transaction commits. Photos never appear in `/device/bootstrap`, the drift database or receipts.
**Why the dashboard shrinks photos first:** phone photos are often 3–6 MB, so a bare 2 MB limit would reject most of them. The dashboard downsizes to at most 2000 px on the long side (JPEG, quality 0.85) in the browser before uploading, so a normal photo fits; the server's 2 MB limit and decode check still apply to every upload.
**Consequences:** The pages must look right with no photos, some or all of them (§12.7). An orphan object left by a failed delete costs almost nothing; a cleanup job can come later. Moderation is by the shop owner only; abuse handling is parked.

## D-080: Menu address `menu.zurupos.com/<slug>`, slugs kept forever (2026-11-27)
**Context:** The owner chose a readable path on one subdomain over wildcard subdomains (`<shop>.zurupos.com`, which need wildcard certificates and host routing) and over per-table unguessable tokens (SPEC §14.2 #5, made for ordering, where the link must not be guessable). A public menu is meant to be found, so a readable slug is right.
**Decision:** Slugs are lowercase `a-z`, `0-9` and single hyphens, 3–40 characters, not starting or ending with a hyphen, unique across all shops, and not on a reserved list (`admin`, `api`, `app`, `menu`, `www`, `zurupos`, `help`, `login`, `static`, `media`, …, kept in one file in the API). Every slug a shop has used stays reserved for that shop: an old slug answers with a permanent redirect to the current one, so printed QR codes and links already shared keep working. The QR code encodes `https://menu.zurupos.com/<slug>?s=qr` and is drawn in the dashboard (PNG download and a printable A6 card), never on the server. The suggested slug comes from the shop name; obvious brand squatting is handled by hand when seen.
**Consequences:** One DNS record and one Caddy site block for `menu.`, one for `media.` (R2 custom domain). Done at deploy time, by the user.

## D-081: A sixth reviewed `auth.*` function for the public menu (2026-11-27)
**Status:** Proposed and **approved by the user on 2026-11-27**. It changes the list of RLS exceptions in SPEC §3.4 when O2 ships.
**Context:** A public menu request has no session or device token, but SPEC §3.3 says a tenant id comes only from one, and RLS hides every shop without a tenant context. The API must find the shop behind a slug without being able to see any shop.
**Decision:**
- `auth.find_public_menu(slug citext)`: `SECURITY DEFINER`, owned by `zuru_owner`, `search_path = pg_catalog, public, pg_temp`, `STABLE`. Returns only `tenant_id, current_slug` (the shop's primary slug), and only when the slug belongs to a shop whose menu is published and that has an active owner; otherwise no row. Its `auth_definer_lookup` policies are SELECT-only for `zuru_owner` on `menu_slugs`, `menu_profiles` and `users`.
- The API uses the returned `tenant_id` only to open `withTenant` in a **read-only** transaction (`set transaction read only`) for the page data, and in a separate small write transaction for the view count (D-083). Everything after the lookup runs under normal RLS. The tenant id comes from the database, never from the request, so the reason behind §3.3 still holds.
- Public routes read through their own `queries.ts` that select only public columns, and their TypeBox response schemas list every field (`additionalProperties: false`), so a cost, stock or staff field can't leak through a shared query later.
- Tests in the same commit: §3.6 #5 expects exactly these six functions; a DB-level test checks the function returns no other columns, returns nothing for an unpublished menu or a shop without an active owner, and that `zuru_worker` can't execute it; API tests check a public page holds only that shop's published data and that hidden, inactive and archived items never appear.
**Alternatives rejected:** a definer function that returns the whole menu (needs definer read policies on most menu tables, a much larger exception); a copy of each published menu in a system table outside RLS (duplicates menu data and must be kept in sync, which breaks the always-current promise).
**Consequences:** Built in O2 with its tests. O1 doesn't depend on it.

## D-082: Templates are styles of one layout; any brand colour, contrast fixed by us (2026-11-27)
**Context:** The owner wants a free colour picker and 4–5 templates. Each template has to work with no photos, some or all, long names, 5 or 80 items, any colour and a missing logo or cover, so every template adds a lot of testing.
**Decision:** A template is a set of style tokens (type, card shape, photo treatment, spacing) on the one fixed layout of D-078, never a different structure, so switching template can't lose content and a new template is mostly CSS. Launch with three: **Foto** (photo-led cards in a grid), **Papan** (a clean text list like a chalkboard menu, good without photos) and **Hangat** (soft, rounded, warm). The 4th and 5th come once we see which ones owners pick. The owner picks any colour (`#RRGGBB`); a pure function derives the rest: text on accent buttons is white or near-black, whichever has the higher WCAG contrast, and where the colour is used for text or links on the page background it is darkened in OKLCH lightness until it reaches 4.5:1. The dashboard shows a live preview. No custom CSS, fonts, sections or pages.
**Consequences:** The page components, the templates and the colour function (`accent.ts`, unit-tested with pale yellow, pure white, black and mid grey) live in a shared package `packages/menu-ui`, used by the public app and by the dashboard's live preview, so the preview is the real page and not a copy. No dark mode for public pages in v1; each template sets its own background.

## D-083: Menu views counted by a beacon, no cookies (2026-11-27)
**Context:** The owner wants to see how often their menu is opened, which also gives a reason to keep the link in the Instagram bio and evidence for D-069. Counting on page requests would count WhatsApp, Instagram, Facebook and Google link-preview crawlers, which fetch every shared link, and caching would hide real views.
**Decision:** The page sends one `navigator.sendBeacon` after it loads; crawlers that don't run JavaScript never send it. The API also drops known bot user agents and counts a given IP + user agent + slug at most once per 30 minutes (an in-memory window, never stored). Counts go into `menu_views_daily` per business date and source (`qr` when the URL has `?s=qr`, else `link`). No cookies, no local storage, no IP addresses or user agents stored, so no consent banner is needed. The dashboard shows today, the last 7 days against the 7 before, a 30-day daily chart and the QR / link split; the weekly summary email (§12.6) gets one line when the menu is published.
**Consequences:** The numbers are approximate ("kali dibuka", not unique visitors) and the UI says so. Restarting the API resets the 30-minute window, which can count a few views twice; acceptable.

## D-084: Online menu tables: DELETE grants, no definer policies yet (O1, 2026-11-27)
**Context:** SPEC §4.1 adds six tenant tables for the online menu. D-015 keeps DELETE to a short list, and SPEC §3.4 names `auth_definer_lookup` policies on `menu_slugs`, `menu_profiles` and `users` for `auth.find_public_menu`, which ships in O2.
**Decision:** `zuru_app` gets SELECT, INSERT, UPDATE on all six, and DELETE only on `media` (the row of a replaced or removed photo), `menu_hours` (`PUT /online-menu/hours` replaces the week) and `menu_gallery` (delete a photo). `menu_slugs` is never deleted (D-080), `menu_profiles` and `menu_views_daily` neither. The `auth_definer_lookup` policies for the public menu are **not** added in O1; they come with the function and its tests in O2, so until then the only extra policies are the existing D-024/D-075 ones. Every row except the profile, slug, hours and view counts has `unique (tenant_id, id)`; tables keyed by tenant (`menu_profiles`, `menu_hours`, `menu_views_daily`) or by slug have no `id`. `created_at`/`updated_at` with the trigger on all six (SPEC §4 conventions), although §4.1 lists only `created_at` for some.
**Consequences:** The grants test and the isolation suite list the new tables; a test checks that a photo, logo, cover or gallery row can't reference another shop's media, and that another shop's slug fails the insert without being visible.

## D-085: Online-menu item changes don't change `menu_version` (O1, 2026-11-27)
**Context:** SPEC §12.7 says changing `show_online`, `is_recommended` or the photo bumps the item's `updated_at`, "so devices refetch bootstrap once". That assumed §9's max-`updated_at` version; D-040 replaced it with a hash of the bootstrap payload.
**Decision:** Keep D-040. The bootstrap payload has none of these fields (D-079), so its hash and `menu_version` stay the same and devices don't refetch at all, which is the point of the spec sentence (no photo data reaches the app) at no cost. The item's `updated_at` still moves through the trigger, for delta sync later (§14.1 #5). The spec is followed in spirit; the "refetch once" is dropped.
**Consequences:** A test checks that each of the four changes moves `updated_at`, leaves `menu_version` alone and still answers `304` for `?since=`.

## D-086: Online menu API details settled while building O1 (2026-11-27)
**Context:** SPEC §12.7 leaves some API details open.
**Decision:**
- **Permissions:** two entries in the PRD §6 table: `online_menu.items` (owner, manager: item photo; `show_online` and `is_recommended` go through `PATCH /items/:id`, which already needs `menu.manage`, the same two roles) and `online_menu.manage` (owner: everything under `/online-menu`). Like the other owner routes, the owner may also call them from a paired device.
- **Slug:** `PATCH /online-menu` can change the slug but not clear it (`null` → 400), because once a shop has links and printed QR codes they must keep working (D-080). The schema accepts lowercase only; the dashboard lowercases what the owner types. Reserved → `400 VALIDATION` with `reason: 'slug_reserved'`; another shop's slug, current or old, → `409` `slug_taken`, and the whole PATCH is rolled back.
- **Publish:** without a current slug → `409 CONFLICT`, `reason: 'slug_required'`. Publishing an already published menu, or unpublishing an unpublished one, changes nothing and writes no audit entry. Unpublishing clears `published_at`, so it always means "published since".
- **Hours:** the body is `{ hours: [{ weekday, opens, closes }] }`, like the other replace-a-set routes (`{ lines }`, `{ effects }`). Duplicate weekdays and `opens = closes` → `400` with a reason.
- **Errors:** online-menu errors carry `details.reason` (and `field` where there is one), as §12.7 does for `slug_taken`; the dashboard's error toast reads `reason` as well as `problem`.
- **Maps link:** `www.google.com/maps` is accepted along with the four hosts in §4.1 (Google's own share links use it). No other country domains.
- **Uploads:** 2 MB is 2 MiB (2,097,152 bytes), checked on the file part (`@fastify/multipart` limits: one file part named `file`, no other fields). The bytes must start like a JPEG, PNG or WebP before sharp sees them, so other formats (SVG, GIF, HEIC …) never reach a decoder. Over 40 MP → `400` `too_many_pixels`. The upload routes have no body schema in the OpenAPI document; the dashboard sends `FormData` with plain `fetch`.
- **Responses:** every `/online-menu` write returns the same payload as `GET /online-menu`, which also carries the shop name and address (read-only, from Settings), `qr_url` (`public_url` + `?s=qr`) and the limits. `PUT/DELETE /items/:id/photo` return the item. `GET/PATCH /items` include `show_online`, `is_recommended` and `photo`; `PATCH /items/:id/availability`, which the cashier app calls, keeps its old fields only, so photos never reach the app.
- **Locks:** the recommended limit takes the `menu_profiles` lock before the item row lock; the photo routes lock only the item row. No path takes them the other way round.
- **Audit:** profile fields, hours, logo, cover and gallery changes are `settings.change` with `entity_type = 'menu_profile'`; publish, unpublish and slug have their own actions. Item photo changes aren't audited (not in the §4.1 list).
- **Storage:** the S3 driver uses `aws4fetch` (small, SigV4, path-style, region `auto` for R2) instead of the AWS SDK. Locally the API serves `MEDIA_LOCAL_DIR` under `/media/m/<file>` with `Cross-Origin-Resource-Policy: cross-origin`, hidden from OpenAPI (random keys, no tenant data). The dashboard CSP's `img-src` gets `MEDIA_PUBLIC_BASE_URL`.
**Consequences:** Tests cover each rule; the RLS route sweep covers the new routes, uploads included (sent as real multipart).

## D-087: Online menu dashboard choices (O1, 2026-11-27)
**Context:** SPEC §12.7 describes the `/online-menu` page and the item card but not every interaction.
**Decision:**
- **Downsizing:** every photo is decoded in the browser and, when it is over 2000 px or 2 MB or not PNG/WebP, redrawn at ≤ 2000 px as JPEG 0.85 on a white background. A small PNG or WebP (a logo, typically) is sent as it is, so its transparency survives; the server converts it to WebP with alpha. If the browser can't decode a file, it's sent unchanged and the server's answer (`not_an_image`) is shown.
- **Saving:** the address, *Tampilan*, *Profil* and *Jam buka* each have their own save button; the publish switch and the item card's switches save at once, like the sold-out toggle. Changing the address shows that the old one keeps working.
- **Recommended count on the item page:** counted from `GET /items`, because a manager may edit items but `GET /online-menu` is owner-only. When five are recommended, the switch is off-limits for other items and says why; the API's `409` is the real guard.
- **QR:** a 1024 px PNG with a 4-module quiet zone, named `menu-<slug>-qr.png`. The A6 card is a page of its own (`/online-menu/card`) that sets `@page { size: A6 }` only while it is open and is printed or saved as PDF from the browser's print dialog: shop name, logo when there is one, *Pindai untuk melihat menu dan harga*, the QR, the address and *Menu oleh ZuruPOS*.
- **Hours form:** seven rows, each with a switch; a *Samakan semua hari* button on Monday copies its hours to every day. The note explains that a closing time earlier than the opening time means after midnight.
- **Navigation:** *Menu online* in the sidebar for `online_menu.manage` (the owner), after *Diskon*. The Home setup checklist is unchanged (§12.7).
**Consequences:** E2E `online-menu.spec.ts` covers the page at 375 px, the 3000 × 2000 photo going through the browser shrink, the QR file and the A6 card.

## D-088: The menu app sets its own CSP, with a nonce per page (O2, 2026-11-27)
**Context:** SPEC §15 wants `menu.zurupos.com` to allow scripts only from itself, images only from itself and `MEDIA_PUBLIC_BASE_URL`, and no third parties. A server-rendered Nuxt page has two inline scripts (the runtime config and an import map), so `script-src 'self'` alone breaks hydration, and a static header in Caddy can't carry a per-request value.
**Decision:** A Nitro plugin (`apps/menu/server/plugins/security.ts`) adds a fresh random nonce to every `<script>` and sends `script-src 'self' 'nonce-…'`, `img-src 'self' data: <media base>/`, `style-src 'self' 'unsafe-inline'` (style attributes carry the template tokens and the shop's colour), `connect-src 'self'`, `form-action 'none'`, `frame-ancestors 'none'`, plus `nosniff`, a referrer policy and a permissions policy. Caddy sets only HSTS for `menu.`: a second CSP header from Caddy would be enforced too and block the nonce'd scripts. No `X-Robots-Tag` (the page is meant to be found). The 404 and error pages are `noindex` by meta tag.
**Consequences:** The e2e fails on any console error, so a CSP violation fails the build. The dashboard CSP's media source now ends in `/`, since a CSP source with a path and no trailing slash matches that exact path only.

## D-089: menu-ui uses its own plain CSS, not Tailwind (O2, 2026-11-27)
**Context:** SPEC §2 lists Tailwind for `apps/menu`. The same components also render inside the dashboard, which has Tailwind's preflight, Nuxt UI and a dark mode.
**Decision:** `packages/menu-ui` styles everything with one stylesheet under the `.zm` root class, with its own small reset and CSS custom properties for the template tokens (`templates.ts`) and the accent colours (`accent.ts`). `apps/menu` has no Tailwind and no Nuxt UI, which also keeps the page at about 81 KB compressed (budget 150 KB). Server code imports types from `@zurupos/menu-ui/types`, so it never loads the components. The page text is a small id/en dictionary in the package, not `@nuxtjs/i18n`.
**Consequences:** The preview in the dashboard is the real page, and looks the same in light and dark dashboard themes. A fourth template is a block of tokens and CSS under `.zm--<name>`.

## D-090: Public menu read details (O2, 2026-11-27)
**Context:** SPEC §12.7 leaves some details open.
**Decision:**
- A malformed slug is `404 NOT_FOUND`, like an unknown one (not `400`), so the route reveals nothing about the rules. The lookup is case-insensitive (citext); a slug in other letter case, like an old slug, answers `moved` with the current one, so there is one canonical address.
- The API sends `Cache-Control: no-store`; the menu app keeps its own 15 s copy per slug (Nitro cached function, memory), including "not found", so publishing and unpublishing both show within about 15 s. API errors are not cached.
- The SSR app passes the visitor's IP (from Caddy's `X-Forwarded-For`) on to the API, so the 120/min limit counts visitors, not the menu server.
- `menu_version` is a hash of the payload, like bootstrap (D-040).
- `recommended` lists only items that are listed online; categories without a listed item are left out; the reads assert the transaction is read only before running.
- The page data comes through an internal route `/_data/menu/:slug` on the menu app; it returns only the public payload, so being reachable from outside reveals nothing more than the page. Locally the app also proxies `/v1/public/*` to the API with a server route (runtime-configured target) instead of a build-time `routeRules` proxy; in production Caddy routes those before they reach the app.
- `GET /online-menu/preview` (owner) takes unsaved `template` and `accent_color`, saves nothing, and is rendered in the dashboard's locale.
**Consequences:** Covered by `test/public-menu/read.test.ts`, the pool test and `e2e/public-menu.spec.ts`.

## D-091: E2E specs run one file at a time in CI (2026-11-27)
**Context:** Signup is limited to 5 per IP per hour (D-019). With O1 and O2 the e2e suite signs up 6 shops, so one run of the whole suite gets `429`.
**Decision:** Keep the limit. `apps/dashboard/e2e/run-each.sh` (`pnpm --filter @zurupos/dashboard test:e2e:each`) restarts the API before each spec file, which resets the in-memory limiter, and CI uses it. The O1 sidebar check now reuses the O1 shop instead of signing up its own.
**Consequences:** E2E in CI takes a little longer; a spec that needs a second shop should share one within its file.

## D-092: The view beacon skips the dashboard CSRF check (O3, 2026-11-27)
**Context:** Every state-changing request must carry `X-Requested-With: zuru` and, if sent, the dashboard's `Origin` (§5.1). `navigator.sendBeacon` can't set headers and comes from the menu domain, so the view beacon (§12.7) would always be refused.
**Decision:** A route may set `config.csrf = false` only together with `auth: 'none'` (checked in the auth plugin). Only `POST /v1/public/menus/:slug/views` does: it takes no cookies or tokens, reads nothing back and can only add 1 to a counter, which is already guarded by the bot list, the 30-minute window and 30/min per IP. It accepts the beacon's `text/plain` JSON (or `application/json`), at most 1 KB; an unreadable or unknown `source` counts as `link`. It always answers 204, also when rate-limited or when the count fails (logged at warn). Other choices made while building O3:
- An empty user agent and `HeadlessChrome` count as bots, besides the §12.7 list (plus LinkedIn, Apple and Facebook catalogue crawlers).
- The 30-minute window keys on IP + user agent + the shop's **current** slug, so the same phone on an old and a new address counts once. Keys are SHA-256 hashes, so no IP is kept as text even in memory; over 100 000 entries the oldest go first.
- After counting a QR view the page removes `?s=qr` from the address bar, so a link copied from the page later counts as `link`.
- The weekly email's line ("Menu online dibuka ±37 kali (21 lewat QR, 16 lewat link)") appears whenever the menu is published when the email is built, also with 0 views; the *Dilihat* card appears once the menu has an address.
**Consequences:** Tests: `test/public-menu/views.test.ts` (bots, window, QR source, cutoff 2 at 01:30, unpublished, old slug, rate limit, body size, owner counts, weekly line) and `e2e/public-menu.spec.ts` (beacon from a phone counts once, a QR scan counts as `qr`, the dashboard and preview send none).

## D-093: Guide PDFs are tracked in git and published by a workflow (2026-11-28)
**Context:** D-066 kept the user guide PDFs out of git and had the owner upload them by hand to R2 and purge the Cloudflare cache after each change. On 2026-11-28 the owner asked for them to be published to R2 automatically by GitHub Actions.
**Decision:**
- The three guide PDFs in `docs/user/` (`zurupos-panduan-*.pdf`) are tracked in git; everything else in that folder (the sales deck) stays ignored. The repository is public, and so are the PDFs.
- `.github/workflows/guide-publish.yml` runs on a push to main that changes one of them, or by hand. It first checks that `zurupos.com/panduan/` shows each PDF's page count and size (`apps/landing/scripts/guide-meta.mjs --check`), then uploads all three to `zurupos-downloads/panduan/` over the same names and checks that R2 has the same sizes.
- Uploads carry `Cache-Control: public, max-age=300`, so Cloudflare serves a new copy within 5 minutes and no purge is needed. No Cloudflare API token is added.
- It uses the R2 secrets of the `production` environment (the cashier release's, D-055), so that environment allows the `main` branch as well as `cashier-v*` tags.
- `node apps/landing/scripts/guide-meta.mjs` rewrites the page counts and sizes on the download page from the PDFs; CI's `landing` job fails if they don't match.
**Consequences:** Each regeneration adds a few MB to the git history; acceptable at a few updates a month. The PDFs still come from the Claude Doc *Panduan Pengguna ZuruPOS* (exported by the agent), so the steps are: update the doc → export → copy into `docs/user/` → run `guide-meta.mjs` → commit and push. The download page itself still goes live with a `git pull` on the server (DEPLOY.md §6), so for a few minutes the page can describe the new PDFs while the old ones are served, or the other way round.

## D-094: Privacy policy, terms of service and a 404 page on the landing site (2026-12-02)
**Context:** On 2026-11-30 the owner asked for a privacy policy page, a terms of service page and any other missing pages on the landing site. It had neither, and Caddy answered unknown paths with an empty 404.
**Decision:**
- `zurupos.com/kebijakan-privasi/` and `zurupos.com/syarat-ketentuan/`, static pages in Bahasa (agreements with Indonesian parties are in Bahasa, UU 24/2009), written against UU PDP (UU 27/2022). They describe only what the product does today: the data kept, the providers that process it (DigitalOcean, Cloudflare with R2, Turnstile and Web Analytics, Resend, Sentry, WhatsApp), retention, no cookies on the landing site or the online menu (D-083), and the HPP calculator's `localStorage` (D-060).
- Roles under UU PDP: ZuruPOS is the controller for owner and manager accounts and billing. For what a shop records (staff, customer names, order notes) the shop is the controller and ZuruPOS the processor.
- Commitments the pages make, which operations now has to keep: a shop's data is deleted from the live database within 30 days after its subscription ends (backups expire on their own: 14 days on the server, 90 days in R2, D-049, D-052); a copy of a shop's data on request; requests answered within 3 × 24 hours; breach notice within 3 × 24 hours; 14 days' email notice before a material change to either page; 30 days before a price change.
- Billing terms, not set anywhere before and chosen here as the simplest workable option (the owner should confirm them): monthly in advance; access paused 14 days after the due date with data kept; the subscription ends 60 days after the due date; no prorated refund when a shop quits mid-period; the unused period refunded if we end the service. Liability is capped at 3 months of fees and excludes intent and gross negligence.
- `404.html`, served by Caddy for unknown landing paths (`handle_errors 404`), with links back and `noindex`. The landing security headers moved into a `(landing_headers)` snippet imported by the site and by the error handler, so the 404 response carries the same CSP.
- Every landing page's footer links both pages; the copyright line moved under the links so six links fit on one row on desktop. Both are in `sitemap.xml` and served `no-cache`. `apps/landing/test/pages.test.mjs` checks that every page is in the sitemap with a matching canonical URL, is served `no-cache` with its CSS and JS, and links both legal pages.

**Open before relying on these pages:**
- The pages name the operator only as "ZuruPOS". Add the legal entity (PT, CV or the owner's own name), its address and a contact email when they exist. WhatsApp is the only contact today.
- Not reviewed by a lawyer.
- "Sudah termasuk PPN" depends on PKP status (D-058).
- The dashboard and the cashier app don't link the pages yet. When public signup opens (D-050), the form should link both and record acceptance.

**Consequences:** Collecting new data, adding a provider or changing retention means updating the privacy page in the same commit. A price or billing change updates the terms together with the homepage (D-058).

## D-095: Keep the name ZuruPOS; BeresPOS is the fallback (2026-12-02)
**Context:** On 2026-12-01/02 the owner considered renaming the product before registering the company. BeresPOS was the favourite alternative ("beres" = done, sorted; understood at once, not tied to coffee shops). The owner bought `berespos.com`. PDKI shows many "Beres" marks in other classes, so the bare word is weak as a trademark. "Zuru" is distinctive, already carries the *juru* story on the landing page, and the product is built and deployed under it.
**Decision:** Keep ZuruPOS for now. BeresPOS (`berespos.com`) is the alternative if a rename happens. Before filing a trademark: check "zuru" in PDKI (classes 9, 42 and 35) and test the name with shop owners (do they remember and find it a day later, or type "jurupos"?). Consider buying `jurupos.com` and redirecting it.

**If the rename happens:** change what customers see, keep internal names.
- Change: logo and icons (`docs/brand/`, launcher icons, favicons, landing `img/`), the landing's name story and SEO, dashboard and cashier i18n `appName`, the `'ZuruPOS'` fallback in `apps/cashier/lib/state/printing.dart`, `android:label`, email sender (`EMAIL_FROM`) and templates, user guides and their PDFs, README and doc titles.
- Cashier app ID: `io.yauri.zurupos.zurupos_cashier` → a new ID (e.g. `com.berespos.kasir`) only while no shop depends on the installed app; Android treats it as a new app. The release keystore can stay.
- Infrastructure: Cloudflare zone, DNS (`@ www app api menu`), origin certificate, origin rule, R2 custom domains (`media.`, `dl.`), Turnstile hostname, Resend domain verification, `.env.prod` domain variables, the APK name and download URL, monitors. Keep `zurupos.com` with 301 redirects for at least a year (printed menu QR codes point to `menu.zurupos.com`).
- Keep: Postgres roles and database names (`zuru_*`, `zuru`), the `zuru_session` cookie, `@zurupos/*` package names, `ZURU_API_URL`, R2 bucket names, applied migrations. Renaming them risks the RLS setup and logs everyone out for no visible gain.
**Consequences:** No code changes now. `berespos.com` is held as a backup.

## D-096: Owners pick the page background, text colour and a load animation (2026-12-05)
**Context:** The owner asked for more say over the online menu's look: background colour, text colour and an animation when the page opens. D-082 limited customisation to a template and one brand colour ("no custom CSS, fonts, sections or pages") so any choice stays readable and the page stays fast.
**Decision:** Extend D-082 with three fields on `menu_profiles`, still no custom CSS:
- `background_color` and `text_color` (`#rrggbb` or null = the template's own). Any pair is accepted and stored as picked; the page keeps it readable, as D-082 does for the accent: `palette()` (menu-ui `templates.ts`) moves text in OKLCH lightness until it has 4.5:1 against the background and the card surface, gives a dark background without a text colour light text (`#f7f5f2`), derives secondary text (as close to the background as stays at 4.5:1), lines and cards from the pair, keeps *Papan* flat, and sets `color-scheme: dark` on dark backgrounds. `accent_text` now moves lighter on a dark background instead of darker (unchanged on light ones, so existing pages look the same). The dashboard shows the colour actually used when a pick was moved. Rejecting unreadable pairs instead was simpler but would make owners guess.
- `load_animation`: `none` (default, so published pages don't change), `fade`, `rise`, `cascade`. CSS keyframes on opacity and `translate` only, gated by `prefers-reduced-motion: no-preference` (no animation at all otherwise), `animation-fill-mode: backwards` so nothing stays hidden or transformed afterwards (the sticky tabs keep working). Delays come from `--zm-i` (block order) and `--zm-j` (item order) set in the server render, capped so everything has arrived by about 1.2 s; no JavaScript, so it also works before hydration. The cover and header never animate: the first screen and the LCP element show at once, and crawlers see the same content.
- Preview: the dashboard applies the unsaved look to the preview payload itself (no refetch while dragging a colour); a new animation choice or *Putar ulang* remounts the page so it plays. `GET /online-menu/preview` keeps its `template`/`accent_color` query for compatibility.
- Changes are `settings.change` audit entries like the other profile fields.
**Consequences:** Migration `20261205100000_menu_look`; the public payload gains the three fields (schema still `additionalProperties: false`). `test/palette.test.ts` checks text, secondary text and accent text against background and surface for 223 backgrounds × 7 text choices × 3 templates. A fourth template still only needs tokens and CSS.

## D-097: Online menu SEO and AI-agent access (2026-12-05)
**Context:** The owner wants the menu pages to be search-friendly and usable by AI agents that browse for people ("agentic browsing": assistants that read the page or its accessibility tree, or fetch text). The page already had a title, description, canonical, Open Graph and JSON-LD (§12.7).
**Decision:**
- **Markup:** `<main>` landmark (a `<div>` inside the dashboard preview, which has its own), sections named by their `<h2>`, items as `<article>` with `<h3>`, `<address>`, prices as `<data value>` (machine-readable rupiah), alt text on gallery photos. Item and cover photos keep `alt=""`: the item name or shop name is right next to them. The empty contact-icon paragraph is no longer rendered when there are no contact links.
- **Head:** `robots: index, follow, max-image-preview:large`; `og:image` width, height, type and alt; `Vary: Accept-Language` (the language follows the header on one URL). JSON-LD gains `@id`, `telephone` (`+62…` from the WhatsApp number already shown), `priceRange` (lowest–highest listed price), `logo`, and on the menu `url`, `inLanguage` and a URL per section.
- **Markdown copy:** `/<slug>.md` (Nitro middleware in `apps/menu`) renders `menuMarkdown()` from menu-ui: the page's content in page order, owner text escaped, a closing line that prices are IDR and follow the POS, and that the page can't take orders or payments (so an agent doesn't try). `noindex` with a canonical `Link` header to avoid duplicate content. Announced by `<link rel="alternate" type="text/markdown">` and `/llms.txt`.
- **robots.txt:** everything allowed (search engines and AI crawlers alike), except `/_data/` and `/v1/` (JSON for the page itself).
- **Not done:** a sitemap of all published menus. It needs a pre-tenant, cross-shop read of published slugs, i.e. a seventh `SECURITY DEFINER` function (SPEC §3.4 hard rule), which needs its own decision and isolation tests; menus are reached from shops' links and QR codes today. **WebMCP** (exposing tools to agents through the browser) was considered and left out: it is an origin trial and the page has nothing to act on.
**Consequences:** `test/markdown.test.ts`, `test/page.test.ts` (markup) and `test/helpers.test.ts` (JSON-LD) in menu-ui; `e2e/public-menu.spec.ts` checks the head, the `.md` route, robots.txt and llms.txt. View beacons from agents that run a normal browser count like any visitor (D-083's bot list matches crawlers, not browsers).

## D-098: Modifiers on the online menu, and a thumbs-up for recommended items (2026-12-05)
**Context:** SPEC §12.7 left modifiers off the public page. The owner wants customers to see an item's options (size, sugar, ice, extras) and their extra prices, and asked for a thumbs-up icon instead of the *★ Rekomendasi* text on recommended items. Choices made with the owner: the action text is *Lihat pilihan*, the options open in a bottom sheet, and each option shows only its extra price.
**Decision:**
- **Payload:** each public item gets `modifiers: [{ name, options: [{ name, price_delta }] }]`: linked groups that aren't archived, in the item's group order; options active and not archived, in option order; a group with no such option is left out. Read by `public-menu/queries.ts` `itemModifiers` in the same read-only tenant transaction; no new definer function. Defaults, `min/max_select`, `selection` and recipe effects stay private (the closed schema keeps them out).
- **Page:** *Lihat pilihan* plus the group names under the price; the button covers the whole card (stretched `::after`) and opens a native `popover` styled as a bottom sheet (light dismiss, Escape, ✕ *Tutup*). It works before hydration and without JavaScript, and its text is in the HTML for search engines. One sheet per item, rendered with the item in its category; the Rekomendasi card opens the same one. Entry animation with `@starting-style`, slide only without reduced motion. Browsers without `popover` (before 2024) show the button but no sheet. In the dashboard preview the sheet is phone-width at the bottom of the window.
- **Markdown and JSON-LD:** the Markdown copy lists each item's groups under it (`- Ukuran: Regular, Large (+Rp 5.000)`); JSON-LD gives each `MenuItem` a `menuAddOn` list of `MenuSection`s with the options as `MenuItem`s and their extra price as an `Offer`.
- **Recommended badge:** the accent pill holds a thumbs-up (Lucide `thumbs-up`, ISC licence, inline SVG) with `role="img"` and `aria-label` *Rekomendasi* / *Recommended*. The Rekomendasi heading and the Markdown text are unchanged.
**Consequences:** `test/public-menu/read.test.ts` checks the field list, order, and that inactive, archived and empty groups and other shops' options never show; menu-ui tests cover the button, the single sheet per item, escaping, the badge, Markdown and JSON-LD; `e2e/public-menu.spec.ts` opens and closes the sheet. A modifier change shows on the page within the usual 15 s.

## D-099: Clearer add feedback on the cashier grid; *Tutup* on the Done screen (2026-12-05)
**Context:** On 2026-12-05 the owner reported two cashier UI problems. Adding an item gave too little feedback (on a phone only the small cart-bar badge changed), so cashiers tapped again and added the item twice. And after an order, *Pesanan baru* and the auto-return went back to where *Bayar* was tapped: on a phone that's the cart bottom sheet, which stayed open and empty, when the cashier wanted the menu. This refines SPEC §11.1 #3 and #6 and D-062.
**Decision:**
- **Item tile:** each tile shows how many of that item are in the cart (all its lines, e.g. Regular and Large together) in a badge on its corner, so a second tap visibly makes it 2. Every rise in that count (tile tap, modifier sheet, + in the cart) makes the tile pop (scale 1 → 1.06 → 1) and flash an accent tint and border for 320 ms, and the badge pops too. A tap that adds also gives a light haptic. The phone cart-bar badge pops on each add. All animations are short and finite, so nothing loops and widget tests still settle.
- **Done screen:** new *Tutup* / *Close* button next to *Pesanan baru*. *Tutup* goes back to the menu, closing the cart sheet if *Bayar* was tapped from it. The countdown now does the same as *Tutup*. *Pesanan baru* still goes back one step (on a phone, to the empty cart sheet). On a tablet there is no sheet, so both buttons land on the same screen. D-062's rules for when the countdown runs are unchanged.
**Consequences:** UI only; no API, pricing or stock change. New string `doneClose`. Tests: `qtyOf` in `test/domain/cart_test.dart`; the tile badge in `test/widgets/cart_test.dart`; *Tutup*, *Pesanan baru* and the countdown on a phone in `test/widgets/payment_test.dart`. Haptics and the animation's feel need a check on the real tablet.

## D-100: Subscriptions by direct transfer, managed from an operator console (design, 2026-12-07)
**Context:** Signup is closed. Before it opens, the owner (the operator) needs a way for shops to subscribe and pay, and a tool to see how many shops are subscribed, how much they use ZuruPOS, and to control each subscription: extend a trial, record a payment, change a past-due date, pause by hand. Subscription billing was a next-phase feature (CLAUDE.md rule 8, D-058). The `tenants` table has no subscription data, and the billing terms published with the legal pages (D-094) aren't enforced anywhere. Designed with the owner in a brainstorm on 2026-12-05/07.
**Decision:** Design recorded in SPEC §19. In short:
- **Payment:** direct bank transfer or static QRIS, no payment gateway. The owner sends a claim from the dashboard (*Saya sudah transfer*, optional photo of the transfer receipt) and puts a per-shop reference code in the transfer note. The operator checks the bank app and records the payment. The unique-amount trick (Rp 120.137) was rejected: it breaks the "say the number" pricing rule (BRAND.md, D-058).
- **Trial:** 14 days with the full product, extendable by the operator per shop or per invite.
- **Status is computed, never stored:** the operator changes facts (`trial_ends_at`, `paid_until`, a manual pause, an end), and one pure function derives trial / active / past_due / paused / ended from them, using the D-094 terms (paused 14 days and ended 60 days after coverage ends; data deleted 30 days after that). Every action writes an append-only `billing_events` row with before/after and a reason the owner can see.
- **A late payment continues from where coverage ended**, so the billing date stays put and paying late saves nothing. Goodwill is a separate, explicit *add free days* action. No proration (D-094).
- **Pausing never stops a sale in progress:** it takes effect at the start of a business day and refuses new staff PIN logins and device pairing. `POST /v1/orders` is never checked for billing. Reports and the dashboard keep working while paused.
- **Operator console** in a separate app and subdomain, with its own login (password + TOTP) and its own DB role `zuru_operator`. That role can read billing facts, owner contact details and daily usage counts, and can't read orders, payments, menus, stock or staff. Usage counts (`tenant_daily_stats`) are written by each shop's own transactions, so no cross-tenant job and no new `SECURITY DEFINER` function is needed. No sales amounts are collected.
- **Invites replace switching `SIGNUP_ENABLED` on:** a single-use invite link lets one known shop sign up while public signup stays closed. Public signup still needs everything in D-050.
- **Daily and weekly operator digests** by email.
- **Promoter attribution** on invites; commissions are a later milestone (B4).
**Open (owner to decide before or during the build):**
- When a promoter earns commission: proposed on the shop's first recorded payment.
- The receipt (*kuitansi*) needs the legal entity's name and address (D-094), and whether it may say PPN depends on PKP status (D-058).
- The privacy page must add transfer receipt photos and payment details to the data collected, with their 90-day retention (D-094 consequence), in the same commit as B2.
- The online menu stays published while a shop is paused and goes `404` when it ends; confirm.
- ~~Billing dates follow each shop's business date (timezone and cutoff), not a single Jakarta date; confirm.~~ Confirmed by the owner on 2026-12-10 (D-101).
**Consequences:** Milestones B1–B4 in SPEC §19.9, built only when the owner asks. When B1 starts: update CLAUDE.md rule 8, amend SPEC §3 (new role `zuru_operator`, new tables, system-table allowlist, isolation suite additions in §19.5) in the same commits as the code. A change to the order and void transactions (stats upsert) touches SPEC §7 and needs its tests in the same commit.

## D-101: Subscriptions B1, facts, status and usage counts (2026-12-10)
**Context:** The owner asked to build SPEC §19 milestone B1 (D-100), and confirmed that billing dates use each shop's business date (timezone and cutoff, §12.1), as §19.2 says. B1 adds the tables and the status function; nothing enforces a status yet (B2), and there is no operator role or console yet (B3). Some details were left open by the spec.
**Decision:**
- **Business dates everywhere.** `trial_ends_at`, `paid_until` and every status boundary are the shop's business dates. Signup, the backfill and the usage counts compute "today" as `((now() at time zone shop tz) - cutoff hours)::date`, the same expression as `businessClock` (§12.1).
- **zuru_app gets less than §19.4's table-wide wording, never more.** `subscriptions` and `billing_events` each carry one `RESTRICTIVE` insert policy `to zuru_app` (`signup_row_only`, `trial_started_only`), so the usual `tenant_isolation` policy stays the same on every table and the catalog test lists the extra policies by name. Column privileges: `billing_events` SELECT without `note_internal`, INSERT only `id, tenant_id, kind, days, reason_public, before, after`; `payment_claims` INSERT only the owner's columns, so zuru_app can never write `status`, a rejection reason or a decision (stricter than §19.4's plain `INSERT`; a claim is born `pending` by default). The restrictive policies are `to zuru_app` so the backfill (as `zuru_owner`) and the operator role (B3) aren't caught by them.
- **"Trial at most 30 days ahead"** is checked against the UTC date + 31: a business date in an Indonesian zone (UTC+7 to +9, cutoff 0–6) is at most one day ahead of UTC. `signup_invites.trial_days` is capped at 30 to match.
- **Backfill** runs inside the migration before RLS is enabled on the new tables, reading `tenants` through its existing `auth_definer_lookup` policy (D-075); no new function or policy. Each existing shop gets a 14-day trial from its own business date and a `trial_started` event whose `note_internal` says it was a backfill.
- **Schema details** the spec didn't fix: every new table has `updated_at` and the `set_updated_at` trigger like all others; `billing_events.tenant_id` references `subscriptions`, so an event can't exist without the facts; `promoter_id` has no foreign key until `promoters` exists (B4); `operators.totp_secret_enc` is `bytea not null` (B3 may revise it with the login flow); `operator_log.tenant_id` has no foreign key so it outlives a deleted shop.
- **Signup** (`billing/subscription.ts` `startTrial`) inserts the subscription with `on conflict (reference_code) do nothing` and tries up to five fresh codes, so a collision never aborts the signup transaction (no savepoint needed). `loadSubscription` is the one place that turns the stored row into status inputs (`ended_on` from `ended_at` with the shop's timezone and cutoff); B2 builds on it.
- **Usage counts** (`billing/usage-stats.ts`): a paid order counts on the order's business date at its `paid_at`; a void counts on the business date it happens (activity that day; the order's own day keeps its paid count); staff logins count only successful PIN logins. Every upsert is the last write of its transaction, so the shop's day row is always the last lock taken and can't join a deadlock with the order counter, ingredient or order locks. The heartbeat throttle reads the device's previous `last_seen_at` with `FOR NO KEY UPDATE` (the lock its update takes anyway, compatible with the `KEY SHARE` that order and session foreign keys take) and writes the stats only when it is null or 5 minutes old.
- **Status function inputs:** `subscriptionState(facts, today)` takes `paused_manually` (a boolean) and `ended_on` (the business date of `ended_at`, worked out by the caller with the shop's timezone and cutoff) rather than the raw timestamps, so it stays pure. `ends_from` is the first ended day: coverage end + 61, or the operator's end date if earlier. `delete_after` = `ends_from` + 30, and deletion is allowed once today is later than it.
**Consequences:** Migration `20261210100000_subscriptions`. SPEC §3.1, §3.2, §3.5 and §3.6 (#3, #5, new #10) amended; `test/rls/billing.test.ts` covers the zuru_app restrictions. The zuru_operator checks of §19.5 are B3's.

## D-102: Free shops (2026-12-10)
**Context:** The owner wants some merchants to use ZuruPOS for free, either open-ended or until a date. With D-100's facts the only way was *Correct dates* with a far `paid_until`, which counts free shops as paying (*active*) in the console, shows them the price and transfer form, and records no reason.
**Decision:**
- Two new facts on `subscriptions`: `free_since timestamptz` (the shop is free) and `free_until date` (null = open-ended). A new status **free**, derived by `subscriptionState()` like the others: free while `free_until` is null or not past, ranked above active and trial (a free shop isn't charged even with paid days left) and below an operator pause or end (abuse cases still win).
- Open-ended free has no `coverage_end`, so it's never past due, paused or ended by date, and `pause_from`, `ends_from` and `delete_after` are null. A dated free period counts in `coverage_end` (`greatest(trial_ends_at, paid_until, free_until)`), so when it ends the usual 14-day past-due and 60-day end rules run from its last day.
- For enforcement a free shop is like an active one (nothing is refused). The owner's *Langganan* shows *Gratis* (or *Gratis sampai …*) with no price or transfer form for open-ended free; a dated free period shows its end and the form, so the owner can pay before it runs out. No reminder emails while open-ended free.
- The operator's console (B3) gets *Gratiskan* (with an optional end date and a public reason; `free_started` event) and *Akhiri gratis* (`free_ended`), which sets `free_until` to today rather than clearing `free_since`: clearing it would date coverage back to the trial and could pause or end the shop at once. Until B3, a shop is made free with a one-off SQL step as the migration role, with a `free_started` event.
- zuru_app's signup policy also refuses a free row.
**Consequences:** Migration `20261210200000_free_subscriptions` (two columns, two event kinds, the signup policy). SPEC §19.2, §19.4, §19.8 and §3.2 updated. Status unit tests cover open-ended and dated free.

## D-103: Subscriptions B2, enforcement and the owner side (2026-12-10)
**Context:** The owner asked for B2 (SPEC §19.3, §19.7) and decided: the online menu stays up whatever the billing status, even after a shop has ended, and can be turned off by hand; the privacy page is drafted here for the owner's review; the receipt (*kuitansi*) details aren't known yet; transfer details come from env; B2 is deployed together with B3. Free shops were added as D-102.
**Decision:**
- **Online menu:** never checked for billing. The owner unpublishes it in *Menu online*, which an ended shop's owner can still reach (with *Langganan*); the operator gets a narrow *Turunkan menu online* action in B3 (its own decision, since it is the one place the operator would touch shop data). Until then, a one-off SQL step. It goes away with the rest of the data 30 days after the shop ends.
- **Where the door is checked:** a new staff PIN login before the PIN is checked (a refusal never counts towards a lockout); pairing after the credentials (a stranger learns nothing); a manager's dashboard login once ended, after the password. Existing staff and dashboard sessions, `POST /v1/orders` and every other route keep working: the data is the shop's own and is never held hostage, and the dashboard's route guard is what limits an ended shop's owner to *Langganan* and *Menu online*. A manager whose dashboard session predates the end sees an "ended" screen from the guard.
- **Report emails** stop without writing the run row, so a period still in its catch-up window is sent after a payment. **Low-stock alerts** still record the crossing (the alert isn't sent twice once the shop is back).
- **Subscription in responses:** `GET /device/staff` carries `{status, coverage_end}` like bootstrap, because the staff picker runs on the device token before anyone signs in. In bootstrap it is inside the hashed payload, so a new status is a new `menu_version`. `/auth/me` carries a summary with dates and day counts, never amounts, for owner and manager.
- **Claims:** one multipart request (fields plus an optional `proof` file) rather than an upload and a separate create, so there is no orphan photo to clean up and no client-supplied key to trust. A request with any other field, `amount` included, is refused, and the amount is the server's price. Transfer date not in the future, at most 60 days back. Refused while open-ended free; allowed when paused or ended.
- **Reminders:** one pure function picks at most one reminder per shop per pass, each in a short window (so a missed scheduler day still sends it, and late ones never pile up), keyed on the coverage end so a payment or extra days start them over. `auth.report_schedule()` now lists every shop with an active owner email, report switches on or off, since reminders go to all: same columns, still the only pre-tenant read the scheduler makes, no new definer function. The *payment recorded* (*kuitansi*) and *claim rejected* emails move to B3, where those events happen; the *kuitansi* also waits for the legal entity's name and address (D-094).
- **Private photos:** a `PrivateStore` separate from the public `MediaStore`, with its own key shape (`p/…`) that the public store refuses, a local folder the config refuses to put inside the served one, and an R2 bucket the config refuses if it is the public one. The photo's key is never sent to the owner's browser.
**Consequences:** SPEC §19.3, §19.7 and §19.9 updated; DEPLOY.md has the private bucket and bank details steps; `.env.example`, `deploy/env.prod.example` and both compose files gain `MEDIA_PRIVATE_*` and `BILLING_*`. The privacy page lists the payment details, the receipt photos with their 90-day retention and the daily usage counts (B1), for the owner's review.

## D-104: Subscriptions B3, the operator console (2026-12-10)
**Context:** The owner asked for B3 (SPEC §19.5, §19.6, §19.8) and then the deployment of B2 and B3 together, with every shop that exists at deployment made free, open-ended. The *kuitansi*'s legal entity doesn't exist yet. Decisions the spec left open:
**Decision:**
- **Role:** `zuru_operator` is created by `db/init/01-operator-role.sh` (a new volume) or `deploy/ops.sh operator-role` (an existing one, before the migration that grants to it). Beside the §19.5 grants it needs `EXECUTE` on `app_current_tenant()`, because Postgres evaluates the `tenant_isolation` policies next to `operator_access`. `users.locale` is granted so the owner's emails come in their language.
- **Operator API:** its own Fastify app and process (port 4100, `/op/v1`), same origin as the console (Caddy routes `/op/*`; locally the console's server proxies it), so the session cookie can be `SameSite=Strict` and no CORS is needed. The session check runs `onRequest`, so a stranger never even gets a validation error. Operators are created on the server as the owner role (`operator:create` / `deploy/ops.sh operator-create`), never from the console; the TOTP secret is sealed with AES-256-GCM under `OPERATOR_TOTP_KEY`, and a code is accepted once (the last used step is stored).
- **Actions:** each is one transaction that locks the subscription, writes one event with the facts before and after (free facts included) and enqueues the owner's email. A payment while open-ended free is refused (end free first); a transfer date can't be in the future; a payment on an ended shop is one `reactivated` event carrying the amount and the *kuitansi*. Pause has no *end staff sessions now*: the role has no access to sessions, and existing sessions keep working by design (§19.3). The yearly offer and *Turunkan menu online* are logged in `operator_log`, not as billing events (they don't change coverage). The menu exception is the operator's only write to shop data: a column grant on `is_published` and a policy that only allows `false`.
- **Kuitansi:** `ZR-YYYY-NNNNN` from `receipt_counters` (year in Asia/Jakarta), issued by `BILLING_ENTITY_NAME` (default "ZuruPOS") and `BILLING_ENTITY_ADDRESS` until the legal entity exists; always "bukan faktur pajak".
- **Invites:** the link is `DASHBOARD_URL/signup?undangan=<token>` (the dashboard's existing page, not `/daftar`), shown once; a used, expired, revoked or unknown token is the same `400 invite_invalid`. Free-text notes about an invite go to `operator_log`.
- **Digests and photo cleanup** run in the operator process (`OPERATOR_JOB_POLL_MS`), not the scheduler, because they need the operator role. `outbox.tenant_id` is nullable only for digests (a check constraint).
- **Deletion:** a script, not a SQL procedure: the order is worked out from the foreign keys of every table with a `tenant_id`, so a new table is covered without editing it; it runs in the shop's tenant context (FORCE RLS applies to the owner too), refuses before `delete_after` unless `--force`, and deletes objects only after the rows are committed.
- **Existing shops at deployment:** made free, open-ended, with a `free_started` event each (a one-off step as the owner role, recorded in PROGRESS), so B2's enforcement changes nothing for them until the operator decides.
**Consequences:** SPEC §3 (B3 commit), §19.5, §19.6, §19.8 and §19.9 updated; new app `apps/operator`, services `operator` and `operator-web`, hostname `ops.zurupos.com`, `deploy/ops.sh` commands `operator-role`, `operator-create`, `delete-shop`; env `ZURU_OPERATOR_PASSWORD`, `OPERATOR_*`, `BILLING_ENTITY_*`.


## D-105: Assisted onboarding: owner-granted support access, menu import, pre-filled invites (design, 2026-12-11)
**Context:** For the pilots (project doc *ZuruPOS-ONBOARDING*), the operator sets up each shop's menu, modifiers, recipes and ingredients. The playbook's rule is that the operator never holds the owner's password, and the console's role (`zuru_operator`, D-104) can't read or write shop data by design. Options weighed with the owner: (1) the owner adds the operator as Manajer, which works today but needs one email per shop (`users.email` is unique across shops) and one password per shop; (2) a consent box at signup that creates that manager account; (3) time-limited support access granted by the owner and opened from the console. The owner chose (3), with extensions. Account creation is a small part of a setup session; most of the time goes on entering the menu and recipes, so an import comes with it. Design in SPEC §20.
**Decision:**
- **Support access:** the owner grants 1–30 days and can extend (+3/+7/+14/+30, never more than 30 days ahead) or turn it off at any time. The operator can only ask (email plus a link for WhatsApp, at most once a day); there is no way for the operator to grant or extend, even in an emergency, so "the owner allowed it" stays true.
- **A `support` role, not a hidden manager:** one *Zuru Support* user per shop, with no email, password or PIN, never listed as staff. Its permissions are setup only: menu, availability, stock view and adjust, online menu items, settings view. It can't take or void orders, see sales, reports or costs, manage staff, devices or settings, or touch billing. A hidden manager was rejected: it would need a fake email, would get every future manager permission by default, and would show up in staff lists unless every query remembered to hide it.
- **Entering a shop:** a 60-second single-use handoff from the console to the dashboard, then a dashboard session of kind `support` in the shop's tenant context, at most 2 hours and never past the grant. The grant is re-checked on every request, so turning off or expiry is immediate.
- **Visibility:** a banner while access is on, and every change in the audit log marked *Zuru Support (operator name)*. No email per session (too noisy during setup).
- **Prices:** support may change prices during setup; every change is in the owner's audit log. The playbook asks the owner to check prices before go-live.
- **`zuru_operator` grows only by:** reading the grant's dates, and writing and cleaning handoff rows. No new `SECURITY DEFINER` function.
- **Menu import:** one `.xlsx` template (ingredients, menu, modifier groups and options, option effects, recipes, optional opening stock-in), matched by name, create or update, never delete. A listed item's recipe is replaced. Preview first, then apply in one transaction, all or nothing. Opening stock goes through the stock-in service (rule 4). An export in the same template makes round trips possible. Available to owner, manager and support.
- **Pre-filled invites:** *Daftarkan toko* in the console emails the owner a signup link with the shop name, owner name and a locked email. The owner sets only a password and a PIN. An unticked box lets the owner grant 7 days of support access at signup. The pilot's "gratis 3 bulan" is a 90-day trial (the trial's end reminders and price are what the pilot terms describe), which needs the signup policy's trial cap raised from 31 to 92 days.
**Open:** none blocking. Whether opening support access should ever email the owner (decided no for now), and whether managers may grant it (decided owner only), can be revisited after the first pilots.
**Consequences:** SPEC §20 with milestones S1 (support access), S2 (menu import), S3 (pre-filled invites), built in that order and only when the owner asks. S1 changes SPEC §3 (a new system table in the allowlist, the operator's grants, isolation suite additions) and §5 (a new role and session kind) in the same commits as the code. Until S1 is deployed, the playbook's option (1) works: the owner invites the operator as Manajer with a plus address per shop (`you+kedai@…`).

## D-106: Support access S1, details the spec left open (2026-12-11)
**Context:** The owner asked for S1 (SPEC §20.1–§20.5, D-105). Points the spec didn't settle, decided the simpler and safer way:
**Decision:**
- **Operator name:** `operators.name` (nullable, 1–80) is new, set with `OPERATOR_NEW_NAME` on `operator:create`, or later with `operator:rename` / `deploy/ops.sh operator-rename EMAIL NAME`, which changes only the name (not the password or authenticator key; added after the S1 review). Without it the handoff carries the email's local part (`dewi` for `dewi@…`), so the owner never sees a full address. The name is copied into the handoff and the session when the shop is opened; renaming later doesn't rewrite history.
- **Cleanup grants:** deleting handoff rows "older than a day" needs `SELECT (expires_at)` on `support_handoffs` for the `WHERE`; `DELETE` is table-wide because the table has no RLS (it holds no shop data). Rows are deleted 24 h after they expire, by the operator job.
- **Audit log page:** the exit criterion needs the owner to see *Zuru Support (name)* in the audit log, and the dashboard had no audit view. Added `GET /v1/audit` (cursor-paged, owner-only `audit.view`) and the *Riwayat perubahan* page. The `support` key is taken out of `data` and returned as `support_operator`.
- **Routes:** `GET /v1/support-access` and `POST /v1/support-access/{grant,extend,revoke}` (owner-only `support.manage`); console `POST /op/v1/shops/:id/support/{open,request}`.
- **Ended shops:** granting, extending and entering are refused once the subscription has ended (`SUBSCRIPTION_ENDED`); a paused shop can still be helped.
- **One grant at a time:** grant, extend and revoke take a per-shop advisory lock; a new grant while one is on is `409 support_active` (use extend), extend with none on is `409 support_inactive`. Turning off with nothing on is a no-op `200` and writes no audit entry. Turning off also revokes every open support session at once (the per-request grant check would end them anyway).
- **Support permissions in detail:** discounts are part of `menu.manage`, so support can set them up; `GET /v1/settings` (`settings.view`) is readable so the menu pages work; `online_menu.items` (photos, item display) but not publish, slug or profile.
- **Console grant history** shows each grant's end and when it was turned off (the operator's column grant is `tenant_id, expires_at, revoked_at`; no start, no who).
- **Request emails** go to the owner in their language, with the link `DASHBOARD_URL/settings#bantuan`; once per shop per 24 h, counted from `operator_log` (`support_requested`).
- **Leaving:** *Keluar* and an expired or revoked session land on `/support/selesai`, never the login form; the browser tab remembers it was a support tab in `sessionStorage` only.
**Consequences:** SPEC §3.1, §3.5, §3.6 (#3, #5, #6, #11) and §5.5–§5.6 amended with the code; migration `20261211200000_support_access`.

## D-107 — Menu import (S2) details

- `.xlsx` is read and written by a small module on `fflate` (`apps/api/src/xlsx/`), not a spreadsheet library: only the workbook, rels, shared strings and sheet parts are inflated, each capped before inflating (zip bombs), numbers normalised to 15 significant digits without floats.
- SPEC §20.6 says errors come back "in Bahasa". The API returns stable codes with sheet, row, column and params; the dashboard translates them (id/en), like other `problem` codes.
- Blank *Batas menipis* or purchase unit keeps the current value; existing sort order is never changed (new rows go after the last).
- Archived names: a new row is created and the preview warns. An archived ingredient may stay only in a recipe/effects that already use it.
- Re-upload warning uses the `menu.import` audit entry's file hash; no new table.
- `GET /v1/menu-import/template` added beside export. One import at a time per shop (advisory lock). Group names containing commas can't be listed in *Menu → Pilihan*. A new `banyak` group without *Maks* gets max(1, Min, number of options).

## D-108: Help via WhatsApp in the dashboard (2026-12-12)
**Context:** The owner looked at chat widgets and AI help bots on 2026-12-12. With one pilot shop, a person answering on WhatsApp is better support than a bot, costs nothing, and shows which questions come up. Third-party widget scripts on dashboard pages could read shop data, and a paid AI bot fails the marginal-cost test (D-070).
**Decision:** A *Bantuan via WhatsApp* button in the dashboard sidebar footer and under the login and signup forms. It opens `https://wa.me/6281806907777` (the landing page's number) with a prefilled message in the user's language that names the shop when signed in. No widget, no script, nothing sent until the user presses send in WhatsApp. The number lives in `apps/dashboard/app/utils/links.ts`.
**Consequences:** Revisit a help bot grounded in the user guides (cheap model, WhatsApp as fallback) once repeated questions show up from several shops. The cashier app has no button yet.

## D-109: Pre-filled invites (S3), details the spec left open (2026-12-12)
**Context:** Building SPEC §20.7. A few points weren't settled.
**Decision:**
1. **Promoter as free text.** Promoters arrive with B4, so there is no table to pick from. A pre-filled (or plain) invite takes an optional `promoter_name` (≤ 80 chars); the console's shop row shows it from the invite the shop signed up with. `subscriptions.promoter_id` stays null until B4, which can map names to promoter rows.
2. **Shop name, owner name and email go together**; the WhatsApp number is optional and stored as digits (a leading `+` kept; spaces, dashes, dots and brackets dropped; anything else refused).
3. **Resend and change email** make a new invite row (new token, the same fields and trial, seven more days) and revoke the old one in one transaction. Allowed for an unused, uncancelled pre-filled invite, also after it expired. A plain invite has no address to send to, so it gets 409 `not_prefilled`.
4. **The invite email is Bahasa only** (the owner has no locale yet), with the link's end time in WIB.
5. **The consent box** is accepted on any signup, not only a pre-filled one; the page shows it only with an invite. The grant is the owner's own (`granted_by_user_id` = the new owner; audit `support.grant` with `at_signup: true`).
6. **The subscriptions insert policy** keeps D-102's "not free" condition; only the cap moves to UTC date + 92.
**Consequences:** B4 should backfill `promoter_id` from `promoter_name` where it can and keep the name for the rest.
