-- Disposable empty database ONLY. Stand-ins for membership and existing user tables.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
create function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('test.jwt_role', true), ''), current_setting('role'))$$;
create function public.is_app_member(uuid) returns boolean language sql stable as $$select $1 is not null$$;
create function public.current_user_is_coordinator_or_admin() returns boolean language sql stable as $$select auth.uid()='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'::uuid$$;
create type public.leave_status as enum ('pending','approved','rejected','cancelled');
create type public.session_half as enum ('am','pm','eve','night');
create type public.duty_type as enum ('theatre','spa','sho_oncall','registrar_oncall');
create type public.rota_source as enum ('manual','clwrota');
create table public.profiles(id uuid primary key,grade text,active boolean default true,left_at timestamptz,start_date date,rotation_end_date date);
create table public.rota_assignments(id uuid primary key default gen_random_uuid(), staff_id uuid, session_date date,session public.session_half,duty_type public.duty_type,source public.rota_source default 'manual',updated_at timestamptz default now());
create table public.leave_requests(id uuid primary key default gen_random_uuid(),staff_id uuid,start_date date,end_date date,half_day_start public.session_half,half_day_end public.session_half,status public.leave_status default 'pending',type text default 'annual',decision_notes text,decided_at timestamptz,decided_by uuid,reserve_listed_at timestamptz,study_cost_gbp numeric,updated_at timestamptz default now());
grant usage on schema public,auth to authenticated,service_role;
grant select on public.profiles,public.leave_requests,public.rota_assignments to authenticated,service_role;
grant update on public.leave_requests to authenticated;
grant insert,update on public.rota_assignments to authenticated,service_role;
insert into profiles(id,grade,rotation_end_date) values
 ('11111111-1111-4111-8111-111111111111','trainee','2027-01-31'),
 ('22222222-2222-4222-8222-222222222222','trainee','2027-01-31'),
 ('33333333-3333-4333-8333-333333333333','sas',null);
insert into leave_requests(id,staff_id,start_date,end_date,updated_at) values
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111','2026-12-15','2026-12-15','2026-12-10 12:00Z');
set test.actor='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
