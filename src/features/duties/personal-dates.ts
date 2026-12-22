import { addDaysIso } from "@/features/leave/leave-count";
import {
  dutyName,
  entriesForDate,
  slotNames,
  approvedOverlapDays,
  type RotaLeave,
} from "./display";
import type { DayAssignment } from "./daily-lists";

export type PersonalAssignment = Pick<
  DayAssignment,
  "session_date" | "session" | "duty_type" | "list" | "id"
>;

// The feed identifies session slots. Do not infer exact shift times or current attendance.
export function personalDates(rows: PersonalAssignment[], today: string, showAll = false) {
  const end = addDaysIso(today, 13);
  const starts = rows.filter((r) => r.session_date >= today && r.session_date <= end);
  const later = [...new Set(starts.map((r) => r.session_date).filter((d) => d > today))].sort();
  const dates = [today, ...(showAll ? later : later.slice(0, 1))].flatMap((date) => {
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

export function personalOverlaps(rows: PersonalAssignment[], leave: RotaLeave[], today: string) {
  const last = addDaysIso(today, 13),
    yesterday = addDaysIso(today, -1);
  return rows
    .flatMap((row) => {
      if (
        row.session_date > last ||
        (row.session_date < today && !(row.session === "night" && row.session_date === yesterday))
      )
        return [];
      const dates = approvedOverlapDays(row, leave).filter((d) => d >= today);
      if (!dates.length) return [];
      return [{ id: row.id, date: row.session_date, slot: slotNames[row.session], dates }];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
