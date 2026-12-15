import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
export type OnCallGroup = "sho_oncall" | "registrar_oncall";
export function onCallGroup(s: string): s is OnCallGroup {
  return s === "sho_oncall" || s === "registrar_oncall";
}
export type GroupMember = {
  id: string;
  full_name: string;
  grade: string | null;
  start_date: string | null;
  rotation_end_date: string | null;
};
export type GroupDay = { staff_id: string; duty_group: OnCallGroup; duty_date: string };
export const groupKey = (id: string, date: string) => id + "|" + date;
export function canConfirm(person: GroupMember, group: OnCallGroup, date: string) {
  if (person.start_date && person.start_date > date) return false;
  if (person.grade === "sas") return group === "registrar_oncall";
  return (
    person.grade === "trainee" && (!person.rotation_end_date || person.rotation_end_date >= date)
  );
}
export function confirmableDays(person: GroupMember, group: OnCallGroup, from: string, to: string) {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to || to > addDaysIso(from, 181))
    throw Error("Choose 1 to 182 dates in this rotation.");
  const rows: GroupDay[] = [];
  for (let date = from; date <= to; date = addDaysIso(date, 1)) {
    if (!canConfirm(person, group, date))
      throw Error("The rota group or dates fall outside this doctor's eligibility.");
    rows.push({ staff_id: person.id, duty_group: group, duty_date: date });
  }
  return rows;
}
