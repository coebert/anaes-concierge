import type { Database } from "@/integrations/supabase/types";
import { leaveHalvesOn } from "@/features/leave/leave-halves";
import { compareBySurname } from "@/lib/name-sort";
import { entriesForDate } from "./display";
import type { DayAssignment, DayStaff } from "./daily-lists";

type Tables = Database["public"]["Tables"];
export type CoordinatorProfile = Pick<
  Tables["profiles"]["Row"],
  | "id"
  | "full_name"
  | "grade"
  | "training_level"
  | "ltft_days_off"
  | "start_date"
  | "rotation_end_date"
>;
export type ApprovedLeave = Pick<
  Tables["leave_requests"]["Row"],
  "id" | "type" | "staff_id" | "start_date" | "end_date" | "half_day_start" | "half_day_end"
> & {
  profiles: Pick<DayStaff, "full_name" | "grade"> | null;
};
type ListedLeave = {
  id: string;
  name: string;
  grade: DayStaff["grade"];
  am: Set<string>;
  pm: Set<string>;
};
export function leaveOnDay(rows: ApprovedLeave[], date: string) {
  const staff = new Map<string, ListedLeave>();
  for (const row of rows) {
    const halves = leaveHalvesOn(row, date);
    if (!halves.size) continue;
    const entry = staff.get(row.staff_id) ?? {
      id: row.staff_id,
      name: row.profiles?.full_name?.trim() || "Name unavailable",
      grade: row.profiles?.grade ?? null,
      am: new Set<string>(),
      pm: new Set<string>(),
    };
    for (const half of halves) entry[half].add(row.type.replaceAll("_", " "));
    staff.set(row.staff_id, entry);
  }
  const people = [...staff.values()].sort((a, b) => compareBySurname(a.name, b.name));
  const describe = (types: Set<string>) => [...types].sort().join(", ");
  return {
    total: staff.size,
    am: people.filter((p) => p.am.size).length,
    pm: people.filter((p) => p.pm.size).length,
    people: people.map((p) => {
      const am = describe(p.am);
      const pm = describe(p.pm);
      const detail =
        am === pm
          ? "All day · " + am
          : [am && "AM · " + am, pm && "PM · " + pm].filter(Boolean).join(" / ");
      return { id: p.id, name: p.name, grade: p.grade, detail };
    }),
  };
}

// A missing row does not imply availability. A night ending today counts as a duty.
export function unlistedStaff(
  date: string,
  profiles: CoordinatorProfile[],
  rows: DayAssignment[],
  leave: ApprovedLeave[],
) {
  const assigned = new Set(entriesForDate(rows, date).map((e) => e.assignment.staff_id));
  const absent = new Set(leave.map((r) => r.staff_id));
  const day = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7;
  type Person = { id: string; name: string; trainingLevel: string | null };
  const groups: { consultants: Person[]; sas: Person[]; trainees: Person[] } = {
    consultants: [],
    sas: [],
    trainees: [],
  };
  for (const p of profiles) {
    if (assigned.has(p.id) || absent.has(p.id) || p.ltft_days_off?.includes(day)) continue;
    if (p.start_date && p.start_date > date) continue;
    if (p.grade === "trainee" && p.rotation_end_date && date > p.rotation_end_date) continue;
    const entry = { id: p.id, name: p.full_name, trainingLevel: p.training_level };
    if (p.grade === "consultant") groups.consultants.push(entry);
    else if (p.grade === "sas") groups.sas.push(entry);
    else if (p.grade === "trainee") groups.trainees.push(entry);
  }
  for (const group of Object.values(groups)) group.sort((a, b) => compareBySurname(a.name, b.name));
  return groups;
}

export type TheatreRow = Pick<
  DayAssignment,
  "list" | "id" | "staff_id" | "role_on_list" | "theatre_session_id" | "session"
> & { profiles: Omit<DayStaff, "id"> | null };
export function soloLists(rows: TheatreRow[]) {
  const paired = new Set(
    rows
      .filter((r) => r.profiles?.grade === "consultant" || r.profiles?.grade === "sas")
      .map((r) => r.theatre_session_id),
  );
  return rows
    .filter(
      (r) =>
        r.role_on_list === "solo" &&
        r.profiles?.grade === "trainee" &&
        r.theatre_session_id &&
        !paired.has(r.theatre_session_id),
    )
    .map((r) => ({
      id: r.id,
      staffId: r.staff_id,
      name: r.profiles!.full_name,
      trainingLevel: r.profiles!.training_level,
      theatre: r.list?.theatre?.name ?? "Theatre unavailable",
      session: r.session,
    }))
    .sort((a, b) => compareBySurname(a.name, b.name));
}
