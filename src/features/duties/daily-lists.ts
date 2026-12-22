import type { Database } from "@/integrations/supabase/types";
import { buildSearchTokens, cellMatchesSearch } from "@/lib/calendar-search";
import { compareBySurname } from "@/lib/name-sort";
import { londonDateISO, londonHourOfDay } from "@/lib/utils";
import { roleSearchTerm } from "./night-roles";
import { dutyName, entriesForDate, slotNames, type Slot } from "./display";

type Tables = Database["public"]["Tables"];
export type DayAssignment = Pick<
  Tables["rota_assignments"]["Row"],
  | "id"
  | "session"
  | "session_date"
  | "staff_id"
  | "duty_type"
  | "theatre_session_id"
  | "role_on_list"
> & { list: { theatre: { name: string } | null } | null };
export type DayStaff = Pick<
  Tables["profiles"]["Row"],
  "id" | "full_name" | "grade" | "training_level"
>;
export type Shift = Slot | "handover";
export type ShiftEntry = {
  id: string;
  name: string | null;
  grade: DayStaff["grade"];
  level: string | null;
  duties: string[];
  newHall: boolean;
};
type DirectoryEntry = Omit<DayStaff, "full_name"> & { full_name: string | null };

export function dashboardClock(now = new Date()) {
  const hour = londonHourOfDay(now);
  // The day view starts at 08:00. Keep the previous night visible through the 08:30 handover (London and UTC share minutes).
  return {
    today: londonDateISO(now),
    late: hour < 8 || hour >= 17,
    morning: hour < 8 || (hour === 8 && now.getUTCMinutes() < 30),
  };
}

const excluded = new Set(["spa", "admin", "non_clinical", "teaching"]);
export const gradeNames = {
  consultant: "Consultants",
  sas: "SAS doctors",
  trainee: "Trainees",
  unknown: "Grade unavailable",
};
const grades = Object.keys(gradeNames);

export function dailyLists(
  rows: readonly DayAssignment[],
  staff: readonly DirectoryEntry[],
  date: string,
  search: string,
) {
  const directory = new Map(staff.map((p) => [p.id, p]));
  const groups: Record<Shift, Map<string, ShiftEntry>> = {
    am: new Map(),
    pm: new Map(),
    eve: new Map(),
    night: new Map(),
    handover: new Map(),
  };
  const terms = buildSearchTokens(search.replaceAll("-", " "));
  // A standalone list number must not match a training level (CT2) or a longer number (12).
  const numbers = terms.filter((t) => /^\d+$/.test(t)).map(Number);
  const tokens = terms.filter((t) => !/^\d+$/.test(t));
  for (const { assignment: a, continuation } of entriesForDate(rows, date)) {
    if (excluded.has(a.duty_type)) continue;
    const person = directory.get(a.staff_id);
    const theatre = a.list?.theatre?.name?.trim();
    if (numbers.length) {
      const listNumbers = (theatre?.match(/\d+/g) ?? []).map(Number);
      if (!numbers.every((n) => listNumbers.includes(n))) continue;
    }
    const newHall = a.duty_type === "nhh_oncall" || /\b(?:nhh|new\s*hall)\b/i.test(theatre ?? "");
    const duty = dutyName(a.duty_type);
    const label = theatre ? (a.duty_type === "theatre" ? theatre : duty + " · " + theatre) : duty;
    const name = person?.full_name?.trim() || null;
    if (
      !cellMatchesSearch(tokens, [
        name,
        name?.replaceAll("-", " "),
        person?.training_level,
        person?.grade,
        duty,
        roleSearchTerm(a.duty_type),
        theatre,
        theatre?.replaceAll("-", " "),
        newHall ? "NHH New Hall" : null,
        slotNames[a.session],
        continuation ? "handover" : null,
      ])
    )
      continue;
    const group = groups[continuation ? "handover" : a.session];
    const key = a.staff_id + (newHall ? "/nhh" : "/main");
    const entry = group.get(key) ?? {
      id: a.staff_id,
      name,
      grade: person?.grade ?? null,
      level: person?.training_level ?? null,
      duties: [] as string[],
      newHall,
    };
    if (!entry.duties.includes(label)) entry.duties.push(label);
    group.set(key, entry);
  }
  const sorted = (shift: Shift) =>
    [...groups[shift].values()].sort(
      (a, b) =>
        Number(a.newHall) - Number(b.newHall) ||
        grades.indexOf(a.grade ?? "unknown") - grades.indexOf(b.grade ?? "unknown") ||
        compareBySurname(a.name, b.name),
    );
  return {
    am: sorted("am"),
    pm: sorted("pm"),
    eve: sorted("eve"),
    night: sorted("night"),
    handover: sorted("handover"),
  };
}
