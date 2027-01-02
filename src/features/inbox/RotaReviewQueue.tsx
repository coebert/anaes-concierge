import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { useLondonToday } from "@/hooks/use-london-today";
import { formatDateGB } from "@/lib/utils";
import { weekEvidence, needsPublicationCheck } from "@/features/duties/week-evidence";
import { importWeekLabel, importWeekHelp } from "@/features/audit/rota-sync-coverage";
import { WEEK_STATUS_LABEL } from "@/features/audit/rota-week-status";
import {
  buildRotaReviewQueue,
  filterReviewQueue,
  reviewEnd,
  REVIEW_HORIZONS,
  type ReviewFilter,
  type ReviewHorizon,
} from "./rota-review-queue";

export function RotaReviewQueue() {
  const today = useLondonToday();
  const [horizon, setHorizon] = useState<ReviewHorizon>(14);
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const end = reviewEnd(today, horizon);
  const evidence = useQuery(weekEvidence(today, end));
  const queue = evidence.data
    ? buildRotaReviewQueue(evidence.data, today, horizon, needsPublicationCheck)
    : null;
  // Never present a successful empty state from a failed or incomplete read.
  const canShow = evidence.isSuccess && queue !== null;
  const options: { id: ReviewFilter; label: string; count: number }[] = queue
    ? [
        { id: "all", label: "All", count: queue.affectedWeeks },
        { id: "import", label: "Import", count: queue.importWeeks },
        { id: "publication", label: "Publication", count: queue.publicationWeeks },
      ]
    : [];

  return (
    <Card
      id="rota-verification"
      role="region"
      aria-labelledby="rota-verification-title"
      className="scroll-mt-24"
    >
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="rota-verification-title" className="text-lg font-semibold">
            Rota verification queue
          </h2>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Look-ahead period">
            {REVIEW_HORIZONS.map((days) => (
              <Button
                key={days}
                type="button"
                variant={horizon === days ? "default" : "outline"}
                size="sm"
                className="min-h-11"
                aria-pressed={horizon === days}
                onClick={() => {
                  setHorizon(days);
                  setFilter("all");
                }}
              >
                {days} days
              </Button>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          {formatDateGB(today)} – {formatDateGB(end)}. Weeks needing a check against CLWRota, not
          confirmed staffing gaps. Weekly import counts may include dates outside this period.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {evidence.isError ? (
          <QueryErrorNotice
            error={evidence.error}
            onRetry={() => void evidence.refetch()}
            what="rota verification evidence"
          />
        ) : evidence.isPending ? (
          <p className="text-sm text-muted-foreground" role="status">
            Checking rota import and publication evidence…
          </p>
        ) : !canShow || !queue ? (
          <QueryErrorNotice
            error={new Error("The returned weeks did not match the requested period.")}
            onRetry={() => void evidence.refetch()}
            what="rota verification evidence"
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p aria-live="polite" className="text-sm font-medium">
                {queue.affectedWeeks} of {queue.totalWeeks} weeks need verification
                {evidence.isFetching ? " · refreshing…" : ""}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11"
                disabled={evidence.isFetching}
                onClick={() => void evidence.refetch()}
              >
                Refresh evidence
              </Button>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Verification type">
              {options.map((option) => (
                <Button
                  key={option.id}
                  size="sm"
                  type="button"
                  className="min-h-11"
                  aria-pressed={filter === option.id}
                  variant={filter === option.id ? "default" : "outline"}
                  onClick={() => setFilter(option.id)}
                >
                  {option.label} ({option.count})
                </Button>
              ))}
            </div>
            {queue.affectedWeeks === 0 ? (
              <p role="status" className="rounded-md border p-3 text-sm">
                {evidence.isFetching
                  ? "Refreshing evidence; verification is not yet complete."
                  : "Every week has current complete import evidence and a recent Published observation. This is not a staffing or compliance check."}
              </p>
            ) : filterReviewQueue(queue.rows, filter).length === 0 ? (
              <p role="status" className="text-sm text-muted-foreground">
                No weeks match this filter. Other verification tasks may remain.
              </p>
            ) : (
              <ul className="space-y-2">
                {filterReviewQueue(queue.rows, filter).map((row) => (
                  <li
                    key={row.weekStart}
                    className="flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium">
                        Week {formatDateGB(row.weekStart)} – {formatDateGB(row.weekEnd)}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {row.importIssue && (
                          <Badge variant="outline">{importWeekLabel(row.week)}</Badge>
                        )}
                        {row.publicationIssue && (
                          <Badge variant="outline">
                            {row.source
                              ? `Publication: ${WEEK_STATUS_LABEL[row.source.status]}${row.source.stale ? " (stale)" : row.source.status === "published" ? " (observation needs checking)" : ""}`
                              : "Publication: not checked"}
                          </Badge>
                        )}
                      </div>
                      {row.importIssue && (
                        <p className="text-sm text-muted-foreground">{importWeekHelp(row.week)}</p>
                      )}
                      {row.publicationIssue && (
                        <p className="text-sm text-muted-foreground">
                          Verify the week's publication state against the source rota.
                        </p>
                      )}
                    </div>
                    <Button asChild variant="outline" size="sm" className="min-h-11 shrink-0">
                      <Link to="/calendar" search={{ date: row.date, view: "week" }}>
                        Open week in calendar
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
