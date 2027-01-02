import { pagedSelect } from "@/lib/paged-select";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { loadCoverMatrix } from "@/features/cover-planning/queries";
import { DUTY_FIELDS, SESSION_FIELDS } from "@/features/cover-planning/evidence-queries";
import type { CoverSession, CoverSpecialty } from "@/features/cover-planning/cover-evidence";
import type { MatrixDuty } from "@/features/cover-planning/matrix";
import type { TrainingTarget, TrainingTheatre } from "./model";

export function validTrainingWindow(start: string, today: string, end: string) {
  return (
    [start, today, end].every(isValidIsoDate) &&
    start < today &&
    start >= addDaysIso(today, -366) &&
    end >= today &&
    end <= addDaysIso(today, 27)
  );
}

/** Member RLS; coordinator/admin route only. All reads bounded/paginated;
 * do not fetch raw list labels, notes, leave types/reasons or ARCP data. */
export async function loadTrainingOpportunities(start: string, today: string, end: string) {
  if (!validTrainingWindow(start, today, end))
    throw Error("Choose a valid history and planning period.");
  const historyEnd = addDaysIso(today, -1);
  const [matrix, history, pastSessions, upcoming, specialties, theatres, targets] =
    await Promise.all([
      loadCoverMatrix(today, end),
      pagedSelect<MatrixDuty>("rota_assignments", DUTY_FIELDS, {
        filter: (q) =>
          q.eq("duty_type", "theatre").gte("session_date", start).lte("session_date", historyEnd),
        order: ["session_date", "id"],
        maxRows: 50000,
      }),
      pagedSelect<CoverSession>("theatre_sessions", SESSION_FIELDS, {
        filter: (q) =>
          q.gte("session_date", start).lte("session_date", historyEnd).in("session", ["am", "pm"]),
        order: ["session_date", "id"],
        maxRows: 30000,
      }),
      pagedSelect<CoverSession>("theatre_sessions", SESSION_FIELDS, {
        filter: (q) =>
          q.gte("session_date", today).lte("session_date", end).in("session", ["am", "pm"]),
        order: ["session_date", "id"],
        maxRows: 10000,
      }),
      pagedSelect<CoverSpecialty>("specialties", "id,name", { order: ["id"] }),
      pagedSelect<TrainingTheatre>("theatres", "id,name,active,kind", { order: ["id"] }),
      pagedSelect<TrainingTarget>(
        "trainee_targets",
        "id,training_level,specialty_id,required_sessions,required_supervised,required_solo",
        { order: ["id"] },
      ),
    ]);
  return { ...matrix, history, pastSessions, upcoming, specialties, theatres, targets };
}
