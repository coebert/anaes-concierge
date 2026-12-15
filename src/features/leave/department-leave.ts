import { addDaysIso } from "@/features/leave/leave-count";
import { leaveHalvesOn } from "@/features/leave/leave-halves";
import { compareBySurname } from "@/lib/name-sort";
import {
  ACTIVE_STATUSES,
  leaveCoversDate,
  type LeaveRow,
  type ProfileRow,
} from "@/features/leave/tabs/shared";

export type TeamStatus = "all" | "approved" | "pending";
export type SessionFilter = "day" | "am" | "pm";
export type DisplayLeave = { row: LeaveRow; profile?: ProfileRow; session?: string };

export function matchesName(name: string | undefined, search: string) {
  const haystack = (name || "Name unavailable").toLocaleLowerCase("en-GB");
  return search
    .trim()
    .toLocaleLowerCase("en-GB")
    .split(/\s+/)
    .every((token) => haystack.includes(token));
}

export function summariseDay(rows: LeaveRow[], profiles: Map<string, ProfileRow>, day: string) {
  const groups = {
    approved: { day: new Set<string>(), am: new Set<string>(), pm: new Set<string>() },
    pending: { day: new Set<string>(), am: new Set<string>(), pm: new Set<string>() },
  };
  const items = [];
  let ambiguous = 0;
  for (const row of rows) {
    if ((row.status !== "approved" && row.status !== "pending") || !leaveCoversDate(row, day))
      continue;
    const halves = leaveHalvesOn(row, day);
    const bucket = groups[row.status];
    if (!halves.size) ambiguous++;
    else bucket.day.add(row.staff_id);
    for (const half of halves) bucket[half].add(row.staff_id);
    const session =
      halves.size === 2
        ? "Full day"
        : halves.has("am")
          ? "AM only"
          : halves.has("pm")
            ? "PM only"
            : "Check half days";
    items.push({ row, profile: profiles.get(row.staff_id), session, halves });
  }
  items.sort(
    (a, b) =>
      compareBySurname(a.profile?.full_name, b.profile?.full_name) ||
      a.row.id.localeCompare(b.row.id),
  );
  function gradeBreakdown(ids: Set<string>) {
    const counts = { consultant: 0, trainee: 0, sas: 0, other: 0 };
    for (const id of ids) {
      const grade = profiles.get(id)?.grade;
      counts[grade === "consultant" || grade === "trainee" || grade === "sas" ? grade : "other"]++;
    }
    return counts;
  }
  return {
    items,
    groups,
    ambiguous,
    grades: {
      approved: gradeBreakdown(groups.approved.day),
      pending: gradeBreakdown(groups.pending.day),
    },
  };
}

export function upcomingRequests(
  rows: LeaveRow[],
  profiles: Map<string, ProfileRow>,
  today: string,
  days: 0 | 7 | 28,
  search: string,
  status: TeamStatus,
): DisplayLeave[] {
  const until = days ? addDaysIso(today, days - 1) : null;
  return rows
    .filter(
      (r) =>
        ACTIVE_STATUSES.has(r.status) &&
        r.end_date >= today &&
        (!until || r.start_date <= until) &&
        (status === "all" || r.status === status) &&
        matchesName(profiles.get(r.staff_id)?.full_name, search),
    )
    .map((row) => ({ row, profile: profiles.get(row.staff_id) }));
}

// Mark only the dates the picker renders, even for years of historical leave.
export function leaveMarker(rows: LeaveRow[]) {
  const spans = rows
    .filter((r) => ACTIVE_STATUSES.has(r.status))
    .slice()
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const ranges: { start: string; end: string }[] = [];
  for (const row of spans) {
    const last = ranges.at(-1);
    if (!last || row.start_date > last.end)
      ranges.push({ start: row.start_date, end: row.end_date });
    else if (last.end < row.end_date) last.end = row.end_date;
  }
  return (day: string) => {
    let first = 0,
      last = ranges.length;
    while (first < last) {
      const mid = (first + last) >>> 1;
      if (ranges[mid].end < day) first = mid + 1;
      else last = mid;
    }
    return first < ranges.length && ranges[first].start <= day;
  };
}
