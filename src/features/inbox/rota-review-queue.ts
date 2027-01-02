import type { ImportWeekEntry } from "@/features/audit/rota-sync-coverage";
import type { WeekStatusEntry } from "@/features/audit/rota-week-status";

export const REVIEW_HORIZONS = [7, 14, 28] as const;
export type ReviewHorizon = (typeof REVIEW_HORIZONS)[number];
export type ReviewFilter = "all" | "import" | "publication";

export interface ReviewEvidence {
  week: ImportWeekEntry;
  source: WeekStatusEntry | undefined;
  verify: boolean;
}
export interface ReviewRow {
  weekStart: string;
  weekEnd: string;
  // The calendar anchor stays inside the selected look-ahead window.
  date: string;
  week: ImportWeekEntry;
  source: WeekStatusEntry | undefined;
  importIssue: boolean;
  publicationIssue: boolean;
}

export function addReviewDays(iso: string, days: number): string {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function reviewEnd(today: string, horizon: ReviewHorizon): string {
  // The displayed period includes today.
  return addReviewDays(today, horizon - 1);
}

/**
 * One row per affected week, not per day or per duty.
 * Weeks can straddle the window, so full-week counts must not be interpreted
 * as a count of upcoming dates. Missing/duplicate rows fail closed.
 */
export function buildRotaReviewQueue(
  evidence: readonly ReviewEvidence[],
  today: string,
  horizon: ReviewHorizon,
  needsPublicationCheck: (source: WeekStatusEntry | undefined) => boolean,
) {
  const end = reviewEnd(today, horizon);
  const day = new Date(today + "T00:00:00Z").getUTCDay();
  const firstWeek = addReviewDays(today, -((day + 6) % 7));
  const expected = new Set<string>();
  for (let w = firstWeek; w <= end; w = addReviewDays(w, 7)) expected.add(w);

  if (evidence.length !== expected.size) {
    return null;
  }
  const rows: ReviewRow[] = [];
  for (const { week, source, verify } of evidence) {
    if (!expected.delete(week.weekStart) || (source && source.weekStart !== week.weekStart)) {
      return null;
    }
    const importIssue = week.state !== "current";
    const publicationIssue = needsPublicationCheck(source);
    // Detect inconsistent upstream evidence rather than showing a false all-clear.
    if (verify !== (importIssue || publicationIssue)) return null;
    if (!importIssue && !publicationIssue) continue;
    rows.push({
      weekStart: week.weekStart,
      weekEnd: addReviewDays(week.weekStart, 6),
      date: week.weekStart < today ? today : week.weekStart,
      week,
      source,
      importIssue,
      publicationIssue,
    });
  }
  if (expected.size) return null;
  rows.sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  return {
    rows,
    totalWeeks: evidence.length,
    affectedWeeks: rows.length,
    importWeeks: rows.filter((row) => row.importIssue).length,
    publicationWeeks: rows.filter((row) => row.publicationIssue).length,
  };
}

export function filterReviewQueue(rows: readonly ReviewRow[], filter: ReviewFilter) {
  return rows.filter(
    (row) =>
      filter === "all" ||
      (filter === "import" && row.importIssue) ||
      (filter === "publication" && row.publicationIssue),
  );
}
