import { needsPublicationCheck, weekEvidence } from "@/features/duties/week-evidence";
import { useQuery } from "@tanstack/react-query";
import { isoWeekStart } from "@/features/clwrota/week-status-core";
import { importWeekLabel } from "@/features/audit/rota-sync-coverage";
import { WEEK_STATUS_LABEL } from "@/features/audit/rota-week-status";
import { formatDateTimeGB, formatDateGB } from "@/lib/utils";
import { QueryErrorNotice } from "@/components/query-state-notice";

// Import coverage and feed publication are independent. An unknown state never means time off.
export function RotaWeekEvidence({
  start,
  end,
  previousNight,
}: {
  start: string;
  end: string;
  previousNight?: string;
}) {
  const evidenceStart = previousNight ?? start;
  const query = useQuery(weekEvidence(evidenceStart, end));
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
  const visibleWeekStart = isoWeekStart(start);
  const weeks = query.data.filter(({ week }) => week.weekStart >= visibleWeekStart);
  const checkPreviousNight =
    !!previousNight &&
    query.data.some(({ week, verify }) => week.weekStart < visibleWeekStart && verify);
  const problems = weeks.filter((entry) => entry.verify);
  const verify = problems.length > 0;
  const importIssues = weeks.filter(({ week }) => week.state !== "current").length;
  const publicationIssues = weeks.filter(({ source }) => needsPublicationCheck(source)).length;
  const details = weeks.map(({ week, source, verify }) => (
    <div key={week.weekStart} className="min-w-0 space-y-1.5 py-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {weeks.length > 1 && (
          <span className="font-medium">Week of {formatDateGB(week.weekStart)}</span>
        )}
        <strong>{importWeekLabel(week)}</strong>
        <span>
          Source ·{" "}
          {!source || source.status === "not_observed"
            ? "Publication unknown"
            : source.status === "setup"
              ? "Setup (provisional)"
              : WEEK_STATUS_LABEL[source.status]}
          {source?.stale ? " (observation out of date or invalid)" : ""}
        </span>
        {weeks.length > 1 && verify && <span className="text-xs font-semibold">Check week</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {week.state !== "not_tracked" ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {week.daysOk}/{week.daysTotal} days with a clean import on record
            </span>
            {/* This is an aggregate count, not a day-of-week map. */}
            <div
              className="h-2 w-20 rounded-full border border-current/20 bg-background/70 overflow-hidden"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-current opacity-70"
                style={{ width: `${(100 * week.daysOk) / Math.max(1, week.daysTotal)}%` }}
              />
            </div>
          </div>
        ) : (
          <span>Clean import history unavailable.</span>
        )}
        {week.daysProblem > 0 && (
          <span className="font-semibold">
            {week.daysProblem} day{week.daysProblem === 1 ? "" : "s"} with an incomplete latest
            attempt
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {week.latestAttemptAt && (
          <span>Latest attempt · {formatDateTimeGB(week.latestAttemptAt)}</span>
        )}
        {week.lastKnownGoodAt && (
          <span>All days have clean evidence since · {formatDateTimeGB(week.lastKnownGoodAt)}</span>
        )}
        {source?.observedAt && (
          <span>Publication observed · {formatDateTimeGB(source.observedAt)}</span>
        )}
      </div>
    </div>
  ));
  return (
    <div
      role="status"
      className={
        verify || checkPreviousNight
          ? "rounded-lg border border-warning/40 bg-warning-muted p-3 text-sm"
          : "rounded-lg border bg-muted/40 p-3 text-sm"
      }
    >
      {weeks.length === 1 ? (
        details
      ) : (
        <details>
          <summary className="cursor-pointer font-medium min-h-11 content-center">
            {verify
              ? "Check " + problems.length + " of " + weeks.length + " weeks in CLWRota"
              : "All " + weeks.length + " weeks imported and published"}
          </summary>
          <div className="divide-y">{details}</div>
        </details>
      )}
      {weeks.length > 1 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span>
            <strong>{importIssues}</strong> of {weeks.length} weeks need an import check
          </span>
          <span>
            <strong>{publicationIssues}</strong> of {weeks.length} weeks need a publication check
          </span>
        </div>
      )}
      {verify && <p className="mt-1">Confirm changes and empty dates in CLWRota.</p>}
      {checkPreviousNight && (
        <p className="mt-1">
          Check the night of {formatDateGB(previousNight)} in CLWRota for any duty continuing into
          this week.
        </p>
      )}
    </div>
  );
}
