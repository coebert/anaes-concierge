import { pagedSelect } from "@/lib/paged-select";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { SESSION_FIELDS } from "./evidence-queries";
import type { MatrixDuty } from "./matrix";
import type { CoverSession, CoverSpecialty } from "./cover-evidence";
import type { ResiliencePerson, ResilienceTheatre } from "./resilience";

export async function loadSpecialtyResilience(start: string, end: string) {
  if (!isValidIsoDate(start) || !isValidIsoDate(end) || start > end || end > addDaysIso(start, 27))
    throw Error("Choose a valid range of up to 28 days.");
  const [sessions, duties, specialties, theatres, people] = await Promise.all([
    pagedSelect<CoverSession>("theatre_sessions", SESSION_FIELDS, {
      filter: (q) =>
        q.gte("session_date", start).lte("session_date", end).in("session", ["am", "pm"]),
      order: ["session_date", "id"],
    }),
    pagedSelect<MatrixDuty>(
      "rota_assignments",
      "id,staff_id,session_date,session,duty_type,theatre_session_id,attending_consultant_ids",
      {
        filter: (q) =>
          q
            .gte("session_date", start)
            .lte("session_date", end)
            .eq("duty_type", "theatre")
            .in("session", ["am", "pm"]),
        order: ["session_date", "id"],
      },
    ),
    pagedSelect<CoverSpecialty>("specialties", "id,name", { order: ["id"] }),
    pagedSelect<ResilienceTheatre>("theatres", "id,active", { order: ["id"] }),
    pagedSelect<ResiliencePerson>("profiles", "id,full_name,grade,active,start_date,left_at", {
      order: ["id"],
    }),
  ]);
  return { sessions, duties, specialties, theatres, people };
}
