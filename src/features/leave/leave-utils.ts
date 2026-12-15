import { pagedSelect } from "@/lib/paged-select";
import { chunkIds } from "@/lib/supabase-chunked";
import { dutyName, touchesLeave, slotNames, type Slot } from "@/features/duties/display";
import { addDaysIso } from "./leave-count";
import { formatDateGB } from "@/lib/utils";
import { countLeaveWorkingDays, isValidIsoDate } from "./leave-count";
import { leaveHalvesOn } from "./leave-halves";

export type SessionPart = "am" | "pm";

export interface LeaveConflict {
  date: string;
  session: Slot | "all_day";
  duty?: string;
  assignmentId?: string;
  changedAt?: string;
  carryIn?: boolean;
  theatre?: string;
  role?: string;
  type: "rota_assignment" | "fixed_session" | "other_leave";
  staffName?: string;
}

function* eachDate(start: string, end: string): Generator<string> {
  const s = new Date(start + "T00:00:00Z");
  const e = new Date(end + "T00:00:00Z");
  for (let d = new Date(s); d <= e; d.setUTCDate(d.getUTCDate() + 1)) {
    yield d.toISOString().slice(0, 10);
  }
}

/**
 * Compute conflicts for a leave request: own rota assignments in range and
 * other people on approved leave overlapping the same days.
 */
export { leaveHalvesOn } from "./leave-halves";

export async function computeLeaveConflicts(
  staffId: string,
  startDate: string,
  endDate: string,
  halfDayStart?: SessionPart | null,
  halfDayEnd?: SessionPart | null,
  excludeLeaveId?: string,
): Promise<LeaveConflict[]> {
  const request = {
    id: excludeLeaveId ?? "",
    staff_id: staffId,
    start_date: startDate,
    end_date: endDate,
    half_day_start: halfDayStart ?? null,
    half_day_end: halfDayEnd ?? null,
  };
  return (await loadConflictBatch([request])).get(request.id)!;
}

export interface ConflictRequest {
  id: string;
  staff_id: string;
  start_date: string;
  end_date: string;
  half_day_start: string | null;
  half_day_end: string | null;
}
type Assignment = {
  id: string;
  staff_id: string;
  session_date: string;
  session: Slot;
  role_on_list: string;
  theatre_session_id: string | null;
  duty_type: string;
  updated_at: string;
};
async function byIds<T>(table: string, columns: string, ids: string[]) {
  return (
    await Promise.all(
      chunkIds([...new Set(ids)]).map((batch) =>
        pagedSelect<T>(table, columns, { filter: (q) => q.in("id", batch), order: ["id"] }),
      ),
    )
  ).flat();
}

// A page of requests shares all lookups. The prior night can end inside the first morning.
export async function loadConflictBatch(requests: ConflictRequest[]) {
  const result = new Map<string, LeaveConflict[]>();
  if (!requests.length) return result;
  const first = requests.map((r) => r.start_date).sort()[0];
  const last = requests
    .map((r) => r.end_date)
    .sort()
    .at(-1)!;
  const ids = [...new Set(requests.map((r) => r.staff_id))];
  const [assignments, others] = await Promise.all([
    pagedSelect<Assignment>(
      "rota_assignments",
      "id,staff_id,session_date,session,duty_type,role_on_list,theatre_session_id,updated_at",
      {
        filter: (q) =>
          q
            .in("staff_id", ids)
            .gte("session_date", addDaysIso(first, -1))
            .lte("session_date", last),
        order: ["session_date", "id"],
        source: "rota assignments",
        maxRows: 50000,
      },
    ),
    pagedSelect<ConflictRequest>(
      "leave_requests",
      "id,staff_id,start_date,end_date,half_day_start,half_day_end",
      {
        filter: (q) => q.eq("status", "approved").lte("start_date", last).gte("end_date", first),
        order: ["id"],
        source: "colleagues' leave",
        maxRows: 50000,
      },
    ),
  ]);
  const [sessions, profiles] = await Promise.all([
    byIds<{ id: string; theatre_id: string }>(
      "theatre_sessions",
      "id,theatre_id",
      assignments.flatMap((a) => (a.theatre_session_id ? [a.theatre_session_id] : [])),
    ),
    byIds<{ id: string; full_name: string }>(
      "profiles",
      "id,full_name",
      others.map((o) => o.staff_id),
    ),
  ]);
  const theatres = await byIds<{ id: string; name: string }>(
    "theatres",
    "id,name",
    sessions.map((t) => t.theatre_id),
  );
  const locations = new Map(theatres.map((t) => [t.id, t.name]));
  const theatreMap = new Map(sessions.map((t) => [t.id, locations.get(t.theatre_id)]));
  const nameById = new Map(profiles.map((p) => [p.id, p.full_name]));
  for (const ours of requests) {
    const conflicts: LeaveConflict[] = [];
    for (const a of assignments) {
      if (a.staff_id !== ours.staff_id || !touchesLeave(ours, a)) continue;
      const spill = a.session === "night" && !leaveHalvesOn(ours, a.session_date).has("pm");
      conflicts.push({
        date: a.session_date,
        session: a.session,
        assignmentId: a.id,
        changedAt: a.updated_at,
        carryIn: spill,
        duty: dutyName(a.duty_type),
        theatre: a.theatre_session_id ? theatreMap.get(a.theatre_session_id) : undefined,
        role: a.role_on_list,
        type: "rota_assignment",
      });
    }
    for (const l of others) {
      if (l.staff_id === ours.staff_id || l.id === ours.id) continue;
      const startDate = ours.start_date,
        endDate = ours.end_date;
      for (const d of eachDate(
        l.start_date > startDate ? l.start_date : startDate,
        l.end_date < endDate ? l.end_date : endDate,
      )) {
        const mine = leaveHalvesOn(ours, d);
        const theirs = leaveHalvesOn(l, d);
        const both = (["am", "pm"] as const).filter((h) => mine.has(h) && theirs.has(h));
        if (both.length === 0) continue; // e.g. my PM-only start vs their AM-only end
        conflicts.push({
          date: d,
          session: both.length === 2 ? "all_day" : both[0],
          type: "other_leave",
          staffName: nameById.get(l.staff_id) ?? "Unknown",
        });
      }
    }

    conflicts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    result.set(ours.id, conflicts);
  }
  return result;
}

export function describeConflict(c: LeaveConflict) {
  const slot = c.session === "all_day" ? "Full day" : slotNames[c.session];
  const when = c.session === "night" ? slot + " into " + formatDateGB(addDaysIso(c.date, 1)) : slot;
  return [
    formatDateGB(c.date),
    when,
    c.duty,
    c.theatre,
    c.carryIn ? "Check morning handover" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
/** Working days for the request dialog — same convention as allowances. */
export function countWorkingDays(
  startDate: string,
  endDate: string,
  halfDayStart?: SessionPart | null,
  halfDayEnd?: SessionPart | null,
): number {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return 0;
  return countLeaveWorkingDays({
    start_date: startDate,
    end_date: endDate,
    half_day_start: halfDayStart ?? null,
    half_day_end: halfDayEnd ?? null,
  });
}
