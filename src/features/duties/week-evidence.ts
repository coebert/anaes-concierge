import { queryOptions } from "@tanstack/react-query";
import {
  loadImportCoverage,
  buildImportCoverageTimeline,
} from "@/features/audit/rota-sync-coverage";
import {
  loadWeekStatus,
  buildWeekStatusTimeline,
  type WeekStatusEntry,
} from "@/features/audit/rota-week-status";
import { isoWeekStart } from "@/features/clwrota/week-status-core";

export function needsPublicationCheck(source: WeekStatusEntry | undefined) {
  return (
    source?.status !== "published" ||
    source.stale ||
    !source.observedAt ||
    !Number.isFinite(Date.parse(source.observedAt))
  );
}

export function weekEvidence(evidenceStart: string, end: string) {
  return queryOptions({
    queryKey: ["week-evidence", evidenceStart, end],
    queryFn: async () => {
      const [coverage, publication] = await Promise.all([
        loadImportCoverage(evidenceStart, end),
        loadWeekStatus(evidenceStart, end),
      ]);
      const range = { rangeStart: evidenceStart, rangeEnd: end, now: new Date() };
      const imports = buildImportCoverageTimeline({ ...range, ...coverage });
      const statuses = buildWeekStatusTimeline({ ...range, ...publication });
      return imports.weeks.map((week) => {
        const source = statuses.byWeek.get(week.weekStart);
        const verify = week.state !== "current" || needsPublicationCheck(source);
        return { week, source, verify };
      });
    },
    retry: false,
    staleTime: 30000,
    refetchInterval: 300000,
  });
}

export function verifyWeek(
  weeks: readonly { week: { weekStart: string }; verify: boolean }[] | undefined,
  date: string,
) {
  return weeks?.find((w) => w.week.weekStart === isoWeekStart(date))?.verify !== false;
}
