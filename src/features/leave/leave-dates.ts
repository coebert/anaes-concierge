import { formatDateGB } from "@/lib/utils";
import { leaveHalvesOn } from "./leave-halves";

export function leaveDates(row: Parameters<typeof leaveHalvesOn>[0]) {
  const boundary = (date: string) => {
    const parts = leaveHalvesOn(row, date);
    const half =
      parts.size === 2
        ? ""
        : parts.size === 0
          ? " (check half days)"
          : parts.has("am")
            ? " (AM only)"
            : " (PM only)";
    return formatDateGB(date) + half;
  };
  return row.start_date === row.end_date
    ? boundary(row.start_date)
    : boundary(row.start_date) + " → " + boundary(row.end_date);
}
