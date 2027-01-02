import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { isoWeekStart } from "@/features/clwrota/week-status-core";
import type { DayCapacity, HalfDayCapacity } from "./robustness";

export type HeatmapHalf =
  | { state: "not-assessed" | "verify" }
  | { state: "estimated"; headroom: number; risk: HalfDayCapacity["risk"] };
type HeatmapDay = { date: string; am: HeatmapHalf; pm: HeatmapHalf };
export type HeatmapWeek = { start: string; weekdays: (HeatmapDay | null)[] };

const risks = new Set(["ok", "tight", "spa_required", "shortfall"]);

function assess(half: HalfDayCapacity | undefined, source: boolean): HeatmapHalf {
  if (!half || !Number.isFinite(half.headroom) || !risks.has(half.risk))
    return { state: "not-assessed" };
  if (!source) return { state: "verify" };
  return { state: "estimated", headroom: half.headroom, risk: half.risk };
}

/** No weekend estimates, no inference about missing dates, and no clinical
 * risk colours for dates without independently current source evidence.
 * AM also depends on the previous date's night-duty evidence. */
export function buildHeadroomHeatmap(
  days: readonly DayCapacity[],
  start: string,
  end: string,
  sourceCurrent: (date: string) => boolean,
): HeatmapWeek[] | null {
  if (!isValidIsoDate(start) || !isValidIsoDate(end) || start > end) return null;
  if (Date.parse(end) - Date.parse(start) > 91 * 86400000) return null;
  const byDate = new Map<string, DayCapacity>();
  for (const day of days) {
    if (!isValidIsoDate(day.date) || day.date < start || day.date > end || byDate.has(day.date))
      return null;
    byDate.set(day.date, day);
  }
  const weeks: HeatmapWeek[] = [];
  for (let week = isoWeekStart(start); week <= end; week = addDaysIso(week, 7)) {
    const weekdays = Array.from({ length: 5 }, (_, i) => {
      const date = addDaysIso(week, i);
      if (date < start || date > end) return null;
      const day = byDate.get(date);
      const verified = sourceCurrent(date);
      return {
        date,
        am: assess(day?.am, verified && sourceCurrent(addDaysIso(date, -1))),
        pm: assess(day?.pm, verified),
      };
    });
    if (weekdays.some(Boolean)) weeks.push({ start: week, weekdays });
  }
  return weeks;
}
