import { addDaysIso } from "@/features/leave/leave-count";
import { pagedSelect } from "@/lib/paged-select";
import type { MatrixLeave } from "@/features/cover-planning/matrix";
import { validWindow, type Person, type Plan, type Allowance, type WorkloadDuty } from "./model";

/** Existing signed-in member RLS only. Explicit fields, stable pages, bounded
 * range; never read leave categories, notes, free-text on-call commitments or pay.
 */
export async function loadWorkloadEquity(start: string, end: string) {
  if (!validWindow(start, end)) throw Error("Choose a valid range of up to 366 days.");
  const [people, plans, allowances, leave, duties] = await Promise.all([
    pagedSelect<Person>(
      "profiles",
      "id,full_name,grade,training_level,active,start_date,left_at,rotation_end_date",
      {
        filter: (q) => q.eq("active", true).in("grade", ["consultant", "sas", "trainee"]),
        order: ["id"],
      },
    ),
    pagedSelect<Plan>(
      "job_plans",
      "id,staff_id,valid_from,valid_to,total_pas,dcc_pas,spa_pas,ltft,ltft_percentage",
      {
        filter: (q) => q.lte("valid_from", end).or("valid_to.is.null,valid_to.gte." + start),
        order: ["valid_from", "id"],
      },
    ),
    pagedSelect<Allowance>("leave_allowances", "id,staff_id,leave_year_start,ltft_fraction", {
      filter: (q) =>
        q.gte("leave_year_start", addDaysIso(start, -366)).lte("leave_year_start", end),
      order: ["leave_year_start", "id"],
    }),
    pagedSelect<MatrixLeave>(
      "leave_requests",
      "id,staff_id,start_date,end_date,half_day_start,half_day_end,status",
      {
        filter: (q) => q.eq("status", "approved").lte("start_date", end).gte("end_date", start),
        order: ["start_date", "id"],
        maxRows: 25000,
      },
    ),
    pagedSelect<WorkloadDuty>(
      "rota_assignments",
      "id,staff_id,session_date,session,duty_type,role_on_list,extra_type,is_non_sag,theatre_session_id,attending_consultant_ids,theatre_sessions:theatre_session_id(is_non_sag,theatres:theatre_id(kind))",
      {
        filter: (q) => q.gte("session_date", start).lte("session_date", end),
        order: ["session_date", "id"],
        maxRows: 50000,
      },
    ),
  ]);
  return { people, plans, allowances, leave, duties };
}
