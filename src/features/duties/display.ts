import type { Database } from "@/integrations/supabase/types";
import { addDaysIso } from "@/features/leave/leave-count";
import { leaveHalvesOn } from "@/features/leave/leave-halves";
export type Slot = Database["public"]["Enums"]["session_half"];
export type Duty = Database["public"]["Enums"]["duty_type"];
const names: Record<Duty, string> = {
  theatre: "Theatre",
  consultant_in_charge: "Consultant in charge",
  obstetrics: "Obstetrics",
  obstetrics_2nd: "Second obstetric anaesthetist",
  icu_trainee: "ICU trainee",
  icu_ct2_plus: "ICU CT2+",
  icu_consultant_oncall: "ICU consultant on call",
  general_consultant_oncall: "General consultant on call",
  registrar_oncall: "Registrar on call",
  sho_oncall: "SHO on call",
  spa: "SPA",
  admin: "Administration",
  teaching: "Teaching",
  non_clinical: "Non-clinical",
  nhh_oncall: "New Hall on call",
  medical_examiner: "Medical examiner",
  clinic: "Clinic",
};
export const slotNames: Record<Slot, string> = {
  am: "AM",
  pm: "PM",
  eve: "Evening",
  night: "Night",
};
export function dutyName(duty: string | null | undefined) {
  return duty && Object.hasOwn(names, duty)
    ? names[duty as Duty]
    : duty?.replaceAll("_", " ") || "Rota duty";
}
type Assignment = { session_date: string; session: Slot };
type Leave = Parameters<typeof leaveHalvesOn>[0];
export function touchesLeave(l: Leave, a: Assignment) {
  const own = leaveHalvesOn(l, a.session_date);
  return (
    own.has(a.session === "am" ? "am" : "pm") ||
    (a.session === "night" && leaveHalvesOn(l, addDaysIso(a.session_date, 1)).has("am"))
  );
}
const rank: Record<Slot, number> = { am: 0, pm: 1, eve: 2, night: 3 };
export function entriesForDate<T extends Assignment>(assignments: readonly T[], date: string) {
  const previous = addDaysIso(date, -1);
  return assignments
    .filter(
      (a) => a.session_date === date || (a.session === "night" && a.session_date === previous),
    )
    .sort(
      (a, b) => a.session_date.localeCompare(b.session_date) || rank[a.session] - rank[b.session],
    )
    .map((a) => ({ assignment: a, continuation: a.session_date !== date }));
}

// A matching record calls for a check. It does not establish that the doctor
// attended, that the assignment is wrong, or that somebody else covers it.
export type RotaLeave = Leave & { status: string };
export function approvedOverlapDays(a: Assignment, leave: readonly RotaLeave[]) {
  const next = addDaysIso(a.session_date, 1);
  const matches = new Set<string>();
  for (const row of leave) {
    if (row.status !== "approved" || !touchesLeave(row, a)) continue;
    if (leaveHalvesOn(row, a.session_date).has(a.session === "am" ? "am" : "pm"))
      matches.add(a.session_date);
    if (a.session === "night" && leaveHalvesOn(row, next).has("am")) matches.add(next);
  }
  return [...matches].sort();
}
