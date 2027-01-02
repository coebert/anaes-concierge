import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { useAuth } from "@/lib/auth-context";
import { formatDateGB, formatDateWithWeekdayGB } from "@/lib/utils";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { weekEvidence, verifyWeek } from "@/features/duties/week-evidence";
import { computeRobustness } from "./robustness";
import { COVER_TEXT, RISK_TIGHT } from "./cover-rules";
import { forecastDays, type ForecastData } from "./leave-forecast";
import { leaveWindows } from "./leave-windows";

type Props = {
  min: string;
  max: string;
  forecast?: ForecastData;
  forecastBusy: boolean;
  forecastFailed: boolean;
  retryForecast: () => void;
};

export default function LeaveWindowFinder(props: Props) {
  const [open, setOpen] = useState(false);
  if (props.min > props.max) return null;
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4" aria-label="Leave window finder">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold">Explore leave windows</h2>
          <p className="text-sm text-muted-foreground">
            Compare upcoming weekday blocks by the weakest estimated daytime theatre staffing
            margin.
          </p>
        </div>
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide finder" : "Find windows"}
        </Button>
      </div>
      {open && <WindowResults {...props} />}
    </section>
  );
}

function WindowResults({ min, max, forecast, forecastBusy, forecastFailed, retryForecast }: Props) {
  const { user } = useAuth();
  const [picked, setPicked] = useState(min);
  const [length, setLength] = useState(2);
  const [showAll, setShowAll] = useState(false);
  const start = picked < min || picked > max ? min : picked;
  const end = addDaysIso(start, 27) < max ? addDaysIso(start, 27) : max;
  const capacity = useQuery({
    queryKey: ["leave-window-capacity", user?.id, start, end],
    queryFn: () => computeRobustness(start, end),
    staleTime: 30000,
    retry: false,
  });
  const evidence = useQuery(weekEvidence(addDaysIso(start, -1), end));
  const result = useMemo(() => {
    if (
      !capacity.data ||
      capacity.error ||
      capacity.isFetching ||
      !evidence.data ||
      evidence.error ||
      evidence.isFetching ||
      !forecast ||
      forecastBusy ||
      forecastFailed
    )
      return undefined;
    const days = forecastDays(forecast, start, end, { grade: "all", includePending: true });
    return leaveWindows({
      start,
      end,
      length,
      capacity: capacity.data.days,
      forecast: days,
      verify: (d) => verifyWeek(evidence.data, d),
    });
  }, [
    capacity.data,
    capacity.error,
    capacity.isFetching,
    evidence.data,
    evidence.error,
    evidence.isFetching,
    forecast,
    forecastBusy,
    forecastFailed,
    start,
    end,
    length,
  ]);
  const visible = result?.windows.slice(0, showAll ? undefined : 5);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          Scan from
          <input
            type="date"
            min={min}
            max={max}
            value={start}
            className="min-h-11 rounded-md border bg-background px-2"
            onChange={(e) => {
              if (isValidIsoDate(e.target.value)) {
                setPicked(e.target.value);
                setShowAll(false);
              }
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Consecutive weekdays
          <select
            value={length}
            onChange={(e) => {
              setLength(Number(e.target.value));
              setShowAll(false);
            }}
            className="min-h-11 rounded-md border bg-background px-2"
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "day" : "days"}
              </option>
            ))}
          </select>
        </label>
        <span className="pb-2 text-sm text-muted-foreground">
          Scanning through {formatDateGB(end)}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        Within one Monday–Friday week; all staff, regardless of the forecast filters.{" "}
        {COVER_TEXT.headroom} SPA is excluded. Only windows with more than {RISK_TIGHT} headroom in
        every half-day and verified source dates are listed. Pending leave is shown separately, not
        assumed approved or subtracted again. On-call cover, individual job plans, specialty
        requirements, leave entitlements and approval must be checked separately.
      </p>
      {capacity.error && (
        <QueryErrorNotice
          error={capacity.error}
          what="daytime staffing margins"
          onRetry={() => void capacity.refetch()}
        />
      )}
      {evidence.error && (
        <QueryErrorNotice
          error={evidence.error}
          what="rota source evidence"
          onRetry={() => void evidence.refetch()}
        />
      )}
      {forecastFailed && (
        <QueryErrorNotice
          error="Leave data must load before comparing windows."
          what="leave requests"
          onRetry={retryForecast}
        />
      )}
      {!result && !capacity.error && !evidence.error && !forecastFailed && (
        <p role="status" className="text-sm">
          Checking daytime staffing, leave and source evidence…
        </p>
      )}
      {result && (
        <>
          <div role="status" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Higher-margin windows", result.windows.length],
              ["Tight / deficit", result.tight],
              ["Source needs verification", result.unverified],
              ["Missing demand / unclear leave", result.missingDemand + result.ambiguous],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border p-2">
                <p className="text-lg font-semibold tabular-nums">{value}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {result.considered} possible weekday blocks scanned. Each block is counted once;
            overlapping blocks are not independent opportunities. Missing planned demand or unclear
            leave prevents ranking.
          </p>
          {visible?.length ? (
            <ol className="divide-y rounded-lg border">
              {visible.map((w) => (
                <li
                  key={w.start}
                  className="grid gap-2 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
                >
                  <div>
                    <p className="font-medium">
                      {formatDateWithWeekdayGB(w.start)}
                      {w.end !== w.start && " – " + formatDateWithWeekdayGB(w.end)}
                    </p>
                    <Link
                      to="/robustness/day/$date"
                      params={{ date: w.limitingDate }}
                      className="text-sm font-medium text-primary underline"
                    >
                      Review limiting session: {formatDateGB(w.limitingDate)}{" "}
                      {w.limitingHalf.toUpperCase()}
                    </Link>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <p className="font-semibold tabular-nums">
                        {w.lowestHeadroom > 0 ? "+" : ""}
                        {w.lowestHeadroom}
                      </p>
                      <p className="text-xs text-muted-foreground">Min headroom</p>
                    </div>
                    <div>
                      <p className="font-semibold tabular-nums">{w.lowestConsultants}</p>
                      <p className="text-xs text-muted-foreground">Min free consultants</p>
                    </div>
                    <div>
                      <p className="font-semibold tabular-nums">{w.pendingStaffDays}</p>
                      <p className="text-xs text-muted-foreground">Pending staff-days</p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="rounded-md bg-muted p-3 text-sm">
              No higher-margin blocks could be established. This does not mean leave is unavailable;
              review individual dates with the rota team.
            </p>
          )}
          {result.windows.length > 5 && (
            <Button size="sm" variant="outline" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show top 5" : "Show all " + result.windows.length + " windows"}
            </Button>
          )}
          <div className="flex flex-wrap gap-3 text-sm">
            <Link className="text-primary underline" to="/cover-planning">
              Check recorded duties
            </Link>
            <Link className="text-primary underline" to="/robustness/simulate">
              Model an extra absence
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
