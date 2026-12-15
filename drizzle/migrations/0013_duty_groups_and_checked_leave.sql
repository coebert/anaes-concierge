-- Apply before the new duty and approval screens. No live dates are populated by this migration.
-- Membership is a positive, dated decision. Never infer it from grade or a previous assignment.
CREATE TABLE public.rota_group_days (
  staff_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  duty_date date NOT NULL,
  duty_group text NOT NULL CHECK (duty_group IN ('sho_oncall','registrar_oncall')),
  confirmed_by uuid NOT NULL DEFAULT auth.uid(),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id,duty_date)
);
CREATE INDEX rota_group_days_by_date ON public.rota_group_days (duty_date,staff_id);
ALTER TABLE public.rota_group_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rota_group_days FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.rota_group_days FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT (staff_id,duty_date,duty_group), DELETE ON public.rota_group_days TO authenticated;
CREATE POLICY coordinator_group_days ON public.rota_group_days FOR ALL TO authenticated
USING (public.is_app_member(auth.uid()) AND public.current_user_is_coordinator_or_admin())
WITH CHECK (public.is_app_member(auth.uid()) AND public.current_user_is_coordinator_or_admin()
            AND confirmed_by = auth.uid());

CREATE FUNCTION public.guard_group_day() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('rota.group:'||OLD.staff_id::text, 0));
    IF EXISTS (SELECT 1 FROM public.rota_assignments a
      WHERE a.staff_id=OLD.staff_id AND a.session_date=OLD.duty_date
        AND a.duty_type IN ('sho_oncall','registrar_oncall')) THEN
      RAISE EXCEPTION 'Review assigned on-call work before clearing this group.';
    END IF;
    RETURN OLD;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rota.group:'||NEW.staff_id::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
    WHERE p.id=NEW.staff_id AND p.active AND p.left_at IS NULL
      AND (p.start_date IS NULL OR p.start_date<=NEW.duty_date)
      AND ((p.grade='trainee' AND (p.rotation_end_date IS NULL OR p.rotation_end_date>=NEW.duty_date))
           OR (p.grade='sas' AND NEW.duty_group='registrar_oncall'))) THEN
    RAISE EXCEPTION 'Check grade, start date and rotation end date.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rota_assignments a
    WHERE a.staff_id=NEW.staff_id AND a.session_date=NEW.duty_date
    AND a.duty_type IN ('sho_oncall','registrar_oncall') AND a.duty_type::text<>NEW.duty_group) THEN
    RAISE EXCEPTION 'An existing duty conflicts with this group. Review assignments first.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_group_day() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER check_rota_group_day BEFORE INSERT OR DELETE ON public.rota_group_days
  FOR EACH ROW EXECUTE FUNCTION public.guard_group_day();

-- Check interactive assignments at write time as well as filtering the picker.
-- Only the verified service feed may import unconfirmed source records.
CREATE FUNCTION public.guard_manual_on_call() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.duty_type NOT IN ('sho_oncall','registrar_oncall') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND ROW(OLD.staff_id,OLD.session_date,OLD.session,OLD.duty_type)
    IS NOT DISTINCT FROM ROW(NEW.staff_id,NEW.session_date,NEW.session,NEW.duty_type) THEN RETURN NEW; END IF;
  -- The existing identity helpers are service-only. In these invoker functions,
  -- check the same signed claims and switched role without widening their ACLs.
  IF coalesce(auth.role(), '') = 'service_role'
      AND coalesce(current_setting('role', true), '') = 'service_role'
      AND NEW.source='clwrota' THEN RETURN NEW; END IF;
  IF NOT (auth.uid() IS NOT NULL
      AND coalesce(auth.role(), '') = 'authenticated'
      AND coalesce(current_setting('role', true), '') = 'authenticated'
      AND coalesce(public.is_app_member(auth.uid()),false)
      AND coalesce(public.current_user_is_coordinator_or_admin(),false)) THEN
    RAISE EXCEPTION 'Coordinator access required.' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rota.group:'||NEW.staff_id::text, 0));
  PERFORM 1 FROM public.rota_group_days g JOIN public.profiles p ON p.id=g.staff_id
    WHERE g.staff_id=NEW.staff_id AND g.duty_date=NEW.session_date
      AND g.duty_group=NEW.duty_type::text AND p.active AND p.left_at IS NULL
      AND (p.start_date IS NULL OR p.start_date<=NEW.session_date)
      AND ((p.grade='trainee' AND (p.rotation_end_date IS NULL OR p.rotation_end_date>=NEW.session_date))
        OR (p.grade='sas' AND NEW.duty_type='registrar_oncall'));
  IF NOT FOUND THEN RAISE EXCEPTION 'Confirm the correct on-call group for this doctor and date.'; END IF;
  IF EXISTS (SELECT 1 FROM public.rota_assignments a WHERE a.staff_id=NEW.staff_id
    AND a.session_date=NEW.session_date AND a.duty_type IN ('sho_oncall','registrar_oncall')
    AND a.id<>NEW.id AND (a.duty_type<>NEW.duty_type OR a.session=NEW.session)) THEN
    RAISE EXCEPTION 'On-call group conflict or duplicate assignment.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.leave_requests l WHERE l.staff_id=NEW.staff_id AND l.status='approved'
    AND EXISTS (
       SELECT 1 FROM (VALUES
          (NEW.session_date, CASE WHEN NEW.session='am' THEN 'am' ELSE 'pm' END),
          (CASE WHEN NEW.session='night' THEN NEW.session_date+1 END, 'am')
       ) AS part(day,half)
       WHERE part.day BETWEEN l.start_date AND l.end_date
          AND (part.day<>l.start_date OR l.half_day_start IS NULL OR l.half_day_start::text=part.half)
          AND (part.day<>l.end_date OR l.half_day_end IS NULL OR l.half_day_end::text=part.half)
     )) THEN
    RAISE EXCEPTION 'Approved leave overlaps this slot or its morning handover.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_manual_on_call() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER check_manual_on_call BEFORE INSERT OR UPDATE OF staff_id,duty_type,session_date,session
  ON public.rota_assignments FOR EACH ROW EXECUTE FUNCTION public.guard_manual_on_call();

