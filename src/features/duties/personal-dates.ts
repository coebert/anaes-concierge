import { addDaysIso } from "@/features/leave/leave-count";
import { dutyName, entriesForDate, slotNames } from "./display";
import type { DayAssignment } from "./daily-lists";

export type PersonalAssignment = Pick<
  DayAssignment,
  "session_date" | "session" | "duty_type" | "list" | "id"
>;

// The feed identifies session slots. Do not infer exact shift times or current attendance.
export function personalDates(rows: PersonalAssignment[], today: string) {
  const end = addDaysIso(today, 13);
  const starts = rows.filter((r) => r.session_date >= today && r.session_date <= end);
  const next = starts
    .map((r) => r.session_date)
    .filter((d) => d > today)
    .sort()[0];
  const dates = [today, ...(next ? [next] : [])].flatMap((date) => {
    const slots = entriesForDate(rows, date)
      .filter((e) => !e.continuation || date === today)
      .map(({ assignment: a, continuation }) => {
        const label = continuation ? "Night ending" : slotNames[a.session];
        const theatre = a.list?.theatre?.name?.trim();
        return (
          label + " · " + (a.duty_type === "theatre" && theatre ? theatre : dutyName(a.duty_type))
        );
      });
    return slots.length ? [{ date, today: date === today, slots: [...new Set(slots)] }] : [];
  });
  return { dates, count: starts.length };
}
