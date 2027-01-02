import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { formatDateGB, cn } from "@/lib/utils";
import { riskColor, riskLabel, type DayCapacity } from "./robustness";
import { buildHeadroomHeatmap, type HeatmapHalf } from "./headroom-heatmap";

const WEEK_PAGE_SIZE = 4;
const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const riskStates = ["ok", "tight", "spa_required", "shortfall"] as const;
function halfDescription(value: HeatmapHalf, half: "AM" | "PM") {
  if (value.state !== "estimated")
    return half + ": " + (value.state === "verify" ? "Verify source" : "Not assessed");
  return half + ": " + riskLabel(value.risk) + ", estimated headroom " + value.headroom;
}
const shortRisk = {
  ok: "OK",
  tight: "Tight",
  spa_required: "SPA",
  shortfall: "Shortfall",
} as const;
function Half({ value, half }: { value: HeatmapHalf; half: "AM" | "PM" }) {
  const estimated = value.state === "estimated";
  const text = estimated
    ? (value.headroom > 0 ? "+" : "") + String(value.headroom)
    : value.state === "verify"
      ? "?"
      : "—";
  const title = halfDescription(value, half);
  return (
    <span
      aria-label={title}
      title={title}
      className={cn(
        "grid min-h-10 gap-0.5 rounded px-1 py-1 text-[10px] sm:text-xs",
        estimated ? riskColor(value.risk) : "border border-muted bg-muted/40 text-muted-foreground",
      )}
    >
      <span className="flex items-center justify-between gap-0.5">
        <span>{half}</span>
        <span className="font-medium tabular-nums">{text}</span>
      </span>
      <span className="text-[9px] font-medium leading-tight sm:text-[10px]">
        {estimated ? shortRisk[value.risk] : value.state === "verify" ? "Verify" : "Not assessed"}
      </span>
    </span>
  );
}

export function HeadroomHeatmap({
  days,
  start,
  end,
  sourceCurrent,
  error,
  sourceError,
  refreshing,
  onRefresh,
}: {
  days: readonly DayCapacity[] | undefined;
  start: string;
  end: string;
  sourceCurrent: (date: string) => boolean;
  error: unknown;
  sourceError?: unknown;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const weeks = useMemo(
    () => (days ? buildHeadroomHeatmap(days, start, end, sourceCurrent) : undefined),
    [days, start, end, sourceCurrent],
  );
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil((weeks?.length ?? 0) / WEEK_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visibleWeeks = (weeks ?? []).slice(
    current * WEEK_PAGE_SIZE,
    (current + 1) * WEEK_PAGE_SIZE,
  );
  const halves = (weeks ?? []).flatMap((w) => w.weekdays.flatMap((d) => (d ? [d.am, d.pm] : [])));
  const assessed = halves.filter((x) => x.state === "estimated").length;
  const verify = halves.filter((x) => x.state === "verify").length;
  const missing = halves.length - assessed - verify;
  return (
    <Card role="region" aria-labelledby="headroom-heatmap-heading">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle
            id="headroom-heatmap-heading"
            role="heading"
            aria-level={2}
            className="text-base"
          >
            Staffing resilience heatmap
          </CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={refreshing}
            className="min-h-11"
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </Button>
        </div>
        <CardDescription>
          Weekday AM and PM estimated solo-capable headroom, excluding SPA. Select a date for the
          cover calculation. Risk colours appear only when import and publication evidence is
          current; they do not establish safe staffing or competence.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!!sourceError && (
          <QueryErrorNotice error={sourceError} what="rota source evidence" onRetry={onRefresh} />
        )}
        {error ? (
          <QueryErrorNotice error={error} what="staffing resilience" onRetry={onRefresh} />
        ) : !days ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading cover estimates…
          </p>
        ) : weeks === null ? (
          <QueryErrorNotice
            error={new Error("Invalid or inconsistent date data")}
            what="staffing resilience"
            onRetry={onRefresh}
          />
        ) : (
          <>
            <p className="text-sm" aria-live="polite">
              {assessed}/{halves.length} halves assessed with current source · {verify} verify ·{" "}
              {missing} not assessed
            </p>
            <div className="flex flex-wrap gap-2 text-xs">
              {riskStates.map((r) => (
                <span key={r} className={cn("rounded px-1.5 py-1", riskColor(r))}>
                  {riskLabel(r)}
                </span>
              ))}
              <span className="rounded border bg-muted/40 px-1.5 py-1 text-muted-foreground">
                Verify / not assessed
              </span>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-[380px] table-fixed text-xs">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="w-[52px] px-1 py-2 text-left font-medium" scope="col">
                      W/c
                    </th>
                    {weekDays.map((d) => (
                      <th key={d} scope="col" className="px-1 py-2 text-center font-medium">
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleWeeks.map((w) => (
                    <tr key={w.start} className="border-t align-top">
                      <th
                        scope="row"
                        title={formatDateGB(w.start)}
                        className="px-1 py-2 text-left font-medium tabular-nums"
                      >
                        {formatDateGB(w.start).slice(0, 5)}
                      </th>
                      {w.weekdays.map((d, i) => (
                        <td key={i} className="p-0.5 sm:p-1">
                          {d && (
                            <Link
                              to="/robustness/day/$date"
                              params={{ date: d.date }}
                              className="block rounded border p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:bg-accent/30"
                              aria-label={
                                formatDateGB(d.date) +
                                " cover details. " +
                                halfDescription(d.am, "AM") +
                                ". " +
                                halfDescription(d.pm, "PM")
                              }
                            >
                              <span className="block text-center font-medium tabular-nums">
                                {formatDateGB(d.date).slice(0, 5)}
                              </span>
                              <span className="mt-1 grid gap-0.5">
                                <Half value={d.am} half="AM" />
                                <Half value={d.pm} half="PM" />
                              </span>
                            </Link>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  disabled={current === 0}
                  onClick={() => setPage(current - 1)}
                >
                  Earlier weeks
                </Button>
                <span className="text-xs text-muted-foreground" aria-live="polite">
                  Weeks {current * WEEK_PAGE_SIZE + 1}–
                  {Math.min((current + 1) * WEEK_PAGE_SIZE, weeks?.length ?? 0)} of {weeks?.length}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  disabled={current === pages - 1}
                  onClick={() => setPage(current + 1)}
                >
                  Later weeks
                </Button>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Weekends are not assessed by this daytime model. AM includes previous-night context,
              which may require verification at the start of the selected period.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
