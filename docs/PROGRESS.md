# Build Progress

Update this file at the end of every milestone (SPEC §16). Keep entries short: what's done, how to run/verify it, known issues.

| # | Milestone | Status | Review stop |
|---|---|---|---|
| M0 | Repo scaffold, Docker Compose, skeletons, CI | ✅ Done | |
| M1 | DB roles, migrations, RLS, auth, permissions | ✅ Done (reviewed) | **User review required** |
| M2 | Menu, modifiers, ingredients, recipes, discounts, settings | ✅ Done | |
| M3 | Pricing engine, orders, void, stock ops, low-stock email | ✅ Done (reviewed) | **User review required** |
| M4 | Flutter cashier app | ✅ Done | |
| M5 | Printing (Bluetooth + network) | ✅ Done (manual printer test pending) | Manual printer test by user |
| M6 | Dashboard reports and remaining pages | ✅ Done | |
| M7 | Hardening, demo seed, user guide, UAT | 🔍 Awaiting UAT with the owner | UAT with the shop owner |
| R1 | Operational heatmap (SPEC §12.4) | ✅ Done, deployed 2026-11-25 | |
| R2 | Menu matrix (SPEC §12.5) | ✅ Done, deployed 2026-11-25 | |
| R3 | Report emails (SPEC §12.6) | ✅ Done, deployed 2026-11-25 | D-075 approved 2026-11-25 |
| B1 | Subscriptions: facts, status, usage counts (SPEC §19, D-100, D-101) | ✅ Done (reviewed; local, not deployed) | **User review required** |
| B2 | Subscriptions: enforcement, Langganan, claims, reminders, free shops (D-102, D-103) | 🔍 Awaiting review (local; deploy with B3) | **User review required** |
| S1 | Support access (SPEC §20, D-105, D-106) | 🔍 Awaiting review (local; not deployed) | **User review required** |

Status legend: ⬜ Not started · 🟡 In progress · 🔍 Awaiting review · ✅ Done

---

## Log

<!-- Append entries like:
### M0 — 2026-11-16
- Done: ...
- Run: `...`
- Known issues: ...
-->

### M0 — 2026-11-17
- Done: pnpm monorepo (`apps/api`, `apps/dashboard`, `packages/`), Flutter app in `apps/cashier`; Docker Compose with postgres 17, dbmate `migrate` one-shot, mailpit, api, dashboard; local role bootstrap `db/init/00-roles.sh` (D-014); baseline migration; API skeleton (Fastify 5, TypeBox, swagger, pino request ids, SPEC §9 error shape, `/healthz`); Nuxt 4 + Nuxt UI + i18n skeleton; Flutter skeleton (Riverpod, id/en l10n); GitHub Actions CI (`.github/workflows/ci.yml`).
- Run: `cp .env.example .env && docker compose up -d --build --wait` → API http://localhost:4000/healthz, dashboard http://localhost:3000, Mailpit http://localhost:8025.
- Verified locally: api lint/typecheck/tests, dashboard lint/typecheck/build, `flutter analyze` + `flutter test`, prettier check.
- Known issues: CI has not run on GitHub yet (nothing pushed); the workflow runs the same commands that were verified locally. Dev Postgres is on host port 55432 (5432 was taken on this machine).

### M1 — 2026-11-17
- Done:
  - Roles (D-014). Migrations for every SPEC §4 table, with money identities as CHECK constraints. ENABLE + FORCE RLS and the `tenant_isolation` policy on all 22 tenant tables. Grants per D-015. The four `auth.*` SECURITY DEFINER functions, plus the D-024 lookup policy.
  - `withTenant` and `request.tenantTx`. Raw `db` is not reachable from route handlers.
  - Auth (SPEC §5.1–5.3): signup (flag-gated), login/logout/me, CSRF, password reset and manager invite (enqueued to outbox), device pairing/list/revoke, staff picker, PIN sessions with per-device lockout, heartbeat, in-memory rate limits. Since 2026-11-24: optional Cloudflare Turnstile on dashboard login, off until `TURNSTILE_SECRET_KEY` and the site key are set (D-064; DEPLOY.md "Login bot check"). Not yet turned on in production.
  - `permissions.ts` (PRD §6 matrix) with one route guard, the audit log helper, and the users API (create, update, reset PIN, deactivate).
