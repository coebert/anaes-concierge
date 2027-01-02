import { createServerFn } from "@tanstack/react-start";
import { requireActiveMember } from "@/lib/require-admin";
import { pagedSelect } from "@/lib/paged-select";
import { addDaysIso } from "@/features/leave/leave-count";
import { londonDateISO } from "@/lib/utils";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { MatrixLeave } from "@/features/cover-planning/matrix";
import {
  buildReviewDays,
  digestDays,
  REVIEW_DAYS,
  type OwnDutyRow,
  type OwnProfile,
  type PersonalReview,
} from "./model";

type Db = SupabaseClient<Database>;
/** Caller identity comes exclusively from verified server context; RLS stays
 * active. Rows from other doctors exist only as explicit links; none of
 * their identifiers, names, notes, reasons or contact data leave the server. */
export async function loadMyIntelligence(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<PersonalReview> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId))
    throw Error("Forbidden");
  const today = londonDateISO(now),
    prev = addDaysIso(today, -1),
    end = addDaysIso(today, REVIEW_DAYS - 1);
  const [duties, leave, profile] = await Promise.all([
    pagedSelect<OwnDutyRow>(
      "rota_assignments",
      "id,staff_id,session_date,session,duty_type,role_on_list,supervisor_id,attending_consultant_ids,theatre_session_id,list:theatre_sessions(id,session_date,session,theatre:theatres(name),specialty:specialties(name))",
      {
        client: db,
        filter: (q) =>
          q
            .gte("session_date", prev)
            .lte("session_date", end)
            .or(
              `staff_id.eq.${userId},attending_consultant_ids.cs.{${userId}},supervisor_id.eq.${userId}`,
            ),
        order: ["session_date", "id"],
        maxRows: 5000,
      },
    ),
    pagedSelect<MatrixLeave>(
      "leave_requests",
      "id,staff_id,start_date,end_date,half_day_start,half_day_end,status",
      {
        client: db,
        filter: (q) =>
          q
            .eq("staff_id", userId)
            .in("status", ["approved", "pending"])
            .lte("start_date", addDaysIso(end, 1))
            .gte("end_date", prev),
        order: ["start_date", "id"],
        maxRows: 5000,
      },
    ),
    db
      .from("profiles")
      .select("start_date,rotation_end_date,grade,ltft_days_off")
      .eq("id", userId)
      .maybeSingle(),
  ]);
  if (profile.error || !profile.data)
    throw Error("Your working-pattern details could not be loaded.");
  const days = buildReviewDays(duties, leave, profile.data as OwnProfile, userId, today);
  const digests = await digestDays(days, userId);
  return {
    today,
    end,
    days: days.map((d) => ({
      ...d,
      slots: Object.fromEntries(
        Object.entries(d.slots).map(([slot, entries]) => [
          slot,
          entries.map((e) => ({ ...e, key: "" })),
        ]),
      ) as typeof d.slots,
    })),
    digests,
    generatedAt: now.toISOString(),
  };
}

export const getMyIntelligence = createServerFn({ method: "POST" })
  .middleware([requireActiveMember])
  .handler(({ context }) => loadMyIntelligence(context.supabase, context.userId));
