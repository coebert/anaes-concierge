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
import { formatDateTimeGB, formatDateGB } from "@/lib/utils";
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
      const imports = buildImportCoverageTimeline({ ...range, ...coverage });
      const statuses = buildWeekStatusTimeline({ ...range, ...publication });
      return imports.weeks.map((week) => {
        const source = statuses.byWeek.get(week.weekStart);
        const verify =
          week.state !== "current" ||
          source?.status !== "published" ||
          source.stale ||
          !source.observedAt ||
          !Number.isFinite(Date.parse(source.observedAt));
        return { week, source, verify };
      });
    },
    retry: false,
    refetchInterval: 300000,
  });
  if (query.error)
    return (
      <QueryErrorNotice
        what="rota status – verify duties in CLWRota"
        error="Week status is unavailable."
        onRetry={() => void query.refetch()}
      />
    );
  if (!query.data)
    return (
      <p role="status" className="text-sm">
        Checking CLWRota status…
      </p>
    );
  const weeks = query.data;
  const problems = weeks.filter((entry) => entry.verify);
  const verify = problems.length > 0;
  const details = weeks.map(({ week, source, verify }) => (
    <div key={week.weekStart} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1">
      {weeks.length > 1 && (
        <span className="font-medium">Week of {formatDateGB(week.weekStart)}</span>
      )}
      <strong>{importWeekLabel(week)}</strong>
      <span>
        Source ·{" "}
        {!source || source.status === "not_observed"
          ? "Publication unknown"
          : WEEK_STATUS_LABEL[source.status]}
        {source?.stale ? " (out of date)" : ""}
      </span>
      {week.lastKnownGoodAt && (
        <span className="text-xs">
          Last complete import · {formatDateTimeGB(week.lastKnownGoodAt)}
        </span>
      )}
      {weeks.length > 1 && verify && <span className="text-xs font-semibold">Check week</span>}
    </div>
  ));
  return (
    <div
      role="status"
      className={
        verify
          ? "rounded-lg border border-warning/40 bg-warning-muted p-3 text-sm"
          : "rounded-lg border bg-muted/40 p-3 text-sm"
      }
    >
      {weeks.length === 1 ? (
        details
      ) : (
        <details>
          <summary className="cursor-pointer font-medium">
            {verify
              ? "Check " + problems.length + " of " + weeks.length + " weeks in CLWRota"
              : "All " + weeks.length + " weeks imported and published"}
          </summary>
          <div className="mt-1 divide-y">{details}</div>
        </details>
      )}
      {verify && (
        <p className="mt-1">Check CLWRota before relying on an empty date or a change of duty.</p>
      )}
    </div>
  );
}