-- The coordinator's checked path retains normal RLS, encryption and decision-stamping triggers.
-- The request version and exact duty versions must still match when approval is recorded.
CREATE FUNCTION public.approve_checked_leave(p_id uuid,p_version timestamptz,p_duties jsonb,
    p_notes text,p_cost numeric) RETURNS TABLE (
  id uuid,status public.leave_status,decided_at timestamptz,decided_by uuid,decision_notes text,reserve_listed_at timestamptz
) LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE r public.leave_requests%ROWTYPE;
BEGIN
  IF NOT (auth.uid() IS NOT NULL
      AND coalesce(auth.role(), '') = 'authenticated'
      AND coalesce(current_setting('role', true), '') = 'authenticated' AND coalesce(public.is_app_member(auth.uid()),false)
       AND coalesce(public.current_user_is_coordinator_or_admin(),false)) THEN
    RAISE EXCEPTION 'Coordinator access required.' USING ERRCODE='42501';
  END IF;
  IF p_duties IS NULL OR jsonb_typeof(p_duties)<>'array' OR p_cost<0 THEN
    RAISE EXCEPTION 'Invalid approval inputs.';
  END IF;
  SELECT l.* INTO r FROM public.leave_requests l WHERE l.id=p_id AND l.status='pending'
      AND l.staff_id<>auth.uid() AND l.updated_at=p_version FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request unavailable or changed. Reload the queue.'; END IF;
  -- Serialise this check with manual on-call assignments for the same doctor.
  PERFORM pg_advisory_xact_lock(hashtextextended('rota.group:'||r.staff_id::text, 0));
  RETURN QUERY
  WITH actual AS (
    SELECT a.id,a.updated_at FROM public.rota_assignments a WHERE a.staff_id=r.staff_id
     AND a.session_date BETWEEN r.start_date-1 AND r.end_date
     AND EXISTS (
       SELECT 1 FROM (VALUES
          (a.session_date, CASE WHEN a.session='am' THEN 'am' ELSE 'pm' END),
          (CASE WHEN a.session='night' THEN a.session_date+1 END, 'am')
       ) AS part(day,half)
       WHERE part.day BETWEEN r.start_date AND r.end_date
          AND (part.day<>r.start_date OR r.half_day_start IS NULL OR r.half_day_start::text=part.half)
          AND (part.day<>r.end_date OR r.half_day_end IS NULL OR r.half_day_end::text=part.half)
     )
  ), reviewed AS (
    SELECT d.id,d.updated_at FROM jsonb_to_recordset(p_duties) AS d(id uuid,updated_at timestamptz)
  )
  UPDATE public.leave_requests l SET status='approved',decision_notes=p_notes,
     study_cost_gbp=CASE WHEN l.type='study' THEN p_cost ELSE l.study_cost_gbp END
   WHERE l.id=p_id AND l.status='pending' AND l.updated_at=p_version
     AND NOT EXISTS((TABLE actual EXCEPT ALL TABLE reviewed) UNION ALL (TABLE reviewed EXCEPT ALL TABLE actual))
   RETURNING l.id,l.status,l.decided_at,l.decided_by,l.decision_notes,l.reserve_listed_at;
  IF NOT FOUND THEN RAISE EXCEPTION 'Duties changed. Recheck cover before approving.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.approve_checked_leave(uuid,timestamptz,jsonb,text,numeric) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.approve_checked_leave(uuid,timestamptz,jsonb,text,numeric) TO authenticated;