- Tests: 253 passing (`pnpm --filter @zurupos/api test`):
  - RLS suite (`test/rls`, all of SPEC §3.6 #1–#8), 190 tests.
  - Auth (`test/auth`), 61 tests.
  - Health, 2 tests.
  - Mutation check: disabling RLS on `users` makes 10 DB-level tests fail.
- Run: `docker compose up -d --wait postgres mailpit && pnpm db:migrate:test && pnpm --filter @zurupos/api test:rls`.
- Known issues / notes:
  - Password-reset and invite emails are written to `outbox` but not sent until the M3 worker exists, so they don't show in Mailpit yet. Tests read them from the outbox as `zuru_worker`.
  - CI has still not run on GitHub (nothing pushed).
  - The timezone is not validated in the DB; the settings API will validate it in M2.

### M1 review — 2026-11-17
- User approved D-024 (with hardening), D-025 and D-026.
- Hardening: `pg_temp` last in the `auth.*` functions' `search_path`; the API refuses to start if its DB role is superuser, has BYPASSRLS, is a member of `zuru_owner` or owns a table in `public`/`auth` (`src/db/role-guard.ts`, `test/db/role-guard.test.ts`); the isolation suite asserts no `CREATE` on `public`/`auth` for `zuru_app` and `zuru_worker`. SPEC §3.1/§3.4/§3.6 updated.
- Tests: 263 passing.

### M2 — 2026-11-17
- Done:
  - API modules (SPEC §9): settings, categories, items (incl. availability and modifier-group links), modifier groups/options, ingredients (+ movements, cursor-paginated), recipes, option effects, recipe preview, discounts. Archive instead of delete (D-029); quantities/costs as decimal strings, money as integers (D-028).
  - `src/domain/recipe-resolve.ts` (SPEC §7.1, three passes, add redirect) and `src/domain/decimal.ts` (fixed-point, no floats).
  - Dashboard: login/forgot/reset/invite, menu (categories + items), item page (recipe editor, modifier groups, live usage preview), modifiers (groups, options, effects editor), ingredients, discounts, settings. Bahasa Indonesia + English. One IDR formatter (`app/utils/money.ts`).
  - Generated API client types (`packages/api-client`, `pnpm api:client`); CI checks they're up to date.
- Tests: API 418 passing (incl. the §7.1 examples as unit tests and through `POST /recipes/preview`; every new route in the isolation registry, plus B's ids inside A's request bodies). Dashboard unit tests for formatting. Playwright e2e: an owner builds the demo menu in the dashboard and the preview shows Large + Oat + Extra shot = 36 g beans, 200 ml oat, 20 ml aren, 1 cup 16oz, 1 lid.
- Run: `docker compose up -d --build --wait && pnpm --filter @zurupos/dashboard test:e2e` (uses the installed Google Chrome).
- Fixed along the way: CORS only allowed GET/HEAD/POST (found by the e2e test, now covered by `test/cors.test.ts`).
- Known issues / notes: owner home with today's numbers, inventory pages, users/devices pages and the settings tax example are M6. `GET /device/bootstrap` is M4 (D-031). The e2e test needs the full stack running; it isn't in CI yet.

### M3 — 2026-11-17
- Done:
  - `src/domain/pricing.ts` (SPEC §6, bigint only) + `test/fixtures/pricing-cases.json` (53 cases incl. payments). Expected values come from an independent Python implementation (`apps/api/scripts/pricing-cases.py`).
  - `src/domain/avg-cost.ts` (weighted average, 4 dp half-up), `src/stock/ledger.ts` (the only writer of `stock_qty`: row + movement together, locks in id order), `src/stock/low-stock.ts` (§8).
  - `POST /orders` (§7.2: idempotent on `client_order_id`, server pricing, `PRICE_CHANGED`, payments §6.4, business date §12.1, daily numbering, snapshots, stock deduction, COGS, low-stock), `GET /orders/today`, `GET /orders/:id`, `POST /orders/:id/void` (restock at original cost, cashier approval by manager PIN with lockout), `POST /stock/in|waste|count`, `GET /admin/stock-invariant`.
  - Outbox worker (`src/worker`, Compose service `worker`) with retry backoff; SMTP to Mailpit locally, Resend in production. Low-stock email template (id/en).
- Tests: API 564 passing (29 files). Exit criteria:
  - ≥ 40 pricing fixtures: 53 (`test/domain/pricing.test.ts`).
  - Concurrency: 20 parallel orders on the same ingredients (lines in opposite orders) → exact final stock, order numbers 1–20, no deadlocks (`test/orders/concurrency.test.ts`).
  - Idempotency: same `client_order_id` ×5 sequentially and ×5 in parallel → one order, stock deducted once (`test/orders/create.test.ts`).
  - Stock invariant (Σ movements = stock_qty) checked after orders, voids, stock ops and concurrency.
  - Low-stock email arrives in Mailpit exactly once per crossing, and again after re-arming (`test/worker/outbox.test.ts`).
  - Isolation suite covers every M3 route, including B's ids in order bodies.
- Run: `docker compose up -d --build --wait && pnpm db:migrate:test && pnpm --filter @zurupos/api test` (the worker test needs Mailpit on :8025).
- Known issues / notes: `GET /orders` (filtered list) is M6 (D-034). Changing an ingredient's threshold doesn't send an alert by itself; the next stock change does. The Dart pricing port (same fixtures) is M4. The 20-order concurrency test uses a 20-connection pool; production uses `DATABASE_POOL_MAX` (10).

### M3 review — 2026-11-17
- User reviewed M3 and approved continuing. Stock-in/waste/count dashboard pages stay in M6 as planned (the API exists since M3).

### M4 — 2026-11-18
- Done:
  - API: `GET /device/bootstrap` with a content-hash `menu_version` and `?since` → 304 (D-040).
  - Flutter app (`apps/cashier`):
    - Screens: pairing; staff picker with PIN pad and lockout countdown; register (category tabs, colour tiles, sold-out greyed, cart with qty stepper, swipe delete, line note/discount, order type, customer name, order discount, totals, Pay); modifier sheet; payment (enabled methods, cash quick amounts + pad + change, provider chips + reference, split payments); Done (order number, change, 5 s auto-return); orders today (search, detail, void with owner/manager PIN approval for cashiers); stock (levels with low/negative badges, stock-in in base or purchase units, waste, count); settings (language, sold-out toggles). Employee home is orders today + stock.
    - Dart pricing port (`lib/domain/pricing.dart`) passing all 53 shared fixtures; the app's copy is checked against the API's.
    - drift local store: menu cache, pending orders (written before sending, retried with the same `client_order_id`, D-042), settings. Device token in secure storage.
    - Heartbeat every 30 s + offline banner (Pay disabled); menu refresh on login, every 5 min and on `PRICE_CHANGED`; idle auto-lock; screen kept awake on the register.
- Tests: API 572 passing. Flutter 104 passing (`flutter test`): 53 pricing fixtures, domain (cart, selection, payment, formatting), drift store, and widget tests for pairing/PIN/roles, the cart, payment (cash, split, partial cash, pending + retry, `PRICE_CHANGED`), orders today + void with approval, and the stock screens.
- Against the local API: `ZURU_API_URL=http://localhost:4000 flutter test test/integration` (2 tests, passing) pairs, signs in, loads bootstrap (and a 304), takes a split-paid order whose server total matches the app's, retries it idempotently, checks stock deduction, voids it with owner approval and restock, and recovers from a price change.
- Run: see `apps/cashier/README.md` and CLAUDE.md commands.
- Manual checks for the user (no emulator or tablet on this machine, D-043):
  1. `docker compose up -d --build --wait`; create a shop (signup API) and its menu in the dashboard.
  2. `cd apps/cashier && flutter run --dart-define=API_BASE_URL=http://<this-mac's-LAN-IP>:4000` on the tablet.
  3. Pair with the owner's email/password, sign in as a cashier, take a cash order and a split order, see them in the dashboard API / orders today, void one with the owner's PIN.
  4. Turn Wi-Fi off before *Selesai*: the order stays pending with *Coba lagi*; turn it back on and retry: one order, same number.
- Known issues / notes: reprint and print status are M5. Done-screen auto-return isn't configurable yet (M5 device settings). CI runs `flutter analyze` and `flutter test` (the integration test skips without `ZURU_API_URL`); CI still hasn't run on GitHub.

### M5 — 2026-11-18
- Done:
  - `lib/printing`: ESC/POS encoder; pure renderers `renderReceipt`, `renderTicket`, `renderTestPage` (58 mm = 32 columns, 80 mm = 48); `PrinterTransport` with `BluetoothClassicTransport` (Android SPP, runtime permissions, bonded devices) and `NetworkTransport` (TCP 9100, 3 s connect timeout); `PrinterConfig` (up to 2 printers: transport, address, paper, receipt/ticket roles, auto-print per role, drawer kick).
  - Print queue (`state/printing.dart`): auto-print after the order is committed; one job at a time, 10 s timeout; status per printer on the Done screen with *Retry*; jobs stored in `print_jobs`. Reprint receipt/ticket from order detail; employees reprint tickets from today's list. Drawer kick (`ESC p 0 25 250`) after a receipt with cash when enabled. Settings: add/edit/remove printers, test print with a column ruler, auto-return seconds. Since 2026-11-24: new printers don't auto-print and the printer list marks auto-print roles (D-061); the Done screen's auto-return waits for this order's printing and stays off after a failure or a touch (D-062); roles without auto-print get a *Cetak struk* / *Cetak tiket* button on the Done screen (D-063).
  - API: `GET /orders/today` items include the line note (for ticket reprints).
- Tests: Flutter 133 passing (the live-API integration test is skipped without `ZURU_API_URL`). Golden byte files for receipt, voided receipt, ticket and test page at 58 and 80 mm (`test/goldens/*.bin` plus readable `.txt`), with a check that no line is wider than the paper. Widget tests: auto-print to two printers, drawer kick only with cash, a printer that's off (order done, failure shown, Retry prints), a printer that hangs (fails after 10 s), voided reprint with the VOID banner, employee ticket reprint, printer settings + test print, Bluetooth pick, auto-return off. `NetworkTransport` is tested against a real loopback TCP server. API 572 passing.
- Run: `cd apps/cashier && flutter test`; regenerate goldens after an intended layout change with `UPDATE_GOLDENS=1 flutter test test/printing` and review the `.txt` diff.
- **Manual printer tests for the user** (need real hardware):
  1. Bluetooth (58 mm, e.g. a common RPP02N/EPPOS-type printer): pair it in Android settings. In the app go to Settings → Add printer → Bluetooth → pick it, set it to Customer receipt, and press *Test print*. The ruler should show exactly 32 digits on one line.
  2. Network (80 mm, port 9100): add it by IP, set it to Barista ticket, and run *Test print* (48 digits).
  3. Take a cash order: the receipt prints on printer 1 and the ticket on printer 2. A drawer connected to the printer stays shut (drawer kick removed, D-067).
  4. Turn the printer off and take an order. Done shows *Gagal* within about 10 s and the order is in Orders today. Turn it on and press *Coba lagi*: it prints.
  5. Reprint a receipt from Orders today; void an order and reprint it: the *** BATAL *** banner shows.
  6. Check that the Indonesian text and Rp amounts line up in the columns on both paper widths.
- Known issues / notes: no printer was available here, so the Bluetooth and network transports are verified only up to the plugin and socket boundaries. The `print_jobs` rows are not pruned yet (they're small).

### M6 — 2026-11-18
- Done:
  - API: owner reports `GET /reports/summary|daily|hourly|items|categories|payments|margin|voids|stock-value` (SPEC §12.2, D-045); `GET /orders` with range, status, method, user and text filters and cursor paging; `business_day_cutoff_hour` in `/auth/me`; line notes in `GET /orders/today`.
  - Dashboard: owner home with today's numbers (refreshes every 60 s); reports for sales (cards, by day, by hour), payments, items/categories, margin + stock value, voids; orders list + detail; inventory levels, movements, stock-in, waste, count; users (add, edit, reset PIN, deactivate); devices (revoke); live tax and service example in settings. Date range picker with the five presets. Managers still land on `/menu`.
- Tests:
  - API 612 passing. The report tests use a seeded shop whose expected values were worked out by hand (including the order-discount allocation and margins). A mutation check confirmed they catch a broken remainder rule.
  - The isolation suite covers every new route. Reports that return only numbers are checked against A's own figures, computed with an explicit tenant filter.
  - Dashboard: 32 unit tests and 2 Playwright tests. The new one visits all 16 owner pages at 375 px, checks there is no horizontal scroll and checks the figures, then does a stock-in through the form.
- Run: `docker compose up -d --build --wait && pnpm --filter @zurupos/dashboard test:e2e`.
- Known issues / notes: the e2e tests still aren't in CI (they need the whole stack).

### M7 — 2026-11-18
- Done:
  - Dashboard signup page (linked from login), with an e2e test.
  - Demo seed `pnpm db:seed` (D-046): "Kopi Demo" with 15 ingredients, 10 items, 5 modifier groups with §7.1 effects, 2 presets, owner/manager/cashier/employee, a paired tablet, and 207 orders over 14 days. Stock matches its movement history afterwards; the orders are numbered 1..n per day.
  - `docs/USER_GUIDE.id.md`: owner setup guide in Bahasa Indonesia.
  - `docs/UAT.md`: the §17 checklist, with the automated evidence and what remains manual for each item.
  - Hardening:
    - CI now starts Mailpit for the worker test; without it the API job would have failed on GitHub.
    - New CI job runs the Playwright tests against the Docker stack.
    - No stray logging or TODOs in app code.
- Full regression (2026-11-18):
  - API 612 tests from a fresh test database.
  - Flutter 133, plus 2 against the live API.
  - Dashboard: 32 unit tests and 3 Playwright tests.
  - Lint, typecheck and formatting clean.
  - The debug APK builds.
- Known issues / notes:
  - The §17 UAT must be run on the real tablet and printers with the owner; the results table is in `docs/UAT.md`.
  - CI has still never run on GitHub (nothing pushed).
  - The Resend email provider has never sent a real email.
  - Deployment (`docs/DEPLOY.md`) is a later task and was not started.
  - Two local e2e runs within an hour hit the signup rate limit (`docker compose restart api` clears it).

### UAT round 1 — 2026-11-18 (tester, Galaxy S25 + Lenovo TB125FU, RPP02 Bluetooth)
- Fixed:
  - Bluetooth printing always failed: the plugin rejects a `Uint8List` without logging anything. Bytes are now sent as a plain list, and the app waits for the link to drain before closing. Verified on a real RPP02.
  - Signup and staff forms showed "Data tidak valid" for a weak PIN or password. They now say why, and the PIN rule is written under the field.
  - Payment provider *Lainnya* with a typed name (D-047).
  - Owner home now has the PRD's low-stock list and today's voids.
  - App settings: printers first; the sold-out list moved to its own searchable page. The paired-printer list has a reload button and reloads when you return from Android settings.
  - Unpair the device from the app (D-048, `DELETE /v1/device`).
  - The outbox worker (and the API) crashed when Postgres restarted. Idle pool errors are now handled and compose restarts the services.
- Answered (by design): negative stock (PRD), PINs not unique (SPEC §5.3), staff logout = *Ganti pengguna*. Tablet reports are deferred to the owner's decision.
- Tests: API 615, app 141 (1 skipped), dashboard e2e signup + reports pages.

### Deployment prepared — 2026-11-18 (not deployed)
- `deploy/`: production compose (Postgres, migrate, API, worker, dashboard, Caddy, nightly backup), Caddyfile for Cloudflare-fronted TLS, `env.prod.example`, `prod.sh`, `restore.sh` (D-049). How-to in `docs/DEPLOY.md`.
- Cashier release signing from `android/key.properties`; `apps/cashier/tool/build_release.sh <https url>`.
- Rehearsed locally:
  - The production stack over HTTPS with a self-signed certificate.
  - Browser signup through the real domain names: CORS, the `Secure` cookie and the CSP all work.
  - A spoofed `X-Forwarded-For` is ignored.
  - Backup, then `restore.sh check` and `replace`: the restored database keeps its owner, grants and forced RLS, and `zuru_app` sees no rows without a tenant.
  - Release APK: fails without a key, and is signed with the given key when one exists.
- The VPS was inspected read-only (Ubuntu 24.04, Docker; ports 80/443 taken by another stack). Nothing was deployed or changed there.
- Still the owner's steps: Cloudflare setup and origin certificate, Resend domain, the release keystore, `deploy/.env.prod`, pushing the commits so the server can pull them, then the deploy itself.

### Deployed — 2026-11-19
- `app.zurupos.com` and `api.zurupos.com` run on the VPS as stack `zurupos-prod`, at commit `6842fdc`, behind Cloudflare (Origin Rule → 9443). The commits were copied to the server with a git bundle; GitHub was not pushed.
- Checked through Cloudflare:
  - `/healthz` is ok.
  - HSTS and CSP are set on the dashboard.
  - Signup is off (404).
  - The real client IP reaches the API.
  - The login page works in a browser.
  - The worker started with Resend.
- Open:
  - Create the pilot shop (signup on briefly).
  - First real email (UAT 2, 10).
  - Release APK with the owner's key.
  - Off-server backup copies.
  - Cloudflare Web Analytics injects a beacon that the CSP blocks; turn the analytics off in Cloudflare or allow it in the Caddyfile.
- 2026-11-19 updates:
  - The wrong-password message.
  - Cloudflare Web Analytics allowed in the CSP.
  - All dashboard icons bundled; the production CSP had blocked the ones fetched from the Iconify API.
  - The pilot shop is registered and signup is closed again.
  - The server runs `fc79ebf`.

### 2026-11-20 (local; not on the server yet)
- From the owner: pushed to GitHub. The release APK builds. Forgot-password and invite emails arrive. Shop setup, printer tests, UAT and the dry run are in progress.
- Cashier app: a **Laporan** section for the owner only (D-051). It shows today or yesterday: total collected, orders and average order, gross sales to net sales, service charge and tax, per payment method, top 5 items and voids. It uses the existing owner report endpoints; the API still refuses other roles. Tests:
  - Widget tests: the figures, the yesterday switch, no section for manager, cashier or employee, and *Ganti pengguna* leaves the screen.
  - Business-date unit tests.
  - An integration test against the real API: the owner reads the day, a cashier gets 403.
- Backups (D-052): the nightly dump is copied to Cloudflare R2 (`R2_*` in `deploy/.env.prod`), and failed uploads are retried the next night. A Healthchecks.io ping fires after each run (`BACKUP_PING_URL`, with `/fail` on failure). Rehearsed locally with `rclone serve s3` in place of R2:
  - Upload works.
  - A wrong secret fails the run (exit 1, `/fail` ping), and the next run uploads the missed dump.
  - A dump fetched back from the bucket passes `restore.sh check`.
- Monitoring: DEPLOY.md now sets up UptimeRobot on `/healthz` and the dashboard, and Healthchecks.io for the backups. These are accounts the owner creates.
- Tests: app 147 (1 skipped) plus 3 against the live API.
- To go live: the R2 bucket, token and lifecycle rule, plus the two monitors (DEPLOY.md sections 3 and 4), then deploy these commits.
- Error reporting with Sentry (D-053), off until a DSN is set:
  - API: 500s with the request id, tenant, method and route; the worker reports crashed batches and emails that failed for good.
  - Dashboard: uncaught errors, with invite and reset tokens cut out of URLs.
  - Cashier app: crashes and unexpected errors (`SENTRY_DSN=<dsn> tool/build_release.sh ...`).
  - Never sent: bodies, cookies, tokens, query strings, IPs, emails or screenshots. Unit tests cover the scrubbers. A live check against a stand-in Sentry endpoint (API with Postgres stopped, dashboard in Chrome on an invite link) showed the expected tags and no secrets.
  - To turn it on: three Sentry projects and their DSNs (DEPLOY.md, "Error reporting").


### Deployed — 2026-11-22
- The landing page is live at `https://zurupos.com`; `www` redirects to it. Its main action is *Chat via Whatsapp* (0818-0690-7777).
- The server runs `1b544bc`, and only Caddy was restarted.
- A backup taken just before the update reached R2 (10 dumps in the bucket).
- Checked through Cloudflare:
  - CSP and headers are set, with no console errors on desktop or a 375 px phone.
  - `/healthz` is ok and the dashboard login loads.
- Open: the page shows no price yet (BRAND.md: no "starting from").

### Monitoring live — 2026-11-22
- Set up by the owner (D-052): a Healthchecks.io check for the nightly backup (`BACKUP_PING_URL` in `deploy/.env.prod`) and UptimeRobot monitors on `/healthz` and the dashboard login.
- Sentry: the API project receives events (test event from the server). An earlier 403 was a setting on the Sentry side. The test command is in DEPLOY.md, "Error reporting".

### Menu setup feedback — 2026-11-23 (deployed 2026-11-24)
- The menu page keeps the open category in the URL and for the session: the item page's back button, the sidebar and a reload reopen it.
- Add-on groups can be put on many items at once (D-054): *Pakai di menu* on each group opens the items by category with a tick-all per category; `PUT /v1/modifier-groups/:id/items` saves it in one transaction.
- Tests: API catalog + RLS suites (287), dashboard e2e 5 (new `menu-setup.spec.ts`).

### Release automation — 2026-11-23
- Done: `.github/workflows/cashier-release.yml` builds, signs and publishes the cashier APK to R2 (`dl.zurupos.com`) and a GitHub Release when a `cashier-v*` tag is pushed (D-055). `build_release.sh` passes extra args (`--build-name`, `--build-number`) to `flutter build apk`.
- Run: one-time setup and release steps in `docs/DEPLOY.md` §5, "Automatic release".
- Verified: the first tagged release built on GitHub and published to R2 (after fixing the signer-digest check for build-tools 37).
- Landing page footer links to the latest APK ("Unduh aplikasi kasir (Android)"). Goes live with the next server update (DEPLOY.md §6).

### New-owner guidance — 2026-11-24
- Done (D-056): setup checklist on Home (signup lands there), teaching empty states on the menu, modifier, ingredient, stock, discount and device pages, and (?) help tips on settings, ingredient, modifier, item, staff and discount forms. The user guide mentions both.
- Run: `pnpm --filter @zurupos/dashboard test` (checklist rules in `test/setup.test.ts`), `pnpm --filter @zurupos/dashboard test:e2e` (signup now expects Home with the checklist).
- Tests: dashboard unit 43, e2e 5.
- Deployed 2026-11-24 00:30 WIB (backup `zuru-20261124-0030.dump` first). The dashboard rebuild also shipped the 2026-11-23 menu setup changes.

### Build version — 2026-11-24
- Done (D-057): `deploy/prod.sh` names each build `YYYY.MM.DD-<sha>` from git and bakes it into the API and dashboard images; `/healthz` returns it, the dashboard shows it (sidebar footer, login page), and open tabs offer **Muat ulang** when the server runs a newer build. Sentry's release defaults to it.
- Run: `pnpm --filter @zurupos/dashboard test:e2e` (`version.spec.ts`), `pnpm --filter @zurupos/api test test/health.test.ts test/observability`. Verified on the local rehearsal stack.
- Deployed 2026-11-24 12:54 WIB (backup `zuru-20261124-1254.dump` first): `/healthz` and the dashboard report `2026.11.24-4b2fce6`. `SENTRY_RELEASE` is still set in the server's `deploy/.env.prod`, so Sentry keeps that value until it is emptied.
- 2026-11-24 13:37 WIB: deployed `2026.11.24-851308f` (help tips green and next to their labels; backup `zuru-20261124-1337.dump` first).

### User guide downloads — 2026-11-25
- Done (D-066): `zurupos.com/panduan/` with download buttons for the three user guide PDFs, hosted on R2 at `dl.zurupos.com/panduan/`. Footer link on all landing pages, sitemap entry. The sales deck stays off the site.
- Run: `cd apps/landing && python3 -m http.server 8765`, open `/panduan/`.
- Not live yet: upload the three PDFs to R2 (D-066), then deploy the landing page (DEPLOY.md §6).

### Navigation bar overlap — 2026-11-25
- Fixed (D-068): on Android 15+ the system navigation bar covered the bottom of the cashier app (modifier sheet *Tambah*, tablet *Bayar*, printer *Tes cetak*/*Simpan*, the end of long lists). The whole app now lays out above it.
- Run: `cd apps/cashier && flutter test test/widgets/system_insets_test.dart`.
- Tests: cashier 165 passed. Ships with the next cashier release (`cashier-v*` tag, DEPLOY.md §5); worth a look on the pilot tablet with 3-button navigation.

### Post-pilot reporting scope — 2026-11-25
- Done (docs only): PRD F15–F17 and roadmap, SPEC §12.4–12.6 and milestones R1–R3, D-069 to D-075. QR table ordering is deferred (D-069).
- D-075 (a fifth `auth.*` function for the report scheduler) approved by the user on 2026-11-25. The daily email is sent also on days without orders (owner's choice).

### R1 Operational heatmap — 2026-11-25
- Done: `GET /v1/reports/heatmap` (pure `domain/heatmap.ts`), dashboard *Laporan → Jam ramai* (`/reports/heatmap`) with 4/8/12-week presets, orders / net sales switch, insight sentence once every trading weekday has 3 weeks of data, rank-based shading.
- Run: `pnpm --filter @zurupos/api test test/domain/heatmap.test.ts test/reports test/rls`, `pnpm --filter @zurupos/dashboard test`, `pnpm --filter @zurupos/dashboard test:e2e e2e/reports-pages.spec.ts` (heatmap at 375 px).
- Tests: API 652 (heatmap unit 10, integration 7, route sweep), dashboard unit 55, reports e2e green. Checked by eye on the demo shop (desktop and 375 px, light and dark).
- Known issues: the pilot has under a week of data, so the page shows the "Data baru" banner for its first weeks. Deployed with R2.

### R2 Menu matrix — 2026-11-25
- Done: `GET /v1/reports/menu-matrix` (pure `domain/menu-matrix.ts`, signed `divRound` in `domain/decimal.ts`), dashboard *Laporan → Evaluasi menu* (`/reports/menu`, owner only): category picker, cost coverage line, *Andalan / Naikkan harga / Promosikan / Evaluasi* with the price-rise estimate, *HPP belum lengkap* list with links.
- Run: `pnpm --filter @zurupos/api test test/domain/menu-matrix.test.ts test/reports test/rls`, `pnpm --filter @zurupos/dashboard test`, `pnpm --filter @zurupos/dashboard test:e2e e2e/reports-pages.spec.ts`.
- Tests: API 677 (matrix unit 17, integration 6, route sweep incl. a foreign `category_id` → 404), dashboard unit 56, reports e2e green. Checked by eye on the demo shop at desktop and 375 px.
- Decisions made while building (SPEC §12.5): coverage below half is compared exactly, not on the rounded percentage; without `category_id` the API picks the best-selling category and returns the category list for the picker; a `no_sales` state.
- User guide: sections *Jam ramai* and *Evaluasi menu* added (`docs/USER_GUIDE.id.md` §9). The published guide PDFs (D-066) don't have them until regenerated and re-uploaded.
- Deployed 2026-11-25 18:25 WIB (backup `zuru-20261125-1822.dump` first, copied to R2): `/healthz` reports `2026.11.25-44783ec`. No migrations, no Caddy or landing changes.

### R3 Report emails — 2026-11-25
- Done: migrations `20261125100000_report_emails` (summary switches on `tenants`, append-only `report_email_runs` with RLS, `auth.report_schedule()` per D-075) and `20261125100100_outbox_report_kinds`; scheduler process `dist/scheduler/scheduler.js` (Compose service `scheduler`, as `zuru_app`, every 5 min) with pure `domain/report-schedule.ts`; templates `daily-summary.ts` / `weekly-summary.ts` with the API's IDR formatter (`outbox/templates/format.ts`); switches in Settings (API + dashboard); `restore.sh` stops the scheduler too; DEPLOY.md and the user guide updated.
- D-076 (found while reading the first weekly email): suggested price rises capped at about 10 % of the selling price per portion; this changes the deployed *Evaluasi menu* as well.
- Run: `pnpm --filter @zurupos/api test test/scheduler test/domain test/rls test/menu/settings.test.ts`; locally `docker compose up -d --build --wait` and watch `docker compose logs scheduler` plus Mailpit (:8025).
- Tests: API 713 (RLS suite 270 incl. the new table and the fifth definer function; scheduler integration 8; schedule 8 and template 7 unit), dashboard unit 56, e2e 6. Checked in Mailpit: the demo owner got the daily (empty day) and weekly emails, owner only.
- Known issues: the guide PDFs (D-066) don't have the R1–R3 sections yet.
- Deployed 2026-11-25 20:55 WIB (backup `zuru-20261125-2051.dump` first, copied to R2): `/healthz` reports `2026.11.25-b159ed4`; both migrations applied; `scheduler` healthy. First pass: 2 daily summaries for 24 Nov queued and sent by the worker, 2 weekly summaries for 16–22 Nov skipped (no orders), 0 failures.

### Busy-hours net sales readability — 2026-11-26
- Fixed (D-077): on **Jam ramai → Penjualan bersih** the cells were shaded but blank, so the report looked empty. They now show the rounded average (`45rb`, `1,2jt`), with a line explaining it. The data was always there; recipes and ingredients don't affect this report.
- Run: `pnpm --filter @zurupos/dashboard test` (`formatIdrShort` in `test/format.test.ts`), `pnpm --filter @zurupos/dashboard test:e2e reports-pages`.
- Tests: dashboard unit 72, e2e reports-pages passed.
- Deployed 2026-11-26 01:03 WIB as `2026.11.26-184a390` (backup `zuru-20261126-0102.dump` first). The build also carries the cashier nav-bar fix (D-068) in git, but tablets only get it with the next `cashier-v*` release.

### Guide PDFs refreshed — 2026-11-26
- Done (D-066): the source Claude Doc *Panduan Pengguna ZuruPOS* got sections D5 *Jam ramai*, D6 *Evaluasi menu* and D7 *Email ringkasan* (figures D11–D15 from the demo shop), two rows in the D2 report table, an *Email ringkasan* line in A2, and no *Buka laci kas* step or switch in A8/A13 (D-067). Parts 1 and 3 re-exported (part 2 unchanged) and uploaded over the same names on `dl.zurupos.com/panduan/`; `/panduan/` shows part 3 as 22 pages, 3.9 MB (`c570761`, pulled on the server).

### Online menu scoped — 2026-11-27
- Scoped after a brainstorm with the owner (D-078 to D-083): a public, read-only menu with a mini shop profile at `menu.zurupos.com/<slug>` (PRD F18–F19, SPEC §12.7), built as milestones O1 (data, images, dashboard) → O2 (public page, three templates) → O3 (view counts). Item photos are now allowed, for the online menu only (D-079). The sixth `auth.*` function, `auth.find_public_menu`, was approved by the user on 2026-11-27 (D-081).
- Not built yet. Deploying it later needs DNS for `menu.` and `media.`, an R2 bucket for media and its keys, set up by the user.

### O1 Online menu: data, images and dashboard — 2026-11-27 (local; not deployed)
- Done (SPEC §12.7, D-078 to D-087):
  - Migration `20261127100000_online_menu`: `media`, `menu_profiles`, `menu_slugs`, `menu_hours`, `menu_gallery`, `menu_views_daily` (ENABLE + FORCE RLS, composite FKs to `media`), and `items.show_online`, `is_recommended`, `photo_media_id`. DELETE only on `media`, `menu_hours`, `menu_gallery` (D-084). No new `SECURITY DEFINER` function, no new definer policy.
  - `apps/api/src/media/`: `MediaStore` with `local` (folder served under `/media/m/*`) and `s3` (R2, SigV4 via `aws4fetch`) drivers; the sharp pipeline (signature check, JPEG/PNG/WebP only, 40 MP, first frame, EXIF rotate, no metadata, WebP q80 variants per purpose, never upscaled); process → put → transaction → delete replaced objects after commit, or the new ones on failure.
  - `modules/online-menu`: `GET/PATCH /online-menu`, `PUT /online-menu/hours`, publish/unpublish, `PUT/DELETE /online-menu/logo|cover`, `POST /online-menu/gallery`, `DELETE /online-menu/gallery/:id`, `PUT/DELETE /items/:id/photo`; `show_online` and `is_recommended` via `PATCH /items/:id`. Slug rules and the reserved list (`reserved-slugs.ts`), limits under the `menu_profiles` row lock, audit entries, permissions `online_menu.manage` (owner) and `online_menu.items` (owner, manager).
  - Bootstrap unchanged (no photo fields; `menu_version` doesn't move for online-only changes, D-085). The cashier's availability response keeps its old fields.
  - Dashboard: *Menu online* (`/online-menu`, owner): status with publish switch, link and copy, QR PNG 1024 px and a printable A6 card (`/online-menu/card`), *Tampilan*, *Profil*, *Jam buka*, *Galeri*. The item page's *Menu online* card: photo, *Tampilkan online*, *Rekomendasi* n/5. Photos are shrunk in the browser first. id + en.
  - Seed: `kopi-demo`, unpublished, *Papan*, description, hours, three recommended items, no photos.
  - `.env.example`, `docker-compose.yml` (a `media` volume) and the production compose/env example have every `MEDIA_*` var and `MENU_PUBLIC_BASE_URL`; the dashboard CSP allows `MEDIA_PUBLIC_BASE_URL`.
- Run:
  - `pnpm db:migrate && pnpm db:migrate:test`
  - `pnpm --filter @zurupos/api test test/online-menu test/media test/rls` (or the whole suite)
  - `pnpm --filter @zurupos/dashboard test`; with the stack up, `pnpm --filter @zurupos/dashboard test:e2e e2e/online-menu.spec.ts`
- Tests: API 888 (online-menu 99: profile/slug/hours/publish/permissions 74, uploads 18, items/limits/bootstrap 7; media pipeline + stores 24; RLS suite 322 with the six new tables, composite-FK and slug-visibility checks, and the route sweep over the new routes, uploads sent as real multipart). Dashboard unit 117, e2e 8 (all specs). Cashier integration 3 against the rebuilt stack. Checked by eye at 375 px and desktop.
- Found while building: the API image runs as `node`, so a fresh `media` volume was root-owned and uploads failed with `EACCES` in Docker; the image now creates `/data/media` owned by `node`. If an old local `zurupos_media` volume exists, `docker volume rm zurupos_media` once.
- Known issues / not in O1: no public page yet (O2), so *Buka halaman* and the QR point at `localhost:3001`/`menu.zurupos.com`, which don't answer until O2; no live preview (O2) or views card (O3). Deploying O1 needs the `zurupos-media` R2 bucket, its custom domain and token first (DEPLOY.md §3); the API won't start without `MEDIA_PUBLIC_BASE_URL` and `MENU_PUBLIC_BASE_URL`. The user guide has no *Menu online* section yet.

### O2 Online menu: public page — 2026-11-27 (local; not deployed)
- Done (SPEC §12.7, D-081, D-082, D-088 to D-091):
  - Migration `20261127200000_find_public_menu`: `auth.find_public_menu(slug)`, the sixth reviewed definer function, returning only `tenant_id, current_slug` for a published menu of a shop with an active owner; SELECT-only `auth_definer_lookup` policies for `zuru_owner` on `menu_slugs` and `menu_profiles`.
  - API: `GET /v1/public/menus/:slug` (lookup → `moved` or a read-only `withTenantReadOnly` transaction through `public-menu/queries.ts`; closed response schemas; 120/min per IP; `no-store`) and `GET /online-menu/preview` (owner; unsaved template and colour).
  - `packages/menu-ui`: `MenuPage` with the fixed order (D-078), templates *Foto*, *Papan*, *Hangat* as token sets, `accent.ts` (OKLCH darkening to 4.5:1), today's hours in the shop's timezone, IDR formatter, id/en text, srcset, missing images left out, head data and JSON-LD.
  - `apps/menu` (Nuxt SSR, Compose `menu` on :3001): 15 s cache per slug, old slug or other case → 308 keeping `?s=qr`, `/` → 302 to the landing page, 404 page with `noindex`, title/description/canonical/Open Graph/Twitter/JSON-LD, language from `Accept-Language`, `Cache-Control: no-cache`, nonce CSP (D-088), local `/v1/public/*` proxy, `/healthz`.
  - Dashboard: live preview from `/online-menu/preview`, beside the form from 1280 px, behind *Pratinjau* below that.
  - Deploy config (not deployed): Caddy site `MENU_DOMAIN` (`/v1/public/*` → API, rest → menu), prod compose `menu` service, `MENU_DOMAIN` in `env.prod.example`, DEPLOY.md "Online menu page"; checked on the local rehearsal (page, headers, CSP, public route, media, root redirect). CI: a `menu` job and e2e per spec (D-091).
- Run:
  - `pnpm db:migrate && pnpm db:migrate:test`
  - `pnpm --filter @zurupos/api test test/public-menu test/rls`
  - `pnpm --filter @zurupos/menu-ui test`
  - `docker compose up -d --build --wait`, then `pnpm --filter @zurupos/dashboard test:e2e:each` (or one file: `test:e2e e2e/public-menu.spec.ts`); the page is at `http://localhost:3001/<slug>`.
- Tests: API 911 (RLS suite 331 incl. the sixth function, the public route skipped by the sweep and covered by #9, public reads in the pool test; public-menu 14), menu-ui 63 (accent with pale yellow, white, black and mid grey on all three backgrounds; server-rendered templates with no, some and all photos), dashboard unit 117, e2e 8 (all specs; `public-menu.spec.ts`: every template with no photos and all photos at 360 px and desktop, head and JSON-LD, 308 keeping `?s=qr`, page ~81 KB gz of the 150 KB budget, no console errors, 404 within 15 s of unpublishing).
- Found while building: the canonical and `og:url` became `undefined/<slug>` after hydration (private runtime config), fixed; *Hangat* thumbnails were squashed by the image reset, fixed; the e2e suite exceeded the signup limit in one run (D-091). `build-menu.spec.ts` timed out once on a dropdown and passed on every run since; the spec already notes that a closing dropdown can linger, so watch it in CI.
- Known issues / not in O2: no view counting (O3: beacon, `menu_views_daily`, *Dilihat* card, weekly email line). Deploying needs the `zurupos-media` bucket (O1) and the `menu.` DNS record and origin rule first (DEPLOY.md §3). The user guide has no *Menu online* section yet.

### O3 Online menu views — 2026-11-27
- Done (PRD F19, SPEC §12.7, D-083, D-092): `POST /v1/public/menus/:slug/views` (sendBeacon body, no CSRF header, always 204; bots, unpublished and unknown slugs never count; once per IP + user agent + slug per 30 min in memory; business date with the cutoff; 30/min per IP), `GET /online-menu/views?days=7|30|90` (owner), the beacon in the public page (`?s=qr` → `qr`, then dropped from the URL), the *Dilihat* card (today, last 7 vs previous 7, 30-day chart, QR/link split, "approximate" help tip), and one line in the weekly summary email while the menu is published.
- Run: `pnpm --filter @zurupos/api test test/public-menu test/rls test/scheduler`; with the stack up, `pnpm --filter @zurupos/dashboard test:e2e:each`.
- Tests: API 941 (views 29, RLS suite 332 incl. the views route compared against B's count), menu-ui 63, dashboard unit 117, e2e 8 (all specs).
- Known issues: the numbers are approximate by design; an API restart forgets the 30-minute window. The user guide has no *Menu online* section yet.

### Online menu deployed — 2026-11-27 19:30 WIB
- O1–O3 deployed as `2026.11.27-dbdee7d` (backup `zuru-20261127-1925.dump` first, copied to R2). Migrations `20261127100000_online_menu` and `20261127200000_find_public_menu` applied; `menu` service healthy; Caddy serves `menu.zurupos.com`.
- Checked live: `menu.zurupos.com/` → 302 to the landing page; unknown slug → 404 page and API 404; the menu CSP (nonce, images from `https://media.zurupos.com/`); the dashboard CSP allows the media domain; the API wrote a test object to the `zurupos-media` bucket, `media.zurupos.com` served it (`immutable`), and the API deleted it.
- Not done on production: no shop has published a menu yet. The owner's first publish is the real end-to-end check (DEPLOY.md, "Online menu page", step 5).
- 2026-11-27 23:35 WIB: deployed `2026.11.27-c376d45` (backup `zuru-20261127-2333.dump` first): the slug field's domain label no longer covers the typed slug.

### Guide refresh and automatic publishing — 2026-11-28 (local; not pushed)
- Done: `docs/USER_GUIDE.id.md` §10 *Menu online*; the Claude Doc got section A9 *Menu online* (figures A14–A19) and three *Masalah umum* rows; parts 1 (20 pages) and 3 (23 pages) re-exported. The *Dilihat* chart now opens on the newest day (`332f5ea`).
- Done (D-093): the guide PDFs are tracked in `docs/user/`; `.github/workflows/guide-publish.yml` uploads them to `dl.zurupos.com/panduan/` when they change on main (`Cache-Control: max-age=300`, no purge needed); `apps/landing/scripts/guide-meta.mjs` writes the page counts and sizes on `/panduan/`, and CI's new `landing` job checks them.
- Run: `node --test apps/landing/test/*.test.mjs`; `node apps/landing/scripts/guide-meta.mjs --check`.
- Before the first run: allow the `main` branch on the `production` environment (Settings → Environments → production → Deployment branches and tags → add `main`), since the workflow uses its R2 secrets.

### Landing legal pages and 404 — 2026-12-02 (local; not deployed)
- Done (D-094): `/kebijakan-privasi/` (privacy policy, UU PDP) and `/syarat-ketentuan/` (terms of service) in Bahasa, linked from the footer of every landing page and listed in the sitemap; `404.html` served by Caddy for unknown paths (`handle_errors 404`), with the landing security headers moved into a `(landing_headers)` snippet so the 404 carries the same CSP; new pages served `no-cache`. `apps/landing/test/pages.test.mjs` keeps pages, sitemap and Caddyfile in step.
- Run: `node --test apps/landing/test/*.test.mjs`; preview with `cd apps/landing && python3 -m http.server 8765`.
- Tests: landing 30.
- Known issues / open: the Caddyfile change wasn't run through Caddy here (no Docker in the agent's shell); check it on the local rehearsal (`ZURU_REHEARSAL=1 ... deploy/prod.sh up -d --build --wait`, then an unknown path on :9443 should return the 404 page with status 404). The pages need the legal entity name, address and a contact email, the owner's confirmation of the billing terms, and a lawyer's review (D-094). The dashboard and cashier app don't link them yet.

### Landing page catches up with the product — 2026-12-04 (local; not deployed)
- Done: a *Menu online, langsung dari kasir* section (PRD F18–F19); the cashier card mentions the sold-out toggle, the stock card stock-in, waste and stock count, the reports card the owner report on the cashier tablet (D-051); price list adds the online menu and nightly backups; *Terus terang saja* says the online menu is view only; FAQ adds *Apakah pelanggan bisa pesan dari menu online?* and *Apakah data kedai aman?* and points *Bagaimana cara mulai?* at the dashboard checklist and `/panduan/`. JSON-LD FAQ and description changed with it (D-059); sitemap `lastmod` for `/` updated.
- Run: `node --test apps/landing/test/*.test.mjs`; preview with `cd apps/landing && python3 -m http.server 8765`.
- Tests: landing 30. Checked by eye at 1280 px and 375 px, no console errors.
- To go live: deploy the landing page (DEPLOY.md §6).

### Online menu look, SEO and AI agents — 2026-12-05 (local; not deployed)
- Done (D-096): owners can set the page **background colour** and **text colour** (or keep the template's) and a **load animation** (*Tanpa animasi*, *Muncul perlahan*, *Naik*, *Berurutan*). Text stays at 4.5:1 whatever is picked (dark backgrounds get light text; an unreadable text pick is moved and the dashboard says which colour is used). Animations are CSS only, skip the cover and header, and are off under reduced motion. The dashboard's *Tampilan* card has the new fields, a *Putar ulang* button, and the preview follows the unsaved look without refetching. Migration `20261205100000_menu_look`.
- Done (D-097): semantic markup (`main`, named sections, `address`, `data` prices, gallery alt text), richer head and JSON-LD (`@id`, telephone, price range, logo, image size/alt, section URLs, `Vary: Accept-Language`), `/<slug>.md` Markdown copy for AI agents, `/llms.txt`, robots.txt keeps `/_data/` and `/v1/` out. User guide §10 *Tampilan* updated.
- Run: `pnpm db:migrate && pnpm db:migrate:test`; `pnpm --filter @zurupos/api test test/online-menu test/public-menu`; `pnpm --filter @zurupos/menu-ui test`; `pnpm --filter @zurupos/dashboard test`; with the stack up, `pnpm --filter @zurupos/dashboard test:e2e e2e/online-menu.spec.ts` and `e2e/public-menu.spec.ts`; then `curl localhost:3001/<slug>.md`.
- Tests: menu-ui 77 (palette over 223 backgrounds × 7 text colours × 3 templates; markdown; markup; JSON-LD), API 953 incl. the RLS suite (all pass except the Mailpit low-stock email test: no Mailpit in the sandbox), dashboard unit 125, e2e `online-menu` and `public-menu` (checked against a local Postgres 16 in the agent's sandbox; CI uses 17).
- Known issues / not done: no sitemap of all menus (needs a seventh definer function, D-097). The user guide PDFs weren't re-exported. To go live: deploy (migration first), then publish once and open `/<slug>.md` on `menu.zurupos.com`.

### Online menu modifiers and thumbs-up badge — 2026-12-05 (local; not deployed)
- Done (D-098): items with modifiers show *Lihat pilihan* with their group names; tapping opens a bottom sheet with every group, its options and `+Rp …` extra prices (native popover, works without JavaScript). The public payload carries the modifiers (names and extra prices only); the Markdown copy and JSON-LD (`menuAddOn`) list them too. Recommended items get a thumbs-up badge (named *Rekomendasi* for screen readers). User guide §10 updated.
- Run: `pnpm --filter @zurupos/api test test/public-menu`; `pnpm --filter @zurupos/menu-ui test`; with the stack up, `pnpm --filter @zurupos/dashboard test:e2e e2e/public-menu.spec.ts`.
- Tests: menu-ui 81, API public-menu + online-menu + RLS 483, dashboard unit 125, e2e `online-menu` and `public-menu` (sandbox, Postgres 16). No migration.
- Known issues: browsers older than 2024 (no `popover`) show the button but can't open the sheet; the user guide PDFs weren't re-exported.

### Cashier add feedback and Done screen *Tutup* — 2026-12-05 (local; not released)
- Done (D-099): item tiles show a count badge for items already in the cart and pop and flash on each add (light haptic too); the phone cart-bar badge pops. The Done screen has *Tutup* (back to the menu, closing the phone cart sheet); the auto-return now goes to the menu too; *Pesanan baru* is unchanged.
- Run: `cd apps/cashier && flutter pub get && flutter analyze && flutter test`.
- Tests: cashier 170 pass, 1 skipped (run by the owner on the Mac; `flutter analyze` clean for these files).
- Known issues: the animation's feel and the haptic still need a check on the real tablet; tablets get it with the next `cashier-v*` release.

### B1 Subscriptions: facts, status and usage counts — 2026-12-10 (local; not deployed)
- Done (SPEC §19, D-100, D-101):
  - CLAUDE.md rule 8: billing per SPEC §19 is in scope, one milestone at a time when the owner asks.
  - `domain/subscription-status.ts`: `subscriptionState(facts, today)` → status, coverage end, pause/end dates and `delete_after`; the only status computation.
  - Migration `20261210100000_subscriptions`: tenant tables `subscriptions`, `payment_claims`, `billing_events`, `tenant_daily_stats` (RLS as §3.2) and system tables `operators`, `operator_sessions`, `signup_invites`, `operator_log`. zuru_app restrictions of §19.4/§19.5 (restrictive insert policies, column privileges, no UPDATE on facts, events or claims). Backfill: every existing shop gets a 14-day trial from its business date on the day the migration runs, plus a `trial_started` event marked as a backfill in `note_internal`.
  - Signup creates the subscription (business date + 14 days, `ZURU-XXXX` reference code, retried on collision) and a `trial_started` event.
  - Usage counts written by the shop's own transactions: paid orders (order transaction), voids, staff PIN logins, device heartbeat (at most every 5 min per device).
  - SPEC §3 (3.1, 3.2, 3.5, 3.6 #3, #5, #10), §7.2, §7.3 and §19.4 amended in the same commits.
- Run:
  - `pnpm db:migrate && pnpm db:migrate:test`
  - `pnpm --filter @zurupos/api test test/billing test/domain/subscription-status.test.ts test/rls test/orders test/auth`
  - everything: `pnpm --filter @zurupos/api test` (needs Mailpit for `test/worker`)
- Tests: API 1042 (all pass, incl. the Mailpit email test): status 25, signup 6, usage counts 8, RLS suite 381 (new `billing.test.ts` 24; the new tables in the no-context, cross-tenant and catalog tests), the 20-order concurrency test and both `client_order_id` ×5 tests now also check one count per order. Lint, typecheck, `format:check` clean; API client unchanged (no route changes). Run against Postgres 16 in the agent's sandbox; CI uses 17. The backfill and the migration's rollback were checked by hand on the demo seed plus a second shop (Jayapura with cutoff 6, Makassar with 0).
- Known issues / not in B1: nothing reads the status yet; no shop is ever refused (B2). No `zuru_operator` role, operator auth, console or invites flow (B3): the operator tables exist but are empty and unreachable from the API. No promoters (B4). When deployed, every existing shop's trial ends 14 days after the deploy day; the operator corrects them by hand in B3, so until then nothing changes for shops.

### B2 Subscriptions: enforcement and the owner side — 2026-12-10 (local; deploy together with B3)
- Done (SPEC §19.3, §19.7, D-102, D-103):
  - **Free shops (D-102):** `free_since`/`free_until` facts and a *free* status (open-ended or until a date); migration `20261210200000_free_subscriptions`.
  - **Enforcement:** while paused or ended, new staff PIN logins (before the PIN check) and pairing (after the credentials) get `403 SUBSCRIPTION_PAUSED`/`SUBSCRIPTION_ENDED`; once ended only the owner can sign in to the dashboard; report emails and low-stock alerts stop. Orders and existing sessions are never checked; the online menu stays up (D-103).
  - **Owner side:** `GET /v1/billing`, `POST /v1/billing/claims` (one multipart request; server price; one pending claim; optional receipt photo re-encoded into a private store, `MEDIA_PRIVATE_*`). Dashboard *Langganan* page, a banner while past due/paused/ended, the ended guard (owner: *Langganan* and *Menu online*; manager: an "ended" screen).
  - **Reminders:** trial ending, coverage ending/ending today, past due day 1 and 7, paused, ended, from the scheduler, once per coverage end (`billing_email_runs`, migration `20261210300000_billing_emails`); `auth.report_schedule()` now lists every shop with an owner email.
  - **Cashier:** a notice on the staff picker while past due, a full-screen notice while paused or ended, a clear message when pairing is refused.
  - Privacy page updated (payment details, receipt photos kept 90 days, daily usage counts): **for the owner's review**. DEPLOY.md: the private R2 bucket and the bank details. Env: `MEDIA_PRIVATE_*`, `BILLING_*`.
- Run:
  - `pnpm db:migrate && pnpm db:migrate:test`
  - `pnpm --filter @zurupos/api test test/billing test/domain test/rls test/scheduler test/media`
  - with the stack up: `pnpm --filter @zurupos/dashboard test:e2e e2e/billing.spec.ts`
  - `cd apps/cashier && flutter pub get && flutter analyze && flutter test` (new `test/widgets/subscription_test.dart`)
- Tests: API 1144, all pass (incl. the Mailpit test; RLS suite with `billing_email_runs`); dashboard unit 127; e2e `billing` (375 px), and `menu-setup`, `online-menu`, `signup`, `build-menu`, `reports-pages`, `version` re-run with the banner layout; `public-menu` not run (needs the menu app on :3001). Landing 30. Postgres 16 in the agent's sandbox (CI uses 17). **Cashier tests not run** (no Flutter SDK in the sandbox).
- Known issues / not in B2: the *payment recorded* (*kuitansi*, needs the legal entity's name and address) and *claim rejected* emails, the 90-day photo deletion, *Gratiskan*/*Akhiri gratis* and *Turunkan menu online* come with the operator actions in B3. Until then a shop is made free, or its menu taken down, with a one-off SQL step. Deploy B2 together with B3: shops that existed before B1 have trials ending 14 days after B1 is deployed.


### B3 Subscriptions: the operator console — 2026-12-10 (local; deploying with B2)
- Done (SPEC §19.5, §19.6, §19.8, D-104):
  - **Role `zuru_operator`** (`db/init/01-operator-role.sh`, migration `20261211100000_operator_role`): the §19.5 grants and `operator_access` policies, receipt numbering and digest tables, nullable `outbox.tenant_id` for digests only; isolation suite additions.
  - **Operator API** (`pnpm --filter @zurupos/api operator`, :4100, `/op/v1`): email + password + TOTP sign-in, 12-hour Strict cookie, CSRF header and origin, rate limits; Ringkasan, Toko, Detail toko; the actions (add days, record payment with *kuitansi*, pause, resume, correct dates, end, *Gratiskan*, *Akhiri gratis*, yearly offer, *Turunkan menu online*), each with a before/after event and the owner's email; the claim queue with receipt photos and *Tolak*; invites.
  - **Invite signup:** works with `SIGNUP_ENABLED=false`; the dashboard's signup page reads `?undangan=`.
  - **Jobs** in the operator process: daily/weekly digests to `OPERATOR_EMAIL`, receipt photos deleted 90 days after the decision. **Deletion** of an ended shop's data from the server (`deploy/ops.sh delete-shop`).
  - **Console** `apps/operator` (:3002 locally, `ops.zurupos.com`), Bahasa and English.
  - Deploy: services `operator` and `operator-web`, Caddy `ops.` site, `deploy/ops.sh operator-role|operator-create|delete-shop`, DEPLOY.md "Operator console". CI job for the console.
- Run:
  - `pnpm db:migrate && pnpm db:migrate:test` (an existing volume needs the role first: `docker compose exec postgres sh /docker-entrypoint-initdb.d/01-operator-role.sh`)
  - `pnpm --filter @zurupos/api test test/operator test/billing test/rls`
  - console: `pnpm --filter @zurupos/api operator` + `pnpm --filter @zurupos/operator dev`; an account with `OPERATOR_NEW_PASSWORD=… pnpm --filter @zurupos/api operator:create you@example.com`
  - e2e: `pnpm --filter @zurupos/operator test:e2e` (API, operator API, dashboard and console running)
- Tests: API 1224, all pass (operator: TOTP 8, auth 21, actions 19, invites 4, jobs 5, deletion 4; RLS 410). Dashboard unit 127, e2e `signup` and `billing` re-run; console unit 2, e2e invite → signup → claim → accept → active. Lint, typecheck, `format:check` clean; API client regenerated (signup `invite`). Landing 30. Postgres 16 in the agent's sandbox (CI uses 17).
- Known issues / not in B3: promoters and commissions (B4); the invite's promoter can only be set by SQL until then. The *kuitansi* names "ZuruPOS" until the legal entity exists (`BILLING_ENTITY_*`). Digests for a day the job missed entirely are not caught up.

### B2 + B3 deployed — 2026-12-11
- Production runs `2026.12.11-593eb73` (API, dashboard, menu, operator API and console at `ops.zurupos.com`). DNS `A ops`, Proxied, and `ops.zurupos.com` in the Origin Rule. `zuru_operator` created with `deploy/ops.sh operator-role`; the first operator account with `deploy/ops.sh operator-create`.
- CI on `fb921a9` failed in `flutter analyze` (the void dialog still read the staff provider as a list); fixed in `593eb73`, CI green.
- **Outage, about 10 minutes, ~11:30 WIB:** the new API refused to start (`Missing required env var MEDIA_PRIVATE_S3_BUCKET`) because the new settings hadn't been added to `deploy/.env.prod` before `up`; Caddy and every site were down until they were. Since then: `deploy/ops.sh check-env` lists the settings `env.prod.example` has and `.env.prod` lacks, and DEPLOY.md §6 runs it (and `build`) before `up`.
- Still to do: make the shops that existed before B1 free, open-ended (D-104), from the console; release cashier `v0.2.5` (subscription notices).

### S1 Support access — 2026-12-11 (local; not deployed)
- Done (SPEC §20.1–§20.5, D-105, D-106):
  - **Migration** `20261211200000_support_access`: role `support` (no PIN, one per shop), tenant table `support_grants`, session kind `support` (grant, operator id and name), system table `support_handoffs`, `operators.name`, outbox kind `support_request`, the operator's new grants.
  - **Owner:** `GET/POST /v1/support-access[/grant|/extend|/revoke]`; the *Akses bantuan Zuru* card in Pengaturan (1/3/7/14/30 days, extend up to 30 days ahead, turn off, what Zuru can and can't do, last 10 sessions); a banner for owner and managers while on; *Riwayat perubahan* (`GET /v1/audit`, owner-only) with *Zuru Support (name)*.
  - **Support session:** `POST /v1/auth/support` spends a 60-second one-use handoff; 2 h or the grant's end; the grant is re-checked on every request; every audit entry carries the operator. Dashboard `/support/masuk`, the *Mode bantuan Zuru* bar with *Keluar*, `/support/selesai`. The support user is hidden from users, staff, picker and approver lists and refused by password, PIN and pairing.
  - **Console:** *Bantuan* column; shop card with *Buka toko*, *Minta akses* / *Minta perpanjangan* (email to the owner, once a day) and the grant history. Handoff rows are deleted a day after expiry by the operator job.
- Run:
  - `pnpm db:migrate && pnpm db:migrate:test`
  - `pnpm --filter @zurupos/api test test/support-access test/operator test/rls test/auth`
  - e2e (stack up incl. operator and console): `pnpm --filter @zurupos/operator test:e2e e2e/support-access.spec.ts`
  - an operator with a display name: `OPERATOR_NEW_NAME=Dewi OPERATOR_NEW_PASSWORD=… pnpm --filter @zurupos/api operator:create you@example.com`
- Tests: API full suite 1344/1345 (the one failure, Mailpit low-stock email, timed out under full parallel load and passes alone); S1 suites `test/support-access test/operator test/rls test/auth` 671 pass. Dashboard unit 127; console unit 2. E2E `support-access` (375 px) and `billing-flow` pass against the rebuilt stack. Lint, typecheck, `format:check` clean; API client regenerated. Postgres 16 locally (CI uses 17).
- Known issues / not in S1: the audit log shows an entry's data as raw `key: value` pairs (ISO times included); menu import (S2) and pre-filled invites (S3) not started.
- Deploy notes (when asked): run the migration; give the existing operator a name with `deploy/ops.sh operator-rename EMAIL NAME` (only the name changes; without one the email's local part shows).
- S1 review (2026-12-11): approved. Added `operator:rename` (name only, keeps password and authenticator). Follow-up for later: readable Bahasa for price change, recipe change and `support.*` entries in *Riwayat perubahan* (now raw `key: value`).


## S2 — Menu import (2026-12-11, approved 2026-12-12; not deployed)

Built: `.xlsx` reader/writer, per-sheet parsers and resolver (`apps/api/src/domain/menu-import/`), routes `GET /v1/menu-import/{template,export}`, `POST /v1/menu-import/{preview,apply}` (menu.manage), dashboard page *Impor menu* (`/menu/import`). D-107.
Tests: `pnpm --filter @zurupos/api test test/menu-import test/domain/menu-import test/rls`. Full API suite 1433 green; dashboard lint/typecheck clean.
E2E: `pnpm --filter @zurupos/dashboard test:e2e e2e/menu-import.spec.ts` (template download, bad row shown and not applied, Kopi Demo applied, re-upload warning, no sideways scroll at 375 px). Fixtures in `apps/dashboard/e2e/fixtures/`, regenerated with `pnpm --filter @zurupos/api exec tsx scripts/menu-import-fixtures.ts`.
- S2 review (2026-12-12): approved as built. S3 (pre-filled invites) not started.

### Help via WhatsApp — 2026-12-12 (deployed)
- *Bantuan via WhatsApp* in the dashboard sidebar footer and on the login-layout pages; opens a chat with ZuruPOS support with a prefilled message naming the shop (D-108).
- Tests: dashboard unit `test/links.test.ts` (128 total); lint, typecheck, `format:check` clean. Checked in the local stack on the login page and the signed-in sidebar.

### S1 + S2 + help via WhatsApp deployed — 2026-12-12
- Production runs `2026.12.12-89b4f3b` (restarted ~14:10 WIB, during opening hours, on the owner's go-ahead). Backup `zuru-20261212-1402.dump` taken first (copied to R2). Migration `20261211200000_support_access` applied; all services healthy, no API errors after the restart.
- `check-env` lists 9 settings absent from `.env.prod` (`BILLING_*`, `MEDIA_DRIVER`, `MENU_DOMAIN`, `SCHEDULER_POLL_MS`, `SENTRY_RELEASE`, `SITE_DOMAIN`); they were already absent on `593eb73` and the defaults work. Add them (even empty) to quiet the check.
- S2 shipped before its review, at the owner's request.
- Still to do: give the operator account a display name (`deploy/ops.sh operator-rename EMAIL NAME`); until then shops see the email's local part in support mode.

### S3 Pre-filled invites — 2026-12-12 (approved and deployed 2026-12-12)
- Migration `20261212100000_prefilled_invites`: `signup_invites` gains `shop_name`, `owner_name`, `owner_email`, `owner_phone`, `promoter_name`; `trial_days` 1–90; the `subscriptions` insert policy's cap moves to UTC date + 92 (still never free); outbox kind `signup_invite` with no tenant.
- Operator API: `POST /op/v1/invites` takes the shop and owner and emails the owner (Bahasa, link valid 7 days); `POST /op/v1/invites/:id/resend` and `/email` issue a new link and revoke the old one; the shop row shows the invite's promoter (D-109).
- API: `POST /v1/auth/invite` returns the signup page's fields; signup ignores any email but the invite's; `support_consent: true` adds a 7-day support grant with a `support.grant` audit entry (`at_signup`).
- Console: *Undangan* page is now *Daftarkan toko* (empty shop fields → a plain invite as before), with *Menunggu aktivasi* (Kirim ulang, Ubah email, Batalkan), and a *Promotor* column on *Toko*. Dashboard: signup filled in, email locked, consent box with what Zuru support can and can't do.
- Tests: `pnpm --filter @zurupos/api test test/operator test/rls test/auth` (new `test/operator/prefilled-invites.test.ts`, incl. the email in Mailpit); full API suite 1444 green; lint, typecheck, `format:check` clean.
- E2E: `pnpm --filter @zurupos/operator test:e2e e2e/prefilled-invite.spec.ts` (Daftarkan toko → email in Mailpit → signup at 375 px → trial 90 days with the promoter, support on). The billing e2e now expects a used link to be caught on page load.
- Known: running the console specs in one Playwright run can fail the second sign-in when both fall in the same 30 s TOTP step (one code is good once); run them one by one or `docker compose restart api` between.

### S3 deployed — 2026-12-12
- Production runs `2026.12.12-7c4b3f7` (restarted ~15:25 WIB, during opening hours, on the owner's go-ahead). Backup `zuru-20261212-1520.dump` taken first (copied to R2). Migration `20261212100000_prefilled_invites` applied; the subscriptions insert policy reads `+ 92` and keeps the "not free" conditions. All services healthy, no API, worker or operator errors after the restart; `POST /v1/auth/invite` answers `invite_invalid` for an unknown link.
- `check-env` still lists the same 9 optional settings as the S1/S2 deploy; S3 needs none.
- Not yet tried on production: a real pre-filled invite email in a real inbox (spam folder?), and *Ubah email* / *Kirim ulang* from the console.

