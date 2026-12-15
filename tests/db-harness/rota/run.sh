#!/usr/bin/env bash
# Run inside an empty, disposable PostgreSQL database. All test DDL is rolled back.
set -euo pipefail
cd "$(dirname "$0")/../../.."
{
 echo 'BEGIN;'
 cat tests/db-harness/rota/fixture.sql
 sed -n '/^CREATE OR REPLACE FUNCTION public._request_is_service_role()/,/^CREATE OR REPLACE FUNCTION public._request_is_active_admin()/p' drizzle/migrations/0007_definer_caller_identity.sql | sed '$d'
 cat <<'SQL'
REVOKE ALL ON FUNCTION public._request_is_service_role(), public._request_is_authenticated_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._request_is_service_role(), public._request_is_authenticated_user() TO service_role;
SQL
 cat drizzle/migrations/0013_duty_groups_and_checked_leave.sql
 cat tests/db-harness/rota/checks.sql
 echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 "${DISPOSABLE_DB_URL:?Supply an empty disposable database}"
