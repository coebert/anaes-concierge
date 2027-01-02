import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { RISK_TIGHT } from "./cover-rules";
import type { DayCapacity } from "./robustness";
import type { ForecastDay } from "./leave-forecast";

type Window = {
  start: string;
  end: string;
  lowestHeadroom: number;
  lowestConsultants: number;
  limitingDate: string;
  limitingHalf: "am" | "pm";
  pendingStaffDays: number;
};

/**
 * Compare baseline weekday theatre margins, NOT personal leave eligibility.
 * A blank demand record, ambiguous leave marker, missing prior-night evidence,
 * or unverified source must not create a recommended date.
 */
export function leaveWindows(args: {
  start: string;
  end: string;
  length: number;
  capacity: readonly DayCapacity[];
  forecast: ReadonlyMap<string, ForecastDay>;
  verify: (date: string) => boolean;
}) {
  const { start, end, length, capacity, forecast, verify } = args;
  if (
    !isValidIsoDate(start) ||
    !isValidIsoDate(end) ||
    end < start ||
    end > addDaysIso(start, 27) ||
    !Number.isInteger(length) ||
    length < 1 ||
    length > 5
  )
    throw new RangeError("Choose a range of up to 28 days and a weekday block of 1–5 days.");
  const byDate = new Map(capacity.map((d) => [d.date, d]));
  const windows: Window[] = [];
  let considered = 0,
    unverified = 0,
    missingDemand = 0,
    ambiguous = 0,
    tight = 0;
  for (let date = start; date <= end; date = addDaysIso(date, 1)) {
    const dow = new Date(date + "T00:00:00Z").getUTCDay();
    if (dow === 0 || dow + length - 1 > 5) continue;
    const last = addDaysIso(date, length - 1);
    if (last > end) continue;
    considered++;
    const dates = Array.from({ length }, (_, i) => addDaysIso(date, i));
    if (dates.some((d) => verify(d) || verify(addDaysIso(d, -1)))) {
      unverified++;
      continue;
    }
    if (
      dates.some((d) => {
        const day = forecast.get(d);
        return !day || day.ambiguous > 0 || !Number.isFinite(day.pending) || day.pending < 0;
      })
    ) {
      ambiguous++;
      continue;
    }
    const entries = dates.flatMap((d) => {
      const day = byDate.get(d);
      return day
        ? (["am", "pm"] as const).map((half) => ({ date: d, half, capacity: day[half] }))
        : [];
    });
    if (
      entries.length !== length * 2 ||
      entries.some(
        (e) =>
          !Number.isFinite(e.capacity.required) ||
          e.capacity.required <= 0 ||
          !Number.isFinite(e.capacity.headroom) ||
          !Number.isFinite(e.capacity.consultantsAvailable),
      )
    ) {
      missingDemand++;
      continue;
    }
    const weakest = entries.reduce((a, b) => (a.capacity.headroom <= b.capacity.headroom ? a : b));
    if (weakest.capacity.headroom <= RISK_TIGHT) {
      tight++;
      continue;
    }
    windows.push({
      start: date,
      end: last,
      lowestHeadroom: weakest.capacity.headroom,
      limitingDate: weakest.date,
      limitingHalf: weakest.half,
      lowestConsultants: Math.min(...entries.map((e) => e.capacity.consultantsAvailable)),
      pendingStaffDays: dates.reduce((n, d) => n + forecast.get(d)!.pending, 0),
    });
  }
  windows.sort(
    (a, b) =>
      b.lowestHeadroom - a.lowestHeadroom ||
      a.pendingStaffDays - b.pendingStaffDays ||
      b.lowestConsultants - a.lowestConsultants ||
      a.start.localeCompare(b.start),
  );
  return { windows, considered, unverified, missingDemand, ambiguous, tight };
}
