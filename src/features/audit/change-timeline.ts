import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";

type ChangeEvent = { id: string; sessionDate: string; action: string };
export type ChangeBucket = {
  start: string;
  end: string;
  added: number;
  updated: number;
  removed: number;
  other: number;
  total: number;
};
export type ChangeTimeline = {
  granularity: "day" | "week" | "month";
  buckets: ChangeBucket[];
  total: number;
  peak: number;
};

/** Aggregate only recorded events, by the affected session's UK calendar date.
 * An absent period means no returned audit events, not a verified unchanged rota.
 * A long selection uses wider intervals, but drill-down always uses the same
 * inclusive date boundaries. Missing or contradictory evidence fails closed. */
export function buildChangeTimeline(
  rows: readonly ChangeEvent[],
  rangeStart: string,
  rangeEnd: string,
): ChangeTimeline | null {
  if (!isValidIsoDate(rangeStart) || !isValidIsoDate(rangeEnd) || rangeStart > rangeEnd)
    return null;
  const days =
    (Date.parse(rangeEnd + "T00:00:00Z") - Date.parse(rangeStart + "T00:00:00Z")) / 86400000 + 1;
  const granularity = days <= 31 ? "day" : days <= 180 ? "week" : "month";
  const seen = new Set<string>();
  const byStart = new Map<string, ChangeBucket>();
  for (const row of rows) {
    const date = row.sessionDate;
    if (
      !row.id ||
      seen.has(row.id) ||
      !isValidIsoDate(date) ||
      date < rangeStart ||
      date > rangeEnd
    )
      return null;
    seen.add(row.id);
    let start = date;
    let end = date;
    if (granularity === "week") {
      const dow = new Date(date + "T00:00:00Z").getUTCDay();
      start = addDaysIso(date, -((dow + 6) % 7));
      end = addDaysIso(start, 6);
    } else if (granularity === "month") {
      start = date.slice(0, 7) + "-01";
      const next = new Date(start + "T00:00:00Z");
      next.setUTCMonth(next.getUTCMonth() + 1);
      end = addDaysIso(next.toISOString().slice(0, 10), -1);
    }
    // Clamp boundary periods to the selected date range.
    if (start < rangeStart) start = rangeStart;
    if (end > rangeEnd) end = rangeEnd;
    const bucket = byStart.get(start) ?? {
      start,
      end,
      added: 0,
      updated: 0,
      removed: 0,
      other: 0,
      total: 0,
    };
    bucket.total++;
    if (row.action === "insert") bucket.added++;
    else if (row.action === "update") bucket.updated++;
    else if (row.action === "delete") bucket.removed++;
    else bucket.other++;
    byStart.set(start, bucket);
  }
  const buckets = [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
  return {
    granularity,
    buckets,
    total: rows.length,
    peak: buckets.reduce((max, b) => Math.max(max, b.total), 0),
  };
}

export function eventInBucket(date: string, bucket: Pick<ChangeBucket, "start" | "end">) {
  return date >= bucket.start && date <= bucket.end;
}
