CREATE TABLE public.rota_planning_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('annual_leave','study_leave','not_on_call')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  study_start text,
  study_end text,
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  withdrawn_at timestamptz,
  withdrawn_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  CHECK (end_date - start_date BETWEEN 0 AND 365),
  CHECK ((study_start IS NULL AND study_end IS NULL) OR (kind='study_leave' AND study_start IS NOT NULL AND study_end IS NOT NULL AND study_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND study_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND study_start < study_end))
);
CREATE UNIQUE INDEX rota_planning_exact_active ON public.rota_planning_requests(staff_id,kind,start_date,end_date) WHERE withdrawn_at IS NULL;
CREATE INDEX rota_planning_future ON public.rota_planning_requests(end_date, id) WHERE withdrawn_at IS NULL;
REVOKE ALL ON TABLE public.rota_planning_requests FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.rota_planning_requests TO service_role;
GRANT UPDATE (withdrawn_at,withdrawn_by) ON TABLE public.rota_planning_requests TO service_role;
ALTER TABLE public.rota_planning_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rota_planning_requests FORCE ROW LEVEL SECURITY;