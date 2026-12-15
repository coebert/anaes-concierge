#!/usr/bin/env bash
# Disposable harness for migration 0015 (access_requests.updated_at).
# Rebuilds the live shape (BEFORE UPDATE set_updated_at trigger, no updated_at
# column), reproduces SQLSTATE 42703 on a decision, applies the migration twice
# (idempotence) and proves: truthful backfill, decisions untouched, trigger /
# policy / grants preserved, updates now work. Synthetic data only.
set -euo pipefail
PG=${PG:-$(nix build nixpkgs#postgresql_16 --no-link --print-out-paths | grep -v -- -man | head -1)}
if [ "$(id -u)" = 0 ]; then exec su nobody -s /bin/bash -c "PG=$PG bash $(readlink -f "$0")"; fi
export PATH="$PG/bin:$PATH"
HERE=$(cd "$(dirname "$0")" && pwd); ROOT="$HERE/../../.."
MIG=$( (ls "$ROOT"/drizzle/migrations/*_access_requests_updated_at.sql 2>/dev/null || ls "$ROOT"/drizzle/pending/0015_access_requests_updated_at.sql) | head -1)
D=$(mktemp -d /tmp/pgaccess.XXXX)
trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
LC_ALL=C LANG=C initdb --no-locale -E UTF8 -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55480 -c listen_addresses=''" -l "$D/log" start >/dev/null
H="psql -h $D -p 55480 -d postgres -U postgres -v ON_ERROR_STOP=1 -q -At"
$H <<'SQL'
CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE TYPE public.access_request_status AS ENUM ('pending','approved','declined');
CREATE TABLE public.access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, full_name text NOT NULL,
  message text, status public.access_request_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz, decided_by uuid,
  decision_notes text, email_enc bytea, email_hash bytea);
CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $f$ begin new.updated_at = now(); return new; end; $f$;
CREATE TRIGGER access_requests_set_updated_at BEFORE UPDATE ON public.access_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE public.access_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY p_admin ON public.access_requests FOR SELECT TO authenticated USING (false);
GRANT SELECT ON public.access_requests TO authenticated; GRANT ALL ON public.access_requests TO service_role;
INSERT INTO public.access_requests (id,email,full_name,status,created_at,decided_at,decided_by,decision_notes,email_enc) VALUES
 ('00000000-0000-0000-0000-000000000001','p@example.invalid','Pending P','pending','2026-01-01T10:00Z',NULL,NULL,NULL,'\x01'),
 ('00000000-0000-0000-0000-000000000002','a@example.invalid','Approved A','approved','2026-01-02T10:00Z','2026-01-05T12:00Z','00000000-0000-0000-0000-0000000000aa','ok','\x02'),
 ('00000000-0000-0000-0000-000000000003','d@example.invalid','Declined D','declined','2026-01-03T10:00Z','2026-01-06T12:00Z','00000000-0000-0000-0000-0000000000aa','no','\x03');
CREATE TABLE before AS SELECT * FROM public.access_requests;
SQL
fail=0; t() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: expected [$2] got [$3]"; fail=1; fi; }
out=$(psql -h "$D" -p 55480 -d postgres -U postgres -At 2>&1 <<'SQL' || true
\set VERBOSITY sqlstate
SET ROLE service_role;
UPDATE public.access_requests SET status='approved' WHERE id='00000000-0000-0000-0000-000000000001';
SQL
)
t "defect reproduced: decision update fails 42703" "ERROR:  42703" "$(echo "$out" | tail -1)"
snap() { $H -c "SELECT (SELECT string_agg(tgname||':'||tgenabled::text, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid='public.access_requests'::regclass AND NOT tgisinternal)||'|'||(SELECT string_agg(polname||':'||polcmd::text, ',') FROM pg_policy WHERE polrelid='public.access_requests'::regclass)||'|'||(SELECT relrowsecurity::text FROM pg_class WHERE oid='public.access_requests'::regclass)||'|'||(SELECT string_agg(grantee||':'||privilege_type, ',' ORDER BY grantee, privilege_type) FROM information_schema.role_table_grants WHERE table_name='access_requests' AND grantee<>'postgres')"; }
S0=$(snap)
apply() { sed '/--> statement-breakpoint/d' "$MIG" | $H --single-transaction >/dev/null; }
apply
t "trigger, policy, RLS and grants unchanged" "$S0" "$(snap)"
t "column is timestamptz, NOT NULL, default now()" "timestamp with time zone|NO|now()" "$($H -c "SELECT data_type||'|'||is_nullable||'|'||column_default FROM information_schema.columns WHERE table_name='access_requests' AND column_name='updated_at'")"
t "backfill = decided_at, else created_at" "3" "$($H -c "SELECT count(*) FROM public.access_requests WHERE updated_at = COALESCE(decided_at, created_at)")"
t "no existing value rewritten" "0" "$($H -c "SELECT count(*) FROM (SELECT id,email,full_name,message,status,created_at,decided_at,decided_by,decision_notes,email_enc,email_hash FROM public.access_requests EXCEPT SELECT * FROM before) x")"
apply
t "re-apply is a no-op (idempotent)" "3" "$($H -c "SELECT count(*) FROM public.access_requests WHERE updated_at = COALESCE(decided_at, created_at)")"
t "re-apply leaves trigger enabled and ACLs unchanged" "$S0" "$(snap)"
t "pending-only decision update now succeeds, once" "1,0" "$($H -c "SET ROLE service_role; WITH a AS (UPDATE public.access_requests SET status='approved', decided_at=now() WHERE id='00000000-0000-0000-0000-000000000001' AND status='pending' RETURNING 1), b AS (SELECT 1) SELECT (SELECT count(*) FROM a)::text" | tail -1),$($H -c "SET ROLE service_role; WITH a AS (UPDATE public.access_requests SET status='declined' WHERE id='00000000-0000-0000-0000-000000000001' AND status='pending' RETURNING 1) SELECT count(*) FROM a" | tail -1)"
t "trigger stamps updated_at on update" "t" "$($H -c "SELECT updated_at > now() - interval '1 minute' FROM public.access_requests WHERE id='00000000-0000-0000-0000-000000000001'")"
t "new rows default updated_at" "t" "$($H -c "INSERT INTO public.access_requests (email,full_name) VALUES ('n@example.invalid','New N') RETURNING updated_at IS NOT NULL" | head -1)"
[ $fail = 0 ] && echo "ALL PASSED" || { echo "FAILURES"; exit 1; }
