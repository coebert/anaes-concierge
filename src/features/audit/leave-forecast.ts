import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { leaveHalvesOn } from "@/features/leave/leave-halves";
import { isoWeekStart } from "@/features/clwrota/week-status-core";

export type ForecastRow = {
  id: string;
  staff_id: string;
  start_date: string;
  end_date: string;
  status: string;
  type: string;
  half_day_start: string | null;
  half_day_end: string | null;
};
export type StaffMini = { id: string; full_name: string | null; grade: string | null };
export type ForecastData = { rows: ForecastRow[]; staff: Map<string, StaffMini> };
export type ForecastFilters = { includePending: boolean; grade: string };
type Part = "am" | "pm";
type DayItem = { row: ForecastRow; name: string; grade: string; parts: Set<Part> };
export type ForecastDay = {
  date: string;
  items: DayItem[];
  people: number;
  am: number;
  pm: number;
  approved: number;
  pending: number;
  total: number;
  ambiguous: number;
  byGrade: Record<string, number>;
};
type Week = {
  start: string;
  days: ForecastDay[];
  total: number;
  peak: number;
  peakDay: string;
  peakPart: Part;
};
export function shiftMonth(iso: string, delta: number) {
  if (!isValidIsoDate(iso)) throw new Error("Choose a valid month.");
  return new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + delta, 1))
    .toISOString()
    .slice(0, 10);
}
export function monthGrid(iso: string) {
  const first = shiftMonth(iso, 0);
  const last = addDaysIso(shiftMonth(first, 1), -1);
  return { first, start: isoWeekStart(first), end: addDaysIso(isoWeekStart(last), 6) };
}
export function forecastWindow(today: string, offset: number) {
  const start = addDaysIso(isoWeekStart(today), offset * 7);
  const end = addDaysIso(start, 16 * 7 - 1);
  return { start, end, fetchStart: monthGrid(start).start, fetchEnd: monthGrid(end).end };
}
function blankDay(date: string): ForecastDay {
  return {
    date,
    items: [],
    people: 0,
    am: 0,
    pm: 0,
    approved: 0,
    pending: 0,
    total: 0,
    ambiguous: 0,
    byGrade: {},
  };
}
// Requests stay visible for review. For totals, a doctor's half-day counts only
// once, whether covered by one row or several. Approved wins over pending.
function count(day: ForecastDay) {
  const people = new Map<string, { grade: string; am?: string; pm?: string }>();
  for (const { row, grade, parts } of day.items) {
    if (!parts.size) {
      day.ambiguous++;
      continue;
    }
    const person = people.get(row.staff_id) ?? { grade };
    for (const part of parts) if (person[part] !== "approved") person[part] = row.status;
    people.set(row.staff_id, person);
  }
  day.people = people.size;
  for (const person of people.values()) {
    for (const part of ["am", "pm"] as const) {
      if (!person[part]) continue;
      day[part]++;
      if (person[part] === "approved") day.approved += 0.5;
      else day.pending += 0.5;
      day.total += 0.5;
      day.byGrade[person.grade] = (day.byGrade[person.grade] ?? 0) + 0.5;
    }
  }
  day.items.sort(
    (a, b) =>
      a.row.status.localeCompare(b.row.status) ||
      a.name.localeCompare(b.name, "en-GB") ||
      a.row.id.localeCompare(b.row.id),
  );
}
export function forecastDays(
  data: ForecastData,
  start: string,
  end: string,
  filter: ForecastFilters,
) {
  const days = new Map<string, ForecastDay>();
  for (let d = start; d <= end; d = addDaysIso(d, 1)) days.set(d, blankDay(d));
  for (const row of data.rows) {
    if (row.status !== "approved" && !(filter.includePending && row.status === "pending")) continue;
    if (
      !row.staff_id ||
      !isValidIsoDate(row.start_date) ||
      !isValidIsoDate(row.end_date) ||
      row.start_date > row.end_date
    )
      throw new Error("A leave request has missing or invalid dates or staff details.");
    const p = data.staff.get(row.staff_id),
      grade = p?.grade || "other";
    if (filter.grade !== "all" && filter.grade !== grade) continue;
    const first = row.start_date < start ? start : row.start_date;
    const last = row.end_date > end ? end : row.end_date;
    for (let d = first; d <= last; d = addDaysIso(d, 1)) {
      const parts = leaveHalvesOn(row, d);
      days
        .get(d)!
        .items.push({ row, name: p?.full_name?.trim() || "Name unavailable", grade, parts });
    }
  }
  for (const day of days.values()) count(day);
  return days;
}
export function forecastTotals(days: Map<string, ForecastDay>, start: string, end: string) {
  const byGrade: Record<string, number> = {};
  const weeks: Week[] = [];
  let approved = 0,
    pending = 0,
    ambiguous = 0,
    peak = 0;
  for (let monday = start; monday <= end; monday = addDaysIso(monday, 7)) {
    const w: Week = { start: monday, total: 0, peak: 0, peakDay: monday, peakPart: "am", days: [] };
    for (let i = 0; i < 5; i++) {
      const d = days.get(addDaysIso(monday, i));
      if (!d) throw new Error("The forecast is missing a day.");
      w.days.push(d);
      w.total += d.total;
      approved += d.approved;
      pending += d.pending;
      ambiguous += d.ambiguous;
      for (const part of ["am", "pm"] as const)
        if (d[part] > w.peak) {
          w.peak = d[part];
          w.peakDay = d.date;
          w.peakPart = part;
        }
      for (const [k, n] of Object.entries(d.byGrade)) byGrade[k] = (byGrade[k] ?? 0) + n;
    }
    peak = Math.max(peak, w.peak);
    weeks.push(w);
  }
  const busiest = weeks
    .filter((w) => w.total > 0)
    .sort((a, b) => b.total - a.total || b.peak - a.peak || a.start.localeCompare(b.start))
    .slice(0, 5);
  return { weeks, busiest, byGrade, approved, pending, ambiguous, peak };
}
