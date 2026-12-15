-- access_requests has had a BEFORE UPDATE trigger (access_requests_set_updated_at
-- -> public.set_updated_at()) but no updated_at column, so every UPDATE failed
-- with 42703 'record "new" has no field "updated_at"' and no request could be
-- approved or declined. Additive and idempotent: adds the column the trigger
-- expects. The trigger, policies, grants, encryption columns and every existing
-- value (including recorded decisions) are left as they are.
ALTER TABLE public.access_requests ADD COLUMN IF NOT EXISTS updated_at timestamptz;
--> statement-breakpoint
-- The trigger would stamp now() on the backfill, so it is switched off for this
-- one statement (same transaction) to keep historical rows truthful: the last
-- real change to a request is its decision, or its creation if undecided.
ALTER TABLE public.access_requests DISABLE TRIGGER access_requests_set_updated_at;
--> statement-breakpoint
UPDATE public.access_requests
   SET updated_at = COALESCE(decided_at, created_at)
 WHERE updated_at IS NULL;
--> statement-breakpoint
ALTER TABLE public.access_requests ENABLE TRIGGER access_requests_set_updated_at;
--> statement-breakpoint
ALTER TABLE public.access_requests ALTER COLUMN updated_at SET DEFAULT now();
--> statement-breakpoint
ALTER TABLE public.access_requests ALTER COLUMN updated_at SET NOT NULL;
