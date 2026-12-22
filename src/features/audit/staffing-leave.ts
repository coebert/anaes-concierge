import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { leaveHalvesOn } from "@/features/leave/leave-halves";

type Half = "am" | "pm";
export type StaffingLeave = Parameters<typeof leaveHalvesOn>[0] & {
  staff_id: string;
  status: string;
  type?: string;
};
type Sessions = Record<Half, Set<string>>;
type ByDate = Map<string, Map<string, Sessions>>;

// Profiles use Monday=0. Retain Sunday=0 on the report's public dow field.
export function fixedDayOff(
  days: readonly number[] | null | undefined,
  dow: number,
) {
  return !!days?.includes((dow + 6) % 7);
}

// Record a person once per half. Keep the original boundaries of clipped requests.
export function indexStaffingLeave(
  rows: readonly StaffingLeave[],
  start: string,
  end: string,
): ByDate {
  const result: ByDate = new Map();
  for (const row of rows) {
    if (row.status !== "approved") continue;
    if (
      !row.staff_id ||
      !isValidIsoDate(row.start_date) ||
      !isValidIsoDate(row.end_date) ||
      row.end_date < row.start_date
    )
      throw Error(
        "Check the dates on approved leave before using this staffing estimate.",
      );
    const first = row.start_date < start ? start : row.start_date;
    const last = row.end_date > end ? end : row.end_date;
    for (let date = first; date <= last; date = addDaysIso(date, 1)) {
      const halves = leaveHalvesOn(row, date);
      if (!halves.size)
        throw Error(
          "Check the half-day markers on approved leave before using this staffing estimate.",
        );
      const people = result.get(date) ?? new Map<string, Sessions>();
      const entry = people.get(row.staff_id) ?? {
        am: new Set<string>(),
        pm: new Set<string>(),
      };
      for (const half of halves)
        entry[half].add((row.type || "approved").replaceAll("_", " "));
      people.set(row.staff_id, entry);
      result.set(date, people);
    }
  }
  return result;
}
export function halfAbsences(index: ByDate, date: string, half: Half) {
  const ids = new Set<string>();
  for (const [id, parts] of index.get(date) ?? [])
    if (parts[half].size) ids.add(id);
  return ids;
}
export function conflictingHalf(
  index: ByDate,
  date: string,
  id: string,
  session: string,
) {
  return (
    (session === "am" || session === "pm") &&
    !!index.get(date)?.get(id)?.[session].size
  );
}
export function leaveDescription(parts: Sessions) {
  const am = [...parts.am].sort().join(", "),
    pm = [...parts.pm].sort().join(", ");
  return {
    period: am && pm ? "All day" : am ? "AM only" : "PM only",
    type: am && pm && am !== pm ? "AM · " + am + " / PM · " + pm : am || pm,
  };
}
