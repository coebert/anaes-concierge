import { addDaysIso } from "@/features/leave/leave-count";
import { isoWeekStart } from "@/features/clwrota/week-status-core";
import { isWeekendISO, isOnCallHalf } from "@/features/analytics/icu-workload";
import { adjustedRate, type WorkloadRow } from "./model";

export type CallWeek = {
  start: string;
  from: string;
  to: string;
  planned: number;
  additional: number;
  distinct: number;
  verify: boolean;
};
export type OnCallPattern = {
  planned: number;
  general: number;
  icu: number;
  other: number;
  additional: number;
  total: number;
  weekend: number;
  peakSeven: number | null;
  shortestGap: number | null;
  latest: string | null;
  rate: number | null;
  provisional: boolean;
  hasRecords: boolean;
  weeks: CallWeek[];
};
const CONSULTANT_CALL = new Set(["general_consultant_oncall", "icu_consultant_oncall"]);

/**
 * Trace the distribution of classified rota starts, not worked hours or rest.
 * Job-planned call classification is inherited from the equity model. Extra
 * evening/night entries count only when an explicit consultant role is recorded.
 * A date with several halves/roles counts once in the combined pattern.
 */
export function onCallPattern(
  row: WorkloadRow,
  invalidRows: number,
  verify: (date: string) => boolean,
): OnCallPattern {
  const planned = new Set<string>();
  const general = new Set<string>();
  const icu = new Set<string>();
  const other = new Set<string>();
  const additional = new Set<string>();
  for (const slot of row.details) {
    if (slot.onCall) {
      planned.add(slot.date);
      if (slot.duties.includes("general_consultant_oncall")) general.add(slot.date);
      if (slot.duties.includes("icu_consultant_oncall")) icu.add(slot.date);
      if (!slot.duties.some((d) => CONSULTANT_CALL.has(d))) other.add(slot.date);
    }
    if (
      slot.kind === "extra" &&
      isOnCallHalf(slot.session) &&
      slot.duties.some((d) => CONSULTANT_CALL.has(d))
    )
      additional.add(slot.date);
  }
  const all = [...new Set([...planned, ...additional])].sort();
  // Sliding window over distinct calendar starts, inclusive endpoints.
  let left = 0,
    peak = 0,
    gap: number | null = null;
  for (let right = 0; right < all.length; right++) {
    while (all[left] < addDaysIso(all[right], -6)) left++;
    peak = Math.max(peak, right - left + 1);
    if (right > 0) {
      const distance = Math.round(
        (Date.parse(all[right]) - Date.parse(all[right - 1])) / 86_400_000,
      );
      gap = gap === null ? distance : Math.min(distance, gap);
    }
  }
  const weeks: CallWeek[] = [];
  for (let date = row.window.start; date <= row.window.end; date = addDaysIso(date, 1)) {
    const start = isoWeekStart(date);
    let week = weeks.at(-1);
    if (!week || week.start !== start) {
      week = { start, from: date, to: date, planned: 0, additional: 0, distinct: 0, verify: false };
      weeks.push(week);
    }
    week.to = date;
    if (planned.has(date)) week.planned++;
    if (additional.has(date)) week.additional++;
    if (planned.has(date) || additional.has(date)) week.distinct++;
    week.verify ||= verify(date);
  }
  const hasRecords = row.slots > 0;
  const provisional =
    invalidRows > 0 ||
    !row.datesKnown ||
    row.sourceDaysToCheck > 0 ||
    row.uncertain > 0 ||
    row.mixed > 0 ||
    !hasRecords ||
    weeks.some((w) => w.verify);
  return {
    planned: planned.size,
    general: general.size,
    icu: icu.size,
    other: other.size,
    additional: additional.size,
    total: all.length,
    weekend: all.filter(isWeekendISO).length,
    peakSeven: hasRecords ? peak : null,
    shortestGap: gap,
    latest: all.at(-1) ?? null,
    rate: provisional ? null : adjustedRate(row, "onCall", invalidRows),
    provisional,
    hasRecords,
    weeks,
  };
}
