import { nightReports, roleSearchTerm } from "@/features/duties/night-roles";
import { dutyName, type Slot, slotNames } from "@/features/duties/display";

type Row = { staff_id: string; session_date: string; duty_type: string; session: Slot };
type Staff = { full_name: string; grade: string | null };

const roles: Record<string, string> = {
  general_consultant_oncall: "General consultant",
  icu_consultant_oncall: "ICU consultant",
  registrar_oncall: "Registrar",
  sho_oncall: "SHO",
  icu_ct2_plus: "ICU CT2+",
  icu_trainee: "ICU trainee",
  obstetrics: "Obstetrics",
  obstetrics_2nd: "Obstetrics 2nd",
};
const order = [
  "general_consultant_oncall",
  "icu_consultant_oncall",
  "registrar_oncall",
  "sho_oncall",
  "icu_ct2_plus",
  "icu_trainee",
  "obstetrics",
  "obstetrics_2nd",
];
export function outOfHoursRows(
  assignments: readonly Row[],
  staff: ReadonlyMap<string, Staff>,
  dates: string[],
) {
  const slots = new Map<string, Map<string, Row>>();
  for (const row of assignments) {
    if (row.duty_type === "nhh_oncall" || (row.session !== "eve" && row.session !== "night"))
      continue;
    const key = row.session + "-" + row.session_date;
    const group = slots.get(key) ?? new Map<string, Row>();
    group.set(row.staff_id + ":" + row.duty_type, row);
    slots.set(key, group);
  }
  const nights = nightReports(dates, assignments, staff);
  return (["eve", "night"] as const).map((slot) => ({
    slot,
    label: slotNames[slot],
    cells: dates.map((date, index) => {
      const key = slot + "-" + date;
      const people = Array.from(slots.get(key)?.values() ?? [])
        .map((row) => {
          const profile = staff.get(row.staff_id);
          const rank = order.indexOf(row.duty_type);
          return {
            id: row.staff_id,
            duty: row.duty_type,
            rank: rank < 0 ? order.length : rank,
            fullName: profile?.full_name || "Name unavailable",
            grade: profile?.grade ?? null,
            tag: roles[row.duty_type] ?? dutyName(row.duty_type),
          };
        })
        .sort((a, b) => a.rank - b.rank || a.fullName.localeCompare(b.fullName));
      return {
        key,
        date,
        staff: people,
        night: slot === "night" ? nights[index] : null,
        parts: people.map((p) =>
          [slotNames[slot], p.tag, dutyName(p.duty), roleSearchTerm(p.duty), p.fullName].join(" "),
        ),
      };
    }),
  }));
}
