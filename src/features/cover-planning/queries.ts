import { pagedSelect } from "@/lib/paged-select";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import {
  validMatrixLeave,
  type MatrixPerson,
  type MatrixDuty,
  type MatrixLeave,
  MATRIX_SLOTS,
} from "./matrix";

/** Member session + existing RLS; route only mounts for coordinator/admin. No write or service role. */
export async function loadCoverMatrix(start: string, end: string) {
  if (!isValidIsoDate(start) || !isValidIsoDate(end) || end < start || end > addDaysIso(start, 27))
    throw new RangeError("Choose a valid range of up to 28 days.");
  const [people, duties, leave] = await Promise.all([
    pagedSelect<MatrixPerson>(
      "profiles",
      "id,full_name,grade,ltft_days_off,start_date,rotation_end_date,training_level,left_at",
      {
        filter: (q) => q.eq("active", true).in("grade", ["consultant", "sas", "trainee"]),
        order: ["id"],
      },
    ),
    pagedSelect<MatrixDuty>(
      "rota_assignments",
      "id,staff_id,session_date,session,duty_type,role_on_list,theatre_session_id,attending_consultant_ids,supervisor_id",
      {
        filter: (q) =>
          q.gte("session_date", addDaysIso(start, -2)).lte("session_date", addDaysIso(end, 1)),
        order: ["session_date", "id"],
      },
    ),
    pagedSelect<MatrixLeave>(
      "leave_requests",
      "id,staff_id,start_date,end_date,half_day_start,half_day_end,status",
      {
        filter: (q) =>
          q
            .in("status", ["approved", "pending"])
            .lte("start_date", addDaysIso(end, 1))
            .gte("end_date", addDaysIso(start, -1)),
        order: ["start_date", "id"],
      },
    ),
  ]);
  if (
    leave.some((row) => !validMatrixLeave(row)) ||
    duties.some(
      (row) =>
        !row.staff_id || !isValidIsoDate(row.session_date) || !MATRIX_SLOTS.includes(row.session),
    )
  )
    throw Error("Some duty or leave records have invalid dates or session markers. Check CLWRota.");
  return { people, duties, leave };
}
