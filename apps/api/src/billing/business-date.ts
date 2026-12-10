// The shop's current business date in SQL (SPEC §12.1): the date at the shop's
// timezone, shifted back by its cutoff hour. `tenants` is the alias of the
// tenants row in the surrounding query. Billing and usage counts use it so every
// billing date is the shop's own (D-101).
import { sql } from 'kysely'

export const shopToday = (tenants: string) =>
  sql<string>`((now() at time zone ${sql.ref(`${tenants}.timezone`)}) - make_interval(hours => ${sql.ref(
    `${tenants}.business_day_cutoff_hour`,
  )}))::date`
