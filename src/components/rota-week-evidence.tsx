import { useQuery } from "@tanstack/react-query";
import {
  loadImportCoverage,
  buildImportCoverageTimeline,
  importWeekLabel,
} from "@/features/audit/rota-sync-coverage";
import {
  loadWeekStatus,
  buildWeekStatusTimeline,
  WEEK_STATUS_LABEL,
} from "@/features/audit/rota-week-status";
import { formatDateTimeGB } from "@/lib/utils";
import { QueryErrorNotice } from "@/components/query-state-notice";

// Import coverage and feed publication are independent. An unknown state never means time off.
export function RotaWeekEvidence({ start, end }: { start: string; end: string }) {
  const query = useQuery({
    queryKey: ["week-evidence", start, end],
    queryFn: async () => {
      const [coverage, publication] = await Promise.all([
        loadImportCoverage(start, end),
        loadWeekStatus(start, end),
      ]);
      const range = { rangeStart: start, rangeEnd: end, now: new Date() };
      return {
        week: buildImportCoverageTimeline({ ...range, ...coverage }).weeks[0],
        source: buildWeekStatusTimeline({ ...range, ...publication }).weeks[0],
      };
    },
    retry: false,
    refetchInterval: 300000,
  });
  if (query.error)
    return (
      <QueryErrorNotice
        what="week status – verify duties in CLWRota"
        error="Week status is unavailable."
        onRetry={() => void query.refetch()}
      />
    );
  if (!query.data)
    return (
      <p role="status" className="text-sm">
        Checking the week in CLWRota…
      </p>
    );
  const { week, source } = query.data;
  const verify = week.state !== "current" || source.status !== "published" || source.stale;
  return (
    <div
      role="status"
      className={
        verify
          ? "rounded-lg border border-warning/40 bg-warning-muted p-3 text-sm"
          : "rounded-lg border bg-muted/40 p-3 text-sm"
      }
    >
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        <strong>{importWeekLabel(week)}</strong>
        <span>
          Source ·{" "}
          {source.status === "not_observed"
            ? "Publication unknown"
            : WEEK_STATUS_LABEL[source.status]}
          {source.stale ? " (out of date)" : ""}
        </span>
        {week.lastKnownGoodAt && (
          <span>Last complete import · {formatDateTimeGB(week.lastKnownGoodAt)}</span>
        )}
      </div>
      {verify && (
        <p className="mt-1">Check CLWRota before relying on an empty date or a change of duty.</p>
      )}
    </div>
  );
}
