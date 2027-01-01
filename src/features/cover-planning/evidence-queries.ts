import { pagedSelect } from "@/lib/paged-select";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { onCallGroup, type GroupDay } from "@/features/duties/on-call";
import type { CompetencyRequirement } from "@/features/competencies/competencies";
import type {
  CoverCompetency,
  CoverEvidence,
  CoverSession,
  CoverSpecialty,
  Holding,
} from "./cover-evidence";
import type { MatrixDuty } from "./matrix";

export const DUTY_FIELDS =
  "id,staff_id,session_date,session,duty_type,role_on_list,theatre_session_id,attending_consultant_ids,supervisor_id";
export const SESSION_FIELDS = "id,session_date,session,specialty_id,theatre_id";

/** Explicitly bounded, paginated, note-free data; existing member RLS remains authoritative. */
export async function loadCoverEvidence(
  start: string,
  end: string,
  today: string,
  dutyType: string,
): Promise<CoverEvidence> {
  if (![start, end, today].every(isValidIsoDate) || start > end || end > addDaysIso(start, 27))
    throw Error("Choose a valid date range.");
  // The first affected record can be a night starting the day before start.
  const anchor = addDaysIso(start < today ? start : today, -1);
  const historyEnd = addDaysIso(anchor, -1);
  const historyStart = addDaysIso(historyEnd, -89);
  const theatre = dutyType === "theatre";
  const [
    history,
    historicalSessions,
    targetSessions,
    specialties,
    requirements,
    competencies,
    holdings,
    groups,
  ] = await Promise.all([
    pagedSelect<MatrixDuty>("rota_assignments", DUTY_FIELDS, {
      filter: (q) =>
        q
          .eq("duty_type", dutyType)
          .gte("session_date", historyStart)
          .lte("session_date", historyEnd),
      order: ["session_date", "id"],
      maxRows: 20000,
    }),
    theatre
      ? pagedSelect<CoverSession>("theatre_sessions", SESSION_FIELDS, {
          filter: (q) => q.gte("session_date", historyStart).lte("session_date", historyEnd),
          order: ["session_date", "id"],
          maxRows: 20000,
        })
      : Promise.resolve([]),
    theatre
      ? pagedSelect<CoverSession>("theatre_sessions", SESSION_FIELDS, {
          filter: (q) => q.gte("session_date", addDaysIso(start, -1)).lte("session_date", end),
          order: ["session_date", "id"],
          maxRows: 10000,
        })
      : Promise.resolve([]),
    theatre
      ? pagedSelect<CoverSpecialty>("specialties", "id,name", { order: ["id"] })
      : Promise.resolve([]),
    theatre
      ? pagedSelect<CompetencyRequirement>(
          "specialty_competency_requirements",
          "id,specialty_id,competency_id,requirement,applies_to_role",
          { order: ["id"] },
        )
      : Promise.resolve([]),
    theatre
      ? pagedSelect<CoverCompetency>("competencies", "id,name,active", { order: ["id"] })
      : Promise.resolve([]),
    theatre
      ? pagedSelect<Holding>(
          "staff_competencies",
          "id,staff_id,competency_id,level,granted_at,expires_at,revoked_at",
          { order: ["id"], maxRows: 20000 },
        )
      : Promise.resolve([]),
    onCallGroup(dutyType)
      ? pagedSelect<GroupDay>("rota_group_days", "staff_id,duty_date,duty_group", {
          filter: (q) => q.gte("duty_date", addDaysIso(start, -1)).lte("duty_date", end),
          order: ["duty_date", "staff_id", "duty_group"],
          maxRows: 10000,
        })
      : Promise.resolve([]),
  ]);
  return {
    history,
    groups,
    sessions: [...historicalSessions, ...targetSessions],
    specialties,
    requirements,
    competencies,
    holdings,
    historyStart,
    historyEnd,
  };
}
