set role authenticated;
do $$begin
 if has_function_privilege('authenticated','public._request_is_service_role()','EXECUTE')
 OR has_function_privilege('authenticated','public._request_is_authenticated_user()','EXECUTE') THEN
   raise exception 'fixture granted a service-only helper';
 end if;
end $$;
insert into rota_group_days(staff_id,duty_date,duty_group) values
 ('11111111-1111-4111-8111-111111111111','2026-12-14','sho_oncall'),
 ('22222222-2222-4222-8222-222222222222','2026-12-14','registrar_oncall');
insert into rota_assignments(id,staff_id,session_date,session,duty_type,updated_at) values
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','2026-12-14','night','sho_oncall','2026-12-11 10:00Z');
-- Expected failures use distinct SQLSTATEs from the assertion itself.
do $$
declare staff uuid:='11111111-1111-4111-8111-111111111111';
  request uuid:='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  revision timestamptz:='2026-12-10 12:00Z';
  reviewed jsonb:='[{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","updated_at":"2026-12-11T10:00:00Z"}]';
begin
 begin
   update rota_assignments set staff_id='22222222-2222-4222-8222-222222222222' where staff_id=staff;
   raise exception 'cross-group swap accepted' using errcode='23514';
 exception when raise_exception then null; end;
 begin
   insert into rota_group_days(staff_id,duty_date,duty_group) values (staff,'2027-02-01','sho_oncall');
   raise exception 'rotation end missed' using errcode='23514';
 exception when raise_exception then null; end;
 begin
   insert into rota_group_days(staff_id,duty_date,duty_group) values ('33333333-3333-4333-8333-333333333333','2026-12-14','sho_oncall');
   raise exception 'wrong grade accepted' using errcode='23514';
 exception when raise_exception then null; end;
 begin
   delete from rota_group_days where staff_id=staff;
   raise exception 'assigned group removed' using errcode='23514';
 exception when raise_exception then null; end;
 begin
   insert into rota_assignments(staff_id,session_date,session,duty_type) values(staff,'2026-12-15','night','sho_oncall');
   raise exception 'missing group accepted' using errcode='23514';
 exception when raise_exception then null; end;
 begin
   perform 1 from approve_checked_leave(request,revision,'[]',null,null);
   raise exception 'overnight omission accepted' using errcode='23514';
 exception when raise_exception then null; end;
 begin
   perform 1 from approve_checked_leave(request,revision+'1 day'::interval,reviewed,null,null);
   raise exception 'stale request accepted' using errcode='23514';
 exception when raise_exception then null; end;
 begin
   perform 1 from approve_checked_leave(request,revision,jsonb_set(reviewed,'{0,updated_at}','"2026-12-10T09:00:00Z"'),null,null);
   raise exception 'stale assignments accepted' using errcode='23514';
 exception when raise_exception then null; end;
 perform 1 from approve_checked_leave(request,revision,reviewed,'Reviewed handover',null);
 if not exists(select from leave_requests where id=request and status='approved') then raise exception 'approval missing';end if;
 begin
   perform 1 from approve_checked_leave(request,revision,reviewed,null,null);
   raise exception 'repeat approval accepted' using errcode='23514';
 exception when raise_exception then null; end;
 insert into rota_group_days(staff_id,duty_date,duty_group) values(staff,'2026-12-15','sho_oncall');
 begin
   insert into rota_assignments(staff_id,session_date,session,duty_type) values(staff,'2026-12-15','am','sho_oncall');
   raise exception 'leave clash accepted' using errcode='23514';
 exception when raise_exception then null; end;
end $$;
-- A PM-only absence does not block the previous night's handover or an AM shift.
reset role;
insert into leave_requests(id,staff_id,start_date,end_date,half_day_start,status) values
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','22222222-2222-4222-8222-222222222222','2026-12-15','2026-12-15','pm','approved');
set role authenticated;
insert into rota_group_days(staff_id,duty_date,duty_group) values
 ('22222222-2222-4222-8222-222222222222','2026-12-15','registrar_oncall');
insert into rota_assignments(staff_id,session_date,session,duty_type) values
 ('22222222-2222-4222-8222-222222222222','2026-12-14','night','registrar_oncall');
do $$begin
 begin
   insert into rota_assignments(staff_id,session_date,session,duty_type) values
     ('22222222-2222-4222-8222-222222222222','2026-12-15','eve','registrar_oncall');
   raise exception 'PM leave missed' using errcode='23514';
 exception when raise_exception then null; end;
end $$;
reset role;
update leave_requests set half_day_start=null, half_day_end='am' where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
delete from rota_assignments where staff_id='22222222-2222-4222-8222-222222222222';
set role authenticated;
do $$begin
 begin
   insert into rota_assignments(staff_id,session_date,session,duty_type) values
     ('22222222-2222-4222-8222-222222222222','2026-12-14','night','registrar_oncall');
   raise exception 'next morning leave missed' using errcode='23514';
 exception when raise_exception then null; end;
end $$;
insert into rota_assignments(staff_id,session_date,session,duty_type) values
 ('22222222-2222-4222-8222-222222222222','2026-12-15','pm','registrar_oncall');
-- Spoofing the service JWT claim while switched to authenticated must not bypass the guard.
set test.jwt_role='service_role';
do $$begin
 begin
  insert into rota_assignments(staff_id,session_date,session,duty_type,source) values
   ('11111111-1111-4111-8111-111111111111','2026-12-16','night','sho_oncall','clwrota');
  raise exception 'forged service claim accepted' using errcode='23514';
 exception when insufficient_privilege then null; end;
end $$;
reset test.jwt_role;
set test.actor='11111111-1111-4111-8111-111111111111';
do $$begin
 if exists(select from rota_group_days) then raise exception 'other staff can see confirmations';end if;
 begin
   insert into rota_group_days(staff_id,duty_date,duty_group) values(auth.uid(),'2026-12-16','sho_oncall');
   raise exception 'self-confirmation allowed' using errcode='23514';
 exception when insufficient_privilege then null;end;
 begin
   perform 1 from approve_checked_leave('cccccccc-cccc-4ccc-8ccc-cccccccccccc',now(),'[]',null,null);
   raise exception 'approval allowed' using errcode='23514';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set role service_role;
insert into rota_assignments(staff_id,session_date,session,duty_type,source)
 values ('11111111-1111-4111-8111-111111111111','2026-12-16','night','sho_oncall','clwrota');
reset role;
