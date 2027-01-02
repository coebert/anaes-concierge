import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLondonToday } from "@/hooks/use-london-today";
import { useAuth } from "@/lib/auth-context";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageLoading } from "@/components/loading";
import { DayBreakdown, LeaveMonthlyCalendar } from "@/components/leave-monthly-calendar";
import LeaveWindowFinder from "@/features/audit/LeaveWindowFinder";
import { loadLeaveData, pressureColor } from "@/features/audit/leave-pressure";
import {
  forecastDays,
  forecastTotals,
  forecastWindow,
  monthGrid,
  shiftMonth,
  type ForecastDay,
} from "@/features/audit/leave-forecast";
import { gradeLabel } from "@/features/leave/tabs/shared";
import { cn, formatDateGB, formatDateWithWeekdayGB, formatShortDayMonthGB } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/leave_/forecast")({
  head: () => ({ meta: [{ title: "Leave forecast — Salisbury Anaesthetics Rota" }] }),
  component: LeaveForecastPage,
});
const grades = ["all", "consultant", "sas", "trainee", "other"];

function LeaveForecastPage() {
  const { user, hasRole } = useAuth();
  const today = useLondonToday();
  const [offset, setOffset] = useState(0);
  const period = useMemo(() => forecastWindow(today, offset), [today, offset]);
  const [pickedMonth, pickMonth] = useState<string>();
  const month = pickedMonth ?? shiftMonth(today, 0);
  const grid = useMemo(() => monthGrid(month), [month]);
  const [selected, show] = useState<string>();
  const [includePending, toggle] = useState(true);
  const [grade, choose] = useState("all");
  const filter = useMemo(() => ({ grade, includePending }), [grade, includePending]);
  const description =
    (grade === "all" ? "All staff" : gradeLabel(grade)) +
    " · " +
    (includePending ? "Approved and pending" : "Approved only");
  const opts = { gcTime: 0, staleTime: 60_000, retry: false } as const;
  const forecast = useQuery({
    ...opts,
    enabled: !!user,
    queryKey: ["leave-pressure", user?.id, period.fetchStart, period.fetchEnd],
    queryFn: () => loadLeaveData(period.fetchStart, period.fetchEnd),
  });
  // The calendar reuses the forecast rows until it moves beyond the loaded months.
  const shared = grid.start >= period.fetchStart && grid.end <= period.fetchEnd;
  const calendar = useQuery({
    ...opts,
    enabled: !!user && !shared,
    queryKey: ["leave-calendar", user?.id, grid.start, grid.end],
    queryFn: () => loadLeaveData(grid.start, grid.end),
  });
  const days = useMemo(
    () =>
      forecast.data && !forecast.error
        ? forecastDays(forecast.data, period.fetchStart, period.fetchEnd, filter)
        : undefined,
    [forecast.data, forecast.error, period, filter],
  );
  const stats = useMemo(
    () => (days ? forecastTotals(days, period.start, period.end) : undefined),
    [days, period],
  );
  const monthDays = useMemo(() => {
    const map = shared
      ? days
      : calendar.data && !calendar.error
        ? forecastDays(calendar.data, grid.start, grid.end, filter)
        : undefined;
    return map ? [...map.values()].filter((d) => d.date >= grid.start && d.date <= grid.end) : [];
  }, [shared, days, calendar.data, calendar.error, grid, filter]);
  const [origin, setOrigin] = useState<"month" | "week">("week");
  const open = (date: string, from: "month" | "week") => {
    setOrigin(from);
    show(date);
  };
  const chosen = selected
    ? origin === "month"
      ? monthDays.find((d) => d.date === selected)
      : days?.get(selected)
    : undefined;
  const cal = shared ? forecast : calendar;
  function change(next: number) {
    setOffset(next);
    pickMonth(next ? shiftMonth(forecastWindow(today, next).start, 0) : undefined);
  }
  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Leave pressure forecast</h1>
        <p className="text-sm text-muted-foreground">
          Check which mornings and afternoons have the most people on leave. Select any date to
          review the requests.
        </p>
      </header>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
        <label className="flex min-h-11 flex-wrap items-center gap-2 text-sm font-medium">
          Staff group
          <select
            value={grade}
            onChange={(e) => choose(e.target.value)}
            className="h-11 rounded-md border bg-background px-3"
          >
            {grades.map((g) => (
              <option key={g} value={g}>
                {g === "all" ? "All staff" : g === "other" ? "Other or unknown" : gradeLabel(g)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={includePending}
            onChange={(e) => toggle(e.target.checked)}
          />
          Include pending requests
        </label>
        <Button variant="ghost" className="min-h-11 sm:ml-auto" asChild>
          <Link to="/leave">My leave</Link>
        </Button>
      </div>
      <section aria-label="16-week forecast" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">16-week outlook</h2>
            <p role="status" className="text-sm tabular-nums">
              {formatDateGB(period.start)} to {formatDateGB(period.end)}
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            <Button
              variant="outline"
              className="min-h-11 px-2"
              aria-label="Previous 16 weeks"
              onClick={() => change(offset - 16)}
            >
              <ChevronLeft />
              Earlier
            </Button>
            <Button variant="outline" className="min-h-11 px-2" onClick={() => change(0)}>
              Today
            </Button>
            <Button
              variant="outline"
              className="min-h-11 px-2"
              aria-label="Next 16 weeks"
              onClick={() => change(offset + 16)}
            >
              Later
              <ChevronRight />
            </Button>
          </div>
        </div>
        {forecast.error ? (
          <QueryErrorNotice
            what="the leave forecast"
            error="Leave totals are unavailable until the data loads."
            onRetry={() => void forecast.refetch()}
          />
        ) : !stats ? (
          <PageLoading />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Metric label="Approved staff-days" value={stats.approved} />
              {includePending && <Metric label="Extra days if approved" value={stats.pending} />}
              <div className={includePending ? "col-span-2 sm:col-span-1" : ""}>
                <Metric label="Most off in one session" value={stats.peak} />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Weekdays only. AM or PM counts as half a staff-day. Each person counts once per
              session, even with overlapping requests. Pending requests add only time outside
              approved leave.
            </p>
            {!!stats.ambiguous && (
              <p role="alert" className="rounded-lg border border-amber-500 p-2 text-sm">
                Check half-day markers on dates marked ! before using these totals. Unclear sessions
                are excluded.
              </p>
            )}
            {stats.peak === 0 && (
              <p role="status" className="rounded-lg border p-3 text-sm">
                No weekday leave counted for these filters.
              </p>
            )}
          </>
        )}
      </section>
      {(hasRole("admin") || hasRole("rota_coordinator")) && (
        <LeaveWindowFinder
          key={user?.id + "|" + period.start}
          min={today > period.start ? today : period.start}
          max={period.end}
          forecast={forecast.data}
          forecastBusy={forecast.isFetching}
          forecastFailed={!!forecast.error}
          retryForecast={() => void forecast.refetch()}
        />
      )}
      <LeaveMonthlyCalendar
        month={month}
        today={today}
        days={monthDays}
        onChange={pickMonth}
        show={(d) => open(d, "month")}
        description={description}
        notice={
          cal.error ? (
            shared ? (
              <p className="text-sm">Monthly leave is unavailable. Retry the forecast above.</p>
            ) : (
              <QueryErrorNotice
                error="Please retry."
                what="monthly leave"
                onRetry={() => void calendar.refetch()}
              />
            )
          ) : cal.isPending ? (
            <PageLoading />
          ) : undefined
        }
      />
      {stats && (
        <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Card className="min-w-0">
            <CardHeader className="p-3 sm:p-5">
              <CardTitle className="text-base">People off by session</CardTitle>
              <CardDescription>
                {description}. AM is above PM. Darker cells indicate more people off within this
                period.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 p-2 pt-0 sm:p-5 sm:pt-0">
              <div className="grid grid-cols-[minmax(4.6rem,1.9fr)_repeat(5,minmax(0,1fr))] gap-1 text-center text-[11px] text-muted-foreground">
                <span>Week of</span>
                {["Mon", "Tue", "Wed", "Thu", "Fri"].map((s) => (
                  <span key={s}>{s}</span>
                ))}
              </div>
              {stats.weeks.map((w) => (
                <div
                  key={w.start}
                  className="grid grid-cols-[minmax(4.6rem,1.9fr)_repeat(5,minmax(0,1fr))] items-center gap-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-1 text-[11px] font-medium tabular-nums sm:text-xs">
                    <span>{formatShortDayMonthGB(w.start)}</span>
                    <span className="text-[10px] text-muted-foreground">
                      AM
                      <br />
                      PM
                    </span>
                  </div>
                  {w.days.map((d) => (
                    <SessionCell
                      key={d.date}
                      day={d}
                      peak={stats.peak}
                      open={() => open(d.date, "week")}
                    />
                  ))}
                </div>
              ))}
              <p className="pt-2 text-xs text-muted-foreground">
                A dash means no leave recorded for the selected filters. Check actual staffing on
                the rota.
              </p>
            </CardContent>
          </Card>
          <div className="min-w-0 space-y-4">
            <Card>
              <CardHeader className="p-4">
                <CardTitle className="text-base">Busiest weeks</CardTitle>
                <CardDescription>
                  Ranked by weekday staff-days. Select a week to inspect its first peak session.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 p-4 pt-0">
                {!stats.busiest.length && (
                  <p className="text-sm text-muted-foreground">No weekday leave counted.</p>
                )}
                {stats.busiest.map((w) => (
                  <button
                    type="button"
                    key={w.start}
                    onClick={() => open(w.peakDay, "week")}
                    className="block w-full rounded-lg border p-3 text-left text-sm hover:bg-muted"
                  >
                    <span className="flex flex-wrap justify-between gap-1">
                      <span>From {formatDateGB(w.start)}</span>
                      <strong>{w.total} staff-days</strong>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {w.peak} off on {formatDateWithWeekdayGB(w.peakDay)}{" "}
                      {w.peakPart.toUpperCase()}
                    </span>
                  </button>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="p-4">
                <CardTitle className="text-base">Staff-days by group</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-4 pt-0">
                {!stats.peak && (
                  <p className="text-sm text-muted-foreground">No weekday leave counted.</p>
                )}
                {Object.entries(stats.byGrade)
                  .sort((a, b) => b[1] - a[1])
                  .map(([name, n]) => (
                    <div key={name}>
                      <div className="flex flex-wrap justify-between gap-1 pb-1 text-sm">
                        <span>{gradeLabel(name)}</span>
                        <strong>{n}</strong>
                      </div>
                      <div className="h-2 overflow-hidden rounded bg-muted">
                        <div
                          className="h-2 rounded bg-primary"
                          style={{ width: (100 * n) / (stats.approved + stats.pending) + "%" }}
                        />
                      </div>
                    </div>
                  ))}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
      {chosen && (
        <DayBreakdown
          key={chosen.date}
          day={chosen}
          close={() => show(undefined)}
          description={description}
        />
      )}
    </div>
  );
}
function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
function SessionCell({ day: d, peak, open }: { day: ForecastDay; peak: number; open: () => void }) {
  const label =
    formatDateWithWeekdayGB(d.date) +
    ", AM " +
    d.am +
    ", PM " +
    d.pm +
    (d.ambiguous ? ", check half days" : "");
  return (
    <button
      type="button"
      onClick={open}
      title={label}
      aria-label={label}
      className="relative grid min-h-11 grid-rows-2 gap-px overflow-hidden rounded-md text-xs font-semibold tabular-nums hover:ring-2 hover:ring-primary"
    >
      {(["am", "pm"] as const).map((p) => (
        <span key={p} className={cn("grid place-items-center", pressureColor(d[p], peak))}>
          {d[p] || "–"}
        </span>
      ))}
      {d.ambiguous > 0 && (
        <span className="absolute right-0 top-0 bg-destructive px-1 text-destructive-foreground">
          !
        </span>
      )}
    </button>
  );
}
