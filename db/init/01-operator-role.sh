#!/bin/sh
# zuru_operator, the operator console's database role (SPEC §19.5, B3, D-104).
# Runs as the Postgres superuser: on a fresh volume right after 00-roles.sh,
# and by hand on an existing one before the first update with B3
# (`deploy/ops.sh operator-role` in production; DEPLOY.md). Idempotent.
set -eu

ZURU_DATABASES="${ZURU_DATABASES:-zuru zuru_test}"
: "${ZURU_OPERATOR_PASSWORD:?}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v pw="$ZURU_OPERATOR_PASSWORD" <<'SQL'
-- No BYPASSRLS, owns nothing, not a member of zuru_owner: RLS applies to it,
-- and the operator_access policies decide what it sees (§19.5).
select format('create role zuru_operator login nosuperuser nobypassrls nocreatedb nocreaterole password %L', :'pw')
where not exists (select 1 from pg_roles where rolname = 'zuru_operator')
\gexec
alter role zuru_operator password :'pw';
SQL

for db in $ZURU_DATABASES; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v db="$db" <<'SQL'
select format('grant connect on database %I to zuru_operator', :'db')
where exists (select 1 from pg_database where datname = :'db')
\gexec
SQL
done
